"""QFD 浏览器后端控制面。

只向 QFD 暴露稳定的浏览器生命周期字段：profile 身份、会话、调试地址和状态。
不暴露 user_data_dir、内部表结构、Cookie 或 token；profile 目录变化被封装在
本模块内，QFD 只依赖 ``debugger_address``。

状态机与上游 ``launcher`` 保持一致：``starting`` → ``running`` → ``stopping``
→ 终态。QFD 只按 ``session_id`` 关闭本轮自己打开的会话，本模块不提供全局
close-all。
"""

from __future__ import annotations

from typing import Any

from chromium import native as chromium_native
from moltskin import __version__
from moltskin.services.core import cdp, config, db, launcher

from .db import CUSTOM_SCHEMA_VERSION

PROVIDER = "moltskin"
API_VERSION = 1
DEBUGGER_HOST = "127.0.0.1"
OPEN_DEBUGGER_TIMEOUT_SEC = 10.0
PROBE_DEBUGGER_TIMEOUT_SEC = 2.0


class QfdError(Exception):
    """QFD 控制面错误：保留稳定 code，HTTP 状态用于快速区分故障类别。"""

    def __init__(self, code: str, message: str, status: int = 409):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def _from_launch_error(exc: launcher.LaunchError) -> QfdError:
    return QfdError(exc.code, exc.message, exc.status)


def health() -> dict[str, Any]:
    """连接检测：custom 迁移、engine 可用性和 profile 总量。"""
    with db.session() as conn:
        row = conn.execute("SELECT MAX(version) AS version FROM custom_schema_migrations").fetchone()
        total = conn.execute("SELECT COUNT(*) AS n FROM profiles").fetchone()["n"]
    applied = int(row["version"]) if row is not None and row["version"] is not None else 0
    builds, version, problem = chromium_native.build_catalog()
    engine_available = bool(builds)
    return {
        "provider": PROVIDER,
        "api_version": API_VERSION,
        "custom": True,
        "moltskin_version": __version__,
        "schema_version": applied,
        "expected_schema_version": CUSTOM_SCHEMA_VERSION,
        "ready": applied == CUSTOM_SCHEMA_VERSION and engine_available,
        "engine": {
            "available": engine_available,
            "version": version,
            "message": problem,
        },
        "profiles_total": int(total or 0),
    }


def list_groups() -> list[dict[str, Any]]:
    with db.session() as conn:
        rows = conn.execute(
            "SELECT g.id, g.name, COUNT(p.id) AS profile_count FROM groups g "
            "LEFT JOIN profiles p ON p.group_id = g.id "
            "GROUP BY g.id ORDER BY g.sort_order, g.created_at"
        ).fetchall()
    return [
        {
            "id": row["id"],
            "name": row["name"] or "",
            "profile_count": int(row["profile_count"] or 0),
        }
        for row in rows
    ]


def _active_sessions(conn) -> dict[str, Any]:
    placeholders = ",".join("?" for _ in launcher.ACTIVE_STATES)
    rows = conn.execute(
        f"SELECT * FROM sessions WHERE state IN ({placeholders}) "
        "ORDER BY started_at DESC",
        launcher.ACTIVE_STATES,
    ).fetchall()
    sessions: dict[str, Any] = {}
    for row in rows:
        sessions.setdefault(row["profile_id"], row)
    return sessions


def _profile_payload(row, session) -> dict[str, Any]:
    session_state = session["state"] if session is not None else "stopped"
    return {
        "provider": PROVIDER,
        "external_id": row["id"],
        "profile_id": row["id"],
        "group_id": row["group_id"] or "",
        "group_name": row["group_name"] or "",
        "name": row["name"] or "",
        "status": row["status"] or "",
        "headless": bool(row["headless"]),
        "browser_version": (
            (session["browser_version"] if session is not None else "") or row["browser_version"] or ""
        ),
        "session_id": session["id"] if session is not None else None,
        "session_state": session_state,
        "debugger_address": None,
    }


def list_profiles(group_id: str) -> list[dict[str, Any]]:
    """按分组列出 profile；不读取 profile 目录，避免列表请求触发磁盘探测。"""
    with db.session() as conn:
        group = conn.execute("SELECT id FROM groups WHERE id=?", (group_id,)).fetchone()
        if group is None:
            raise QfdError("GROUP_NOT_FOUND", "分组不存在", 404)
        rows = conn.execute(
            "SELECT p.*, g.name AS group_name FROM profiles p "
            "LEFT JOIN groups g ON g.id = p.group_id "
            "WHERE p.group_id = ? ORDER BY p.created_at, p.id",
            (group_id,),
        ).fetchall()
        sessions = _active_sessions(conn)
    return [_profile_payload(row, sessions.get(row["id"])) for row in rows]


def _debugger_address(
    profile_id: str,
    *,
    timeout: float,
    required: bool,
) -> str | None:
    """读取 loopback 调试端口。地址只由本机 DevToolsActivePort 生成。"""
    with db.session() as conn:
        row = conn.execute(
            "SELECT id, user_data_dir FROM profiles WHERE id=?", (profile_id,)
        ).fetchone()
    if row is None:
        if required:
            raise QfdError("PROFILE_NOT_FOUND", "环境不存在", 404)
        return None
    try:
        profile_dir = config.stored_profile_directory(row["id"], row["user_data_dir"])
        port, _ws_path = cdp.read_devtools_endpoint(profile_dir, timeout=timeout)
    except cdp.CDPError as exc:
        if required:
            raise QfdError(exc.code, exc.message, exc.status) from exc
        return None
    except ValueError as exc:
        if required:
            raise QfdError("INVALID_PROFILE_DIRECTORY", str(exc), 422) from exc
        return None
    # read_devtools_endpoint 已校验端口范围与 ws 路径；主机固定为本机回环。
    return f"{DEBUGGER_HOST}:{port}"


def _stop_quietly(session_id: str) -> None:
    """打开失败后的回收不能掩盖原始错误。"""
    try:
        launcher.stop(session_id)
    except Exception:  # noqa: BLE001 - 回收尽力而为，原始错误优先
        pass


def open_profile(profile_id: str, *, background: bool = False) -> dict[str, Any]:
    """启动 profile，等待 DevToolsActivePort 可读后再返回调试地址。

    启动成功但调试端口不可读时，必须关闭本次会话后再抛错，避免留下
    QFD 无法 attach 的半开环境。
    """
    try:
        launched = launcher.launch(profile_id, background=background)
    except launcher.LaunchError as exc:
        raise _from_launch_error(exc) from exc

    session_id = launched.get("session_id") or ""
    try:
        address = _debugger_address(
            profile_id, timeout=OPEN_DEBUGGER_TIMEOUT_SEC, required=True
        )
    except QfdError:
        if session_id:
            _stop_quietly(session_id)
        raise

    return {
        "provider": PROVIDER,
        "external_id": profile_id,
        "profile_id": profile_id,
        "session_id": session_id,
        "debugger_address": address,
        "browser_version": launched.get("browser_version") or "",
        "state": launched.get("state") or "running",
    }


def profile_status(profile_id: str) -> dict[str, Any]:
    try:
        info = launcher.status(profile_id)
    except launcher.LaunchError as exc:
        raise _from_launch_error(exc) from exc

    session_id = info.get("session_id")
    address = (
        _debugger_address(profile_id, timeout=PROBE_DEBUGGER_TIMEOUT_SEC, required=False)
        if session_id
        else None
    )
    session_state = info.get("state") or "stopped"
    return {
        "provider": PROVIDER,
        "external_id": profile_id,
        "profile_id": profile_id,
        "profile_status": info.get("status") or "",
        "state": session_state,
        "session_state": session_state,
        "session_id": session_id,
        "browser_version": info.get("browser_version") or "",
        "debugger_address": address,
    }


def _session_row(conn, profile_id: str, session_id: str | None):
    if session_id:
        row = conn.execute(
            "SELECT id, profile_id, state FROM sessions WHERE id=?", (session_id,)
        ).fetchone()
        if row is not None and row["profile_id"] != profile_id:
            raise QfdError("SESSION_MISMATCH", "会话不属于该环境", 409)
        return row
    placeholders = ",".join("?" for _ in launcher.ACTIVE_STATES)
    return conn.execute(
        f"SELECT id, profile_id, state FROM sessions "
        f"WHERE profile_id=? AND state IN ({placeholders}) "
        "ORDER BY started_at DESC LIMIT 1",
        (profile_id, *launcher.ACTIVE_STATES),
    ).fetchone()


def _close_payload(profile_id: str, session_id: str | None, state: str) -> dict[str, Any]:
    return {
        "provider": PROVIDER,
        "external_id": profile_id,
        "profile_id": profile_id,
        "session_id": session_id,
        "state": state,
    }


def close_profile(profile_id: str, session_id: str | None = None) -> dict[str, Any]:
    """按 profile 或精确 session 关闭；未运行时返回 stopped，保证幂等。"""
    with db.session() as conn:
        profile = conn.execute("SELECT id FROM profiles WHERE id=?", (profile_id,)).fetchone()
        if profile is None:
            raise QfdError("PROFILE_NOT_FOUND", "环境不存在", 404)
        row = _session_row(conn, profile_id, session_id)

    if row is None:
        return _close_payload(profile_id, session_id, "stopped")
    if row["state"] not in launcher.ACTIVE_STATES:
        return _close_payload(profile_id, row["id"], row["state"])

    try:
        result = launcher.stop(row["id"])
    except launcher.LaunchError as exc:
        if exc.code in ("NOT_RUNNING", "SESSION_NOT_FOUND"):
            return _close_payload(profile_id, row["id"], "stopped")
        raise _from_launch_error(exc) from exc

    return _close_payload(
        profile_id,
        result.get("session_id") or row["id"],
        result.get("state") or "stopped",
    )
