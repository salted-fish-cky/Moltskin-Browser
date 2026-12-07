"""定制区独立数据库迁移（与上游 schema 解耦）。"""

from __future__ import annotations

from .migrations import CUSTOM_SCHEMA_VERSION, migrate

__all__ = ["CUSTOM_SCHEMA_VERSION", "migrate"]
