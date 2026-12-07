"""定制区自检端点：确认定制路由已挂载、独立迁移已落库。"""

from __future__ import annotations

from fastapi import APIRouter

from moltskin import __version__
from moltskin.services.core import db

from ..db import CUSTOM_SCHEMA_VERSION

router = APIRouter(tags=["custom"])


@router.get("/api/v1/custom/health")
def custom_health():
    """返回定制区状态。

    ``schema_version != expected_schema_version`` 说明定制迁移没有跑完，
    应视为启动失败而不是可忽略的降级。
    """
    with db.session() as conn:
        row = conn.execute("SELECT MAX(version) AS version FROM custom_schema_migrations").fetchone()
    applied = int(row["version"]) if row is not None and row["version"] is not None else 0
    return {
        "data": {
            "custom": True,
            "moltskin_version": __version__,
            "schema_version": applied,
            "expected_schema_version": CUSTOM_SCHEMA_VERSION,
        }
    }
