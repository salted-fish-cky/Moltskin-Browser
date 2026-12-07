"""定制前端静态资源：``web/custom/`` 只经由本路由对外暴露。

不复用主应用的 ``/js/<name>.js``、``/styles/<name>.css`` 白名单：那两份
白名单在上游 ``main.py`` 里，每加一个文件都要改上游代码，属于冲突热点。
"""

from __future__ import annotations

import mimetypes
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from moltskin.services.core import config

router = APIRouter(tags=["custom"])


def _custom_root() -> Path:
    """每次请求重新解析，便于测试与运行时改 ``config.WEB_DIR``。"""
    return (config.WEB_DIR / "custom").resolve()


@router.get("/custom/assets/{asset_path:path}")
def custom_asset(asset_path: str):
    root = _custom_root()
    target = (root / asset_path).resolve()
    # resolve() 已展开 .. 与符号链接，必须仍落在 web/custom 之内。
    if root not in target.parents or not target.is_file():
        raise HTTPException(404, detail={"code": "CUSTOM_ASSET_NOT_FOUND", "message": "定制资源不存在"})
    media_type, _ = mimetypes.guess_type(target.name)
    return FileResponse(
        target,
        media_type=media_type or "application/octet-stream",
        headers={"Cache-Control": "no-store"},
    )
