"""QFD 控制面契约测试：身份、调试地址、幂等关闭与错误码。

真实 Chromium 启动与 CDP attach 需要原生运行包，离线测试只校验控制面
语义与失败回收路径。
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from moltskin.services.core import cdp, db, launcher, main
from moltskin.services.core.security import get_token


@pytest.fixture
def api(data_dir):
    db.init_db()
    with TestClient(
        main.app,
        headers={"Authorization": f"Bearer {get_token()}"},
        raise_server_exceptions=True,
    ) as client:
        yield client


def _create_profile(api: TestClient, name: str, group_id: str | None = None) -> dict:
    payload = {"name": name, "engine": "chromium"}
    if group_id:
        payload["group_id"] = group_id
    response = api.post("/api/v1/profiles", json=payload)
    assert response.status_code == 201, response.text
    return response.json()["data"]


def _create_group(api: TestClient, name: str) -> dict:
    response = api.post("/api/v1/groups", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()["data"]


def _insert_session(profile_id: str, session_id: str, state: str = "running") -> None:
    with db.session() as conn:
        conn.execute(
            "INSERT INTO sessions(id, profile_id, browser_version, pid, state, started_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (session_id, profile_id, "159.0.0", 4242, state, db.now()),
        )


def test_qfd_requires_bearer_token(data_dir):
    db.init_db()
    with TestClient(main.app, raise_server_exceptions=True) as client:
        response = client.get("/api/v1/custom/qfd/health")
    assert response.status_code == 401


def test_health_reports_engine_and_schema(api, monkeypatch):
    from chromium import native as chromium_native

    monkeypatch.setattr(chromium_native, "build_catalog", lambda: ({}, None, "未找到内核"))
    data = api.get("/api/v1/custom/qfd/health").json()["data"]
    assert data["provider"] == "moltskin"
    assert data["api_version"] == 1
    assert data["custom"] is True
    assert data["schema_version"] == data["expected_schema_version"]
    assert data["ready"] is False
    assert data["engine"] == {"available": False, "version": None, "message": "未找到内核"}

    monkeypatch.setattr(
        chromium_native, "build_catalog", lambda: ({"159.0.0": object()}, "159.0.0", None)
    )
    ready = api.get("/api/v1/custom/qfd/health").json()["data"]
    assert ready["ready"] is True
    assert ready["engine"]["available"] is True
    assert ready["engine"]["version"] == "159.0.0"


def test_groups_and_profiles_expose_stable_fields_only(api):
    group = _create_group(api, "QFD 分组")
    profile = _create_profile(api, "qfd 账号", group_id=group["id"])

    groups = api.get("/api/v1/custom/qfd/groups").json()["data"]
    assert groups == [{"id": group["id"], "name": "QFD 分组", "profile_count": 1}]

    items = api.get(f"/api/v1/custom/qfd/groups/{group['id']}/profiles").json()["data"]
    assert len(items) == 1
    item = items[0]
    assert item["provider"] == "moltskin"
    assert item["external_id"] == profile["id"]
    assert item["profile_id"] == profile["id"]
    assert item["group_id"] == group["id"]
    assert item["group_name"] == "QFD 分组"
    assert item["session_id"] is None
    assert item["session_state"] == "stopped"
    assert item["debugger_address"] is None
    assert "user_data_dir" not in item


def test_unknown_group_reports_stable_error(api):
    response = api.get("/api/v1/custom/qfd/groups/grp_missing/profiles")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "GROUP_NOT_FOUND"


def test_open_returns_loopback_debugger_address(api, monkeypatch):
    profile = _create_profile(api, "qfd open")

    monkeypatch.setattr(
        launcher,
        "launch",
        lambda profile_id, background=False: {
            "session_id": "ss_open",
            "profile_id": profile_id,
            "state": "running",
            "browser_version": "159.0.0",
        },
    )
    monkeypatch.setattr(
        cdp,
        "read_devtools_endpoint",
        lambda profile_dir, timeout=5.0: (9222, "/devtools/browser/qfd"),
    )

    response = api.post(f"/api/v1/custom/qfd/profiles/{profile['id']}/open", json={})
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["provider"] == "moltskin"
    assert data["external_id"] == profile["id"]
    assert data["session_id"] == "ss_open"
    assert data["debugger_address"] == "127.0.0.1:9222"
    assert data["browser_version"] == "159.0.0"
    assert data["state"] == "running"


def test_open_passes_through_launch_errors(api, monkeypatch):
    profile = _create_profile(api, "qfd locked")

    def locked(*args, **kwargs):
        raise launcher.LaunchError("PROFILE_LOCKED", "该环境正在运行", 409)

    monkeypatch.setattr(launcher, "launch", locked)

    response = api.post(f"/api/v1/custom/qfd/profiles/{profile['id']}/open", json={})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "PROFILE_LOCKED"


def test_open_closes_session_when_debugger_is_unavailable(api, monkeypatch):
    profile = _create_profile(api, "qfd cdp fail")
    stopped: list[str] = []

    monkeypatch.setattr(
        launcher,
        "launch",
        lambda profile_id, background=False: {
            "session_id": "ss_fail",
            "profile_id": profile_id,
            "state": "running",
            "browser_version": "159.0.0",
        },
    )
    monkeypatch.setattr(
        launcher,
        "stop",
        lambda session_id, actor="local": stopped.append(session_id)
        or {"session_id": session_id, "state": "stopped"},
    )

    def unavailable(profile_dir, timeout=5.0):
        raise cdp.CDPError("CDP_UNAVAILABLE", "调试端口未就绪", 409)

    monkeypatch.setattr(cdp, "read_devtools_endpoint", unavailable)

    response = api.post(f"/api/v1/custom/qfd/profiles/{profile['id']}/open", json={})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CDP_UNAVAILABLE"
    assert stopped == ["ss_fail"]


def test_status_probes_debugger_only_while_running(api, monkeypatch):
    profile = _create_profile(api, "qfd status")
    monkeypatch.setattr(
        launcher,
        "status",
        lambda profile_id: {
            "profile_id": profile_id,
            "status": "running",
            "session_id": "ss_status",
            "pid": 4242,
            "browser_version": "159.0.0",
            "state": "running",
        },
    )
    monkeypatch.setattr(
        cdp,
        "read_devtools_endpoint",
        lambda profile_dir, timeout=5.0: (9333, "/devtools/browser/status"),
    )

    data = api.get(f"/api/v1/custom/qfd/profiles/{profile['id']}/status").json()["data"]
    assert data["session_id"] == "ss_status"
    assert data["state"] == "running"
    assert data["browser_version"] == "159.0.0"
    assert data["debugger_address"] == "127.0.0.1:9333"


def test_close_is_idempotent_when_profile_is_not_running(api):
    profile = _create_profile(api, "qfd idle")
    response = api.post(f"/api/v1/custom/qfd/profiles/{profile['id']}/close", json={})
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["state"] == "stopped"
    assert data["session_id"] is None


def test_close_stops_only_the_given_session(api, monkeypatch):
    profile = _create_profile(api, "qfd close")
    _insert_session(profile["id"], "ss_close")
    calls: list[str] = []

    def stop(session_id, actor="local"):
        calls.append(session_id)
        return {"session_id": session_id, "state": "stopped"}

    monkeypatch.setattr(launcher, "stop", stop)

    response = api.post(
        f"/api/v1/custom/qfd/profiles/{profile['id']}/close",
        json={"session_id": "ss_close"},
    )
    assert response.status_code == 200
    assert response.json()["data"]["state"] == "stopped"
    assert calls == ["ss_close"]


def test_close_rejects_session_from_another_profile(api, monkeypatch):
    owner = _create_profile(api, "qfd owner")
    other = _create_profile(api, "qfd other")
    _insert_session(owner["id"], "ss_owner")
    calls: list[str] = []
    monkeypatch.setattr(
        launcher, "stop", lambda session_id, actor="local": calls.append(session_id) or {}
    )

    response = api.post(
        f"/api/v1/custom/qfd/profiles/{other['id']}/close",
        json={"session_id": "ss_owner"},
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "SESSION_MISMATCH"
    assert calls == []


def test_close_treats_disappeared_session_as_stopped(api, monkeypatch):
    profile = _create_profile(api, "qfd gone")
    _insert_session(profile["id"], "ss_gone")

    def not_found(session_id, actor="local"):
        raise launcher.LaunchError("SESSION_NOT_FOUND", "会话不存在", 404)

    monkeypatch.setattr(launcher, "stop", not_found)

    response = api.post(
        f"/api/v1/custom/qfd/profiles/{profile['id']}/close",
        json={"session_id": "ss_gone"},
    )
    assert response.status_code == 200
    assert response.json()["data"]["state"] == "stopped"
