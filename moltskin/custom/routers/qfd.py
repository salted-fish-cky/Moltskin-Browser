"""QFD 专用控制面路由。

路径固定为 ``/api/v1/custom/qfd/*``，自动继承主应用的 Bearer、Host 和
Origin 校验。业务逻辑与错误码在 :mod:`moltskin.custom.qfd`。
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, HTTPException

from .. import qfd

router = APIRouter(tags=["custom"])


def _raise_qfd(exc: qfd.QfdError) -> None:
    raise HTTPException(exc.status, detail={"code": exc.code, "message": exc.message})


@router.get("/api/v1/custom/qfd/health")
def qfd_health() -> dict[str, Any]:
    return {"data": qfd.health()}


@router.get("/api/v1/custom/qfd/groups")
def qfd_groups() -> dict[str, Any]:
    return {"data": qfd.list_groups()}


@router.get("/api/v1/custom/qfd/groups/{group_id}/profiles")
def qfd_group_profiles(group_id: str) -> dict[str, Any]:
    try:
        data = qfd.list_profiles(group_id)
    except qfd.QfdError as exc:
        _raise_qfd(exc)
    return {"data": data}


@router.post("/api/v1/custom/qfd/profiles/{profile_id}/open")
def qfd_open_profile(
    profile_id: str, payload: dict[str, Any] | None = Body(default=None)
) -> dict[str, Any]:
    background = bool((payload or {}).get("background", False))
    try:
        data = qfd.open_profile(profile_id, background=background)
    except qfd.QfdError as exc:
        _raise_qfd(exc)
    return {"data": data}


@router.get("/api/v1/custom/qfd/profiles/{profile_id}/status")
def qfd_profile_status(profile_id: str) -> dict[str, Any]:
    try:
        data = qfd.profile_status(profile_id)
    except qfd.QfdError as exc:
        _raise_qfd(exc)
    return {"data": data}


@router.post("/api/v1/custom/qfd/profiles/{profile_id}/close")
def qfd_close_profile(
    profile_id: str, payload: dict[str, Any] | None = Body(default=None)
) -> dict[str, Any]:
    raw_session = (payload or {}).get("session_id")
    session_id = str(raw_session).strip() if raw_session else None
    try:
        data = qfd.close_profile(profile_id, session_id or None)
    except qfd.QfdError as exc:
        _raise_qfd(exc)
    return {"data": data}
