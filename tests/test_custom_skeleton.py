"""定制隔离骨架：迁移幂等、路由挂载、静态资源边界、补丁命名空间。"""

from __future__ import annotations

from pathlib import Path

import pytest

pytestmark = pytest.mark.usefixtures("data_dir")

REPO_ROOT = Path(__file__).resolve().parents[1]


def test_custom_migration_creates_isolated_schema_and_is_idempotent():
    from moltskin.services.core import db

    db.init_db()
    db.init_db()

    with db.session() as conn:
        versions = [row["version"] for row in conn.execute("SELECT version FROM custom_schema_migrations")]
        tables = {row["name"] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        columns = {row["name"] for row in conn.execute("PRAGMA table_info(profile_custom_fields)")}

    assert versions == [1]
    assert "custom_schema_migrations" in tables
    assert "profile_custom_fields" in tables
    assert {"profile_id", "field_key", "field_value", "updated_at"} <= columns


def test_custom_health_endpoint_reports_schema_version():
    from fastapi.testclient import TestClient

    from moltskin.services.core import main, security

    with TestClient(main.app, headers={"Authorization": f"Bearer {security.get_token()}"}) as client:
        response = client.get("/api/v1/custom/health")

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["custom"] is True
    assert data["schema_version"] == data["expected_schema_version"] == 1


def test_custom_assets_serve_from_web_custom_and_reject_traversal(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from moltskin.services.core import config, main, security

    web_root = tmp_path / "web"
    (web_root / "custom").mkdir(parents=True)
    (web_root / "custom" / "note.css").write_text("body{color:#000}", encoding="utf-8")
    (web_root / "secret.txt").write_text("outside", encoding="utf-8")
    monkeypatch.setattr(config, "WEB_DIR", web_root)

    with TestClient(main.app, headers={"Authorization": f"Bearer {security.get_token()}"}) as client:
        ok = client.get("/custom/assets/note.css")
        escape = client.get("/custom/assets/..%2Fsecret.txt")
        missing = client.get("/custom/assets/missing.css")

    assert ok.status_code == 200
    assert ok.text == "body{color:#000}"
    assert ok.headers["cache-control"] == "no-store"
    assert escape.status_code == 404
    assert missing.status_code == 404


def test_fork_patch_namespace_reserves_0100_and_upstream_keeps_ten():
    patches_dir = REPO_ROOT / "chromium" / "patches"
    names = sorted(p.name for p in patches_dir.glob("*.patch"))
    upstream = [name for name in names if int(name[:4]) < 100]
    fork = [name for name in names if int(name[:4]) >= 100]

    assert len(upstream) == 10
    assert fork == ["0100-custom-skeleton.patch"]
