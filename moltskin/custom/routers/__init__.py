"""定制区 APIRouter 聚合点。

新增业务域：在本目录建 ``<domain>.py``，导出 ``router``，再加进 ``ALL_ROUTERS``。
不要改 ``moltskin/services/routers/``，那是上游目录。
"""

from __future__ import annotations

from .assets import router as assets_router
from .health import router as health_router
from .qfd import router as qfd_router

ALL_ROUTERS = (health_router, assets_router, qfd_router)

__all__ = ["ALL_ROUTERS", "assets_router", "health_router", "qfd_router"]
