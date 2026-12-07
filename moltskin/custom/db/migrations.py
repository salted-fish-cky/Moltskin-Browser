"""定制区迁移：只增自己的表，不改上游 ``profiles`` 等核心表结构。

约定：

- 上游 ``db._migrate`` 负责核心 schema，定制代码不碰；
- 定制表全部登记在 ``_MIGRATIONS``，按版本追加，已发布条目永不改写；
- :func:`migrate` 不提交事务，由 ``db.init_db`` 的 session 统一提交，
  任一条迁移失败即整体回滚。
"""

from __future__ import annotations

from datetime import datetime, timezone
import sqlite3

CUSTOM_SCHEMA_VERSION = 1

# (version, name, statements)。version 单调递增，且只允许追加。
_MIGRATIONS: tuple[tuple[int, str, tuple[str, ...]], ...] = (
    (
        1,
        "profile_custom_fields",
        (
            """
            CREATE TABLE IF NOT EXISTS profile_custom_fields (
                profile_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                field_key   TEXT NOT NULL,
                field_value TEXT NOT NULL DEFAULT '',
                updated_at  TEXT NOT NULL,
                PRIMARY KEY (profile_id, field_key)
            )
            """,
            """
            CREATE INDEX IF NOT EXISTS idx_profile_custom_fields_key
                ON profile_custom_fields(field_key)
            """,
        ),
    ),
)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def migrate(conn: sqlite3.Connection) -> int:
    """执行未应用的定制迁移，返回已落库的最高版本。"""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS custom_schema_migrations (
            version    INTEGER PRIMARY KEY,
            name       TEXT NOT NULL,
            applied_at TEXT NOT NULL
        )
        """
    )
    applied = {row[0] for row in conn.execute("SELECT version FROM custom_schema_migrations")}
    for version, name, statements in _MIGRATIONS:
        if version in applied:
            continue
        for statement in statements:
            conn.execute(statement)
        conn.execute(
            "INSERT INTO custom_schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
            (version, name, _utc_now()),
        )
    row = conn.execute("SELECT MAX(version) FROM custom_schema_migrations").fetchone()
    return int(row[0] or 0)
