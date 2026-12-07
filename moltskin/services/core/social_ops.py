"""Upper-Layer Social Media Operations Suite (Calendar, Analytics/Shadowban Check & Radar).

Designed as a vertical operations shell on top of Moltskin's anti-detect browser kernel
and `memory_governor` time-sliced memory pool, with domain-extensible task tables ready
for E-Commerce (`domain='ecommerce'`) and Data Scraping (`domain='scraper'`).
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import csv
from datetime import datetime, timedelta
import hashlib
import io
import json
import mimetypes
import os
from pathlib import Path
import re
import shutil
import threading
import time
from typing import Any

from . import bookmarks_warmup, cdp, config, cookies as cookie_store, db, memory_governor, social_accounts

PLATFORM_HOME_URLS: dict[str, str] = {
    "TikTok": "https://www.tiktok.com/explore",
    "X": "https://x.com/explore",
    "Instagram": "https://www.instagram.com/",
    "YouTube": "https://www.youtube.com/",
    "Reddit": "https://www.reddit.com/",
    "LinkedIn": "https://www.linkedin.com/feed/",
    "Facebook": "https://www.facebook.com/",
    "Pinterest": "https://www.pinterest.com/",
    "Discord": "https://discord.com/channels/@me",
    "Telegram": "https://web.telegram.org/",
}

PLATFORM_STUDIO_URLS: dict[str, str] = {
    "TikTok": "https://www.tiktok.com/tiktokstudio/upload",
    "X": "https://x.com/compose/post",
    "Instagram": "https://www.instagram.com/",
    "YouTube": "https://studio.youtube.com/",
    "Reddit": "https://www.reddit.com/submit",
    "LinkedIn": "https://www.linkedin.com/feed/",
    "Facebook": "https://business.facebook.com/latest/composer",
    "Pinterest": "https://www.pinterest.com/pin-creation-tool/",
}

_HIGH_INTENT_KEYWORDS = (
    "price", "pricing", "quote", "quotation", "moq", "wholesale", "distributor",
    " bulk", "catalog", "partnership", "collab", "dm me", "how much", "where to buy",
    "demo", "trial", "enterprise", "报价", "合作", "批发", "代理", "多少钱", "怎么买", "询盘",
)
_NEGATIVE_KEYWORDS = (
    "scam", "fraud", "broken", "refund", "terrible", "worst", "fake", "ban",
    "not working", "crash", "spam", "投诉", "退款", "差评", "骗", "故障",
)

_running_task_ids: set[str] = set()
_task_lock = threading.Lock()
_slice_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="moltskin-timeslice")


def _new_id(prefix: str) -> str:
    return f"{prefix}_{os.urandom(6).hex()}"


def _primary_platform(raw: str | None, custom_platforms: list[dict[str, str]] | None = None) -> str:
    if not raw:
        return "Web"
    plats = social_accounts.parse_platforms(raw)
    if not plats:
        return "Web"
    meta = social_accounts.platform_meta(plats[0], custom_platforms)
    if meta and meta.get("label"):
        return str(meta["label"]).split(" ")[0]
    return plats[0]


def _profile_custom_platforms(row) -> list[dict[str, str]]:
    if "social_custom_platforms" not in row.keys():
        return []
    return social_accounts.normalize_custom_platforms(json.loads(row["social_custom_platforms"] or "[]"))


def _parse_compact_number(raw: str) -> int:
    s = (raw or "").strip().replace(",", "").upper()
    m = re.match(r"^(\d+(?:\.\d+)?)\s*([KMBW万]?)$", s)
    if not m:
        return 0
    val = float(m.group(1))
    unit = m.group(2)
    mult = {"K": 1_000, "M": 1_000_000, "B": 1_000_000_000, "W": 10_000, "万": 10_000}.get(unit, 1)
    return max(0, round(val * mult))


def classify_signal_intent(content: str, current_sentiment: str = "", current_type: str = "") -> tuple[str, str, str]:
    """Classify social comment/DM into `(signal_type, sentiment, suggested_reply)`."""
    low = (content or "").lower()
    matched_kw = ""
    for kw in _HIGH_INTENT_KEYWORDS:
        if kw in low:
            matched_kw = kw.strip()
            reply = (
                "Thanks for reaching out! We just sent our latest catalog, MOQ & pricing details "
                "to your DM — happy to arrange samples or a quick walkthrough."
            )
            return (current_type or "lead", "high_intent", reply)
    for kw in _NEGATIVE_KEYWORDS:
        if kw in low:
            matched_kw = kw.strip()
            reply = (
                "We're sorry to hear about this experience. Could you DM us your order/account ID "
                "so our support lead can resolve this for you right away?"
            )
            return (current_type or "negative_alert", "negative", reply)
    sentiment = current_sentiment if current_sentiment in ("high_intent", "positive", "neutral", "negative") else "positive"
    sig_type = current_type if current_type in ("lead", "mention", "comment", "competitor_viral", "negative_alert") else "comment"
    reply = "Appreciate your support! Let us know if you'd like to see a deeper breakdown in our next post."
    return (sig_type, sentiment, reply if not matched_kw else reply)


def effective_due_timestamp(task_id: str, scheduled_at: str, jitter_minutes: int) -> float:
    """Compute deterministic jittered epoch timestamp so tasks don't fire on exact robotic minutes."""
    raw = (scheduled_at or "").strip()
    if not raw:
        return float("inf")
    try:
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.now().astimezone().tzinfo)
        base_ts = dt.timestamp()
    except ValueError:
        return float("inf")

    jitter = max(0, min(int(jitter_minutes or 0), 180))
    if jitter == 0:
        return base_ts
    digest = hashlib.sha256(f"{task_id}:{raw[:16]}".encode("utf-8")).digest()
    span_sec = jitter * 60
    offset_sec = (int.from_bytes(digest[:4], "big") % (2 * span_sec + 1)) - span_sec
    return base_ts + offset_sec


# ---------------------------------------------------------------------------
# 1. Local Social Media Asset Vault & Time-Sliced Calendar
# ---------------------------------------------------------------------------

ALLOWED_MEDIA_EXTS: dict[str, str] = {
    ".mp4": "video",
    ".mov": "video",
    ".webm": "video",
    ".m4v": "video",
    ".jpg": "image",
    ".jpeg": "image",
    ".png": "image",
    ".webp": "image",
    ".gif": "image",
}
_SAFE_ASSET_RE = re.compile(r"^med_[a-f0-9]{12}_[A-Za-z0-9._-]+$")
_MAX_MEDIA_BYTES = 512 * 1024 * 1024  # 512 MB per local video/image


def media_dir() -> Path:
    d = config.DATA_DIR / "social_assets"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _sanitize_media_filename(name: str) -> tuple[str, str]:
    raw_base = Path(name or "asset").name
    ext = Path(raw_base).suffix.lower()
    if ext not in ALLOWED_MEDIA_EXTS:
        raise ValueError(f"不支持的社媒素材格式 '{ext or '无后缀'}'（支持 mp4/mov/webm/jpg/png/webp/gif）")
    stem = re.sub(r"[^A-Za-z0-9_-]+", "_", Path(raw_base).stem).strip("_")[:48] or "media"
    return f"{stem}{ext}", ALLOWED_MEDIA_EXTS[ext]


def _asset_info_from_stored(stored_path: Path, display_name: str | None = None) -> dict[str, Any]:
    ext = stored_path.suffix.lower()
    kind = ALLOWED_MEDIA_EXTS.get(ext, "image")
    mime = mimetypes.guess_type(stored_path.name)[0] or ("video/mp4" if kind == "video" else "image/png")
    fname = display_name or stored_path.name.split("_", 2)[-1]
    return {
        "id": stored_path.name,
        "filename": fname,
        "kind": kind,
        "mime": mime,
        "size_bytes": stored_path.stat().st_size,
        "url": f"/api/v1/social-ops/media/{stored_path.name}",
    }


def save_media_bytes(filename: str, content: bytes) -> dict[str, Any]:
    if not content:
        raise ValueError("上传的素材文件为空")
    if len(content) > _MAX_MEDIA_BYTES:
        raise ValueError("单个素材文件不能超过 512MB")
    safe_tail, _ = _sanitize_media_filename(filename)
    digest = hashlib.sha256(content).hexdigest()[:12]
    stored_name = f"med_{digest}_{safe_tail}"
    dest = media_dir() / stored_name
    if not dest.exists():
        dest.write_bytes(content)
    return _asset_info_from_stored(dest, display_name=Path(filename).name)


def ingest_local_media_file(file_path: str) -> dict[str, Any]:
    """Copy a local video/image (e.g. rendered by Claude Code or Codex) into Moltskin's media vault."""
    src = Path(str(file_path or "").strip()).expanduser().resolve()
    if not src.is_file():
        raise ValueError(f"本地素材文件不存在：{file_path}")
    size = src.stat().st_size
    if size <= 0:
        raise ValueError(f"本地素材文件为空：{file_path}")
    if size > _MAX_MEDIA_BYTES:
        raise ValueError("单个素材文件不能超过 512MB")
    safe_tail, _ = _sanitize_media_filename(src.name)
    h = hashlib.sha256()
    with src.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    digest = h.hexdigest()[:12]
    stored_name = f"med_{digest}_{safe_tail}"
    dest = media_dir() / stored_name
    if not dest.exists():
        shutil.copy2(src, dest)
    return _asset_info_from_stored(dest, display_name=src.name)


def get_media_file_path(asset_id: str) -> tuple[Path, str]:
    clean = (asset_id or "").strip()
    if not _SAFE_ASSET_RE.match(clean):
        raise KeyError("素材 ID 无效")
    target = (media_dir() / clean).resolve()
    if target.parent != media_dir().resolve() or not target.is_file():
        raise KeyError("素材文件不存在")
    mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
    return target, mime


def resolve_media_local_paths(media_urls: list[str]) -> list[str]:
    """Resolve stored `/api/v1/social-ops/media/...` URLs (or local paths) back to real files for CDP upload."""
    resolved: list[str] = []
    prefix = "/api/v1/social-ops/media/"
    for item in media_urls or []:
        raw = str(item or "").strip()
        if not raw:
            continue
        if raw.startswith(prefix):
            asset_id = raw[len(prefix) :].split("?", 1)[0]
            try:
                p, _ = get_media_file_path(asset_id)
                resolved.append(str(p))
            except KeyError:
                continue
        elif not raw.startswith(("http://", "https://")):
            cand = Path(raw).expanduser()
            if cand.is_file():
                resolved.append(str(cand.resolve()))
    return resolved


def _normalize_media_urls_input(payload: dict[str, Any]) -> list[str]:
    urls: list[str] = []
    raw_urls = payload.get("media_urls")
    if isinstance(raw_urls, list):
        for u in raw_urls:
            s = str(u or "").strip()
            if not s:
                continue
            if s.startswith(("/api/v1/social-ops/media/", "http://", "https://")):
                urls.append(s)
            else:
                staged = ingest_local_media_file(s)
                urls.append(staged["url"])
    raw_paths = payload.get("media_paths")
    if isinstance(raw_paths, list):
        for fp in raw_paths:
            s = str(fp or "").strip()
            if not s:
                continue
            staged = ingest_local_media_file(s)
            if staged["url"] not in urls:
                urls.append(staged["url"])
    return urls


def _describe_media_url(u: str) -> dict[str, str]:
    clean = str(u or "").split("?", 1)[0]
    fname = clean.rsplit("/", 1)[-1]
    if fname.startswith("med_") and fname.count("_") >= 2:
        fname = fname.split("_", 2)[2]
    ext = Path(fname).suffix.lower()
    kind = ALLOWED_MEDIA_EXTS.get(ext, "video" if ext in {".mp4", ".mov", ".webm"} else "image")
    return {"url": u, "filename": fname, "kind": kind}


def _hydrate_calendar_row(row: Any) -> dict[str, Any]:
    d = dict(row)
    urls = json.loads(d.get("media_urls") or "[]")
    d["media_urls"] = urls
    d["media_items"] = [_describe_media_url(u) for u in urls]
    d["swap_out_after"] = bool(d.get("swap_out_after", 1))
    return d


def list_calendar_tasks(
    *,
    domain: str = "social",
    month: str | None = None,
    profile_id: str | None = None,
    status: str | None = None,
) -> list[dict[str, Any]]:
    clauses = ["t.domain = ?"]
    params: list[Any] = [domain or "social"]
    if month and re.match(r"^\d{4}-\d{2}$", month):
        clauses.append("substr(t.scheduled_at, 1, 7) = ?")
        params.append(month)
    if profile_id:
        clauses.append("t.profile_id = ?")
        params.append(profile_id)
    if status and status != "all":
        clauses.append("t.status = ?")
        params.append(status)

    where_sql = " AND ".join(clauses)
    with db.session() as conn:
        rows = conn.execute(
            f"""
            SELECT t.*, p.name AS profile_name, p.account_username, p.social_platform AS profile_platform
              FROM ops_calendar_tasks t
              LEFT JOIN profiles p ON p.id = t.profile_id
             WHERE {where_sql}
             ORDER BY t.scheduled_at ASC, t.created_at ASC
            """,
            tuple(params),
        ).fetchall()
    return [_hydrate_calendar_row(r) for r in rows]


def create_calendar_task(payload: dict[str, Any]) -> dict[str, Any]:
    title = str(payload.get("title") or "").strip()
    if not title:
        raise ValueError("请填写排期任务标题")
    task_type = str(payload.get("task_type") or "post").strip()
    if task_type not in ("post", "warmup", "inspect", "interact"):
        raise ValueError("不支持的任务类型")
    domain = str(payload.get("domain") or "social").strip()
    if domain not in ("social", "ecommerce", "scraper"):
        domain = "social"

    scheduled_at = str(payload.get("scheduled_at") or "").strip()
    if not scheduled_at:
        scheduled_at = datetime.now().astimezone().strftime("%Y-%m-%dT%H:%M")

    profile_id = str(payload.get("profile_id") or "").strip() or None
    platform = str(payload.get("platform") or "").strip()
    tz_name = str(payload.get("timezone") or "").strip()

    with db.session() as conn:
        if profile_id:
            prof = conn.execute(
                "SELECT p.*, px.timezone AS proxy_tz, px.country AS proxy_country "
                "FROM profiles p LEFT JOIN proxies px ON px.id = p.proxy_id WHERE p.id = ?",
                (profile_id,),
            ).fetchone()
            if prof is None:
                raise ValueError("关联的浏览器窗口不存在")
            if not platform:
                platform = _primary_platform(prof["social_platform"], _profile_custom_platforms(prof))
            if not tz_name:
                tz_name = prof["browser_timezone"] or prof["proxy_tz"] or "UTC"
            if task_type == "post" and not payload.get("force_override_lock"):
                lock_row = conn.execute(
                    "SELECT current_day, total_days, post_lock, status FROM social_warmup_plans WHERE profile_id=?",
                    (profile_id,),
                ).fetchone()
                if lock_row and lock_row["status"] == "active" and int(lock_row["post_lock"] or 0) == 1:
                    raise ValueError(
                        f"新号冷启动防呆锁拦截：窗口「{prof['name']}」当前处于阶梯养号 Day {lock_row['current_day']}/{lock_row['total_days']} 冷启动期，"
                        "前 3~4 天盲目发帖极易触发 0 播限流或封号。请先推进养号，或在阶梯养号页手动解除防呆锁。"
                    )

        tid = _new_id("cal")
        now_iso = db.now()
        status = str(payload.get("status") or "scheduled").strip()
        if status not in ("draft", "pending_approval", "scheduled"):
            status = "scheduled"

        target_url = str(payload.get("target_url") or "").strip()
        if not target_url and platform:
            target_url = (
                PLATFORM_STUDIO_URLS.get(platform, "")
                if task_type == "post"
                else PLATFORM_HOME_URLS.get(platform, "")
            )

        media_urls = _normalize_media_urls_input(payload)
        jitter_min = max(0, min(int(payload.get("jitter_minutes", 10)), 180))
        slice_min = max(1, min(int(payload.get("slice_duration_min", 8)), 120))
        swap_after = 1 if payload.get("swap_out_after", True) else 0

        conn.execute(
            """
            INSERT INTO ops_calendar_tasks (
              id, domain, profile_id, platform, task_type, title, content_body, media_urls,
              target_url, scheduled_at, timezone, jitter_minutes, slice_duration_min,
              swap_out_after, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                tid,
                domain,
                profile_id,
                platform or "TikTok",
                task_type,
                title[:160],
                str(payload.get("content_body") or ""),
                json.dumps(media_urls, ensure_ascii=False),
                target_url,
                scheduled_at,
                tz_name or "UTC",
                jitter_min,
                slice_min,
                swap_after,
                status,
                now_iso,
                now_iso,
            ),
        )
        row = conn.execute(
            "SELECT t.*, p.name AS profile_name, p.account_username "
            "FROM ops_calendar_tasks t LEFT JOIN profiles p ON p.id = t.profile_id WHERE t.id = ?",
            (tid,),
        ).fetchone()
    db.log("social.calendar_create", tid, {"title": title, "task_type": task_type, "profile_id": profile_id})
    return _hydrate_calendar_row(row)


def update_calendar_task(task_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    with db.session() as conn:
        cur = conn.execute("SELECT * FROM ops_calendar_tasks WHERE id=?", (task_id,)).fetchone()
        if cur is None:
            raise KeyError("排期任务不存在")
        fields: dict[str, Any] = {}
        for key in ("title", "content_body", "target_url", "scheduled_at", "timezone", "platform", "task_type", "status"):
            if key in payload and payload[key] is not None:
                fields[key] = str(payload[key]).strip()
        if "profile_id" in payload:
            fields["profile_id"] = str(payload["profile_id"] or "").strip() or None
        if "jitter_minutes" in payload:
            fields["jitter_minutes"] = max(0, min(int(payload["jitter_minutes"]), 180))
        if "slice_duration_min" in payload:
            fields["slice_duration_min"] = max(1, min(int(payload["slice_duration_min"]), 120))
        if "swap_out_after" in payload:
            fields["swap_out_after"] = 1 if payload["swap_out_after"] else 0
        if "media_urls" in payload or "media_paths" in payload:
            fields["media_urls"] = json.dumps(_normalize_media_urls_input(payload), ensure_ascii=False)
        if fields:
            fields["updated_at"] = db.now()
            assign = ", ".join(f"{k}=?" for k in fields)
            conn.execute(f"UPDATE ops_calendar_tasks SET {assign} WHERE id=?", (*fields.values(), task_id))
        row = conn.execute(
            "SELECT t.*, p.name AS profile_name, p.account_username "
            "FROM ops_calendar_tasks t LEFT JOIN profiles p ON p.id = t.profile_id WHERE t.id = ?",
            (task_id,),
        ).fetchone()
    return _hydrate_calendar_row(row)


def delete_calendar_task(task_id: str) -> bool:
    with db.session() as conn:
        deleted = conn.execute("DELETE FROM ops_calendar_tasks WHERE id=?", (task_id,)).rowcount
    return bool(deleted)


def batch_create_calendar_tasks(payload: dict[str, Any]) -> dict[str, Any]:
    """Batch schedule multiple video/image + caption posts with automatic staggered timing."""
    raw_items = payload.get("items")
    if not isinstance(raw_items, list) or not raw_items:
        raise ValueError("请至少提供 1 条待排期的视频或图文素材")
    if len(raw_items) > 60:
        raise ValueError("单次最多批量排入 60 条素材任务")

    default_profile_id = str(payload.get("profile_id") or "").strip() or None
    default_platform = str(payload.get("platform") or "TikTok").strip() or "TikTok"
    interval_min = max(5, min(int(payload.get("interval_minutes") or 720), 10080))
    jitter_min = max(0, min(int(payload.get("jitter_minutes", 12)), 180))
    swap_after = bool(payload.get("swap_out_after", True))

    raw_start = str(payload.get("start_at") or "").strip()
    try:
        base_dt = datetime.fromisoformat(raw_start) if raw_start else (datetime.now().astimezone() + timedelta(hours=1))
    except ValueError:
        base_dt = datetime.now().astimezone() + timedelta(hours=1)

    created: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_items):
        if not isinstance(item, dict):
            continue
        sched_str = str(item.get("scheduled_at") or "").strip()
        if not sched_str:
            slot_dt = base_dt + timedelta(minutes=idx * interval_min)
            sched_str = slot_dt.strftime("%Y-%m-%dT%H:%M")
        raw_title = str(item.get("title") or "").strip()
        body_txt = str(item.get("content_body") or "").strip()
        if not raw_title:
            raw_title = (body_txt.splitlines()[0][:48] if body_txt else f"社媒素材排期 #{idx + 1}")
        task_payload = {
            "domain": "social",
            "task_type": str(item.get("task_type") or "post"),
            "profile_id": item.get("profile_id") or default_profile_id,
            "platform": item.get("platform") or default_platform,
            "scheduled_at": sched_str,
            "title": raw_title,
            "content_body": body_txt,
            "media_urls": item.get("media_urls") if isinstance(item.get("media_urls"), list) else [],
            "media_paths": item.get("media_paths") if isinstance(item.get("media_paths"), list) else [],
            "target_url": str(item.get("target_url") or "").strip(),
            "jitter_minutes": int(item.get("jitter_minutes", jitter_min)),
            "slice_duration_min": int(item.get("slice_duration_min", 10)),
            "swap_out_after": item.get("swap_out_after", swap_after),
            "force_override_lock": bool(payload.get("force_override_lock", False)),
        }
        created.append(create_calendar_task(task_payload))

    return {"created_count": len(created), "tasks": created}


def execute_calendar_task(task_id: str) -> dict[str, Any]:
    """Execute one calendar task inside a bounded Time-Slice lease, then swap out if configured."""
    from . import launcher

    with _task_lock:
        if task_id in _running_task_ids:
            return {"task_id": task_id, "status": "running", "summary": "任务正在执行中"}
        _running_task_ids.add(task_id)

    try:
        with db.session() as conn:
            task = conn.execute("SELECT * FROM ops_calendar_tasks WHERE id=?", (task_id,)).fetchone()
            if task is None:
                raise KeyError("排期任务不存在")
            conn.execute(
                "UPDATE ops_calendar_tasks SET status='running', updated_at=? WHERE id=?",
                (db.now(), task_id),
            )

        profile_id = task["profile_id"]
        task_type = task["task_type"]
        platform = task["platform"] or "TikTok"
        swap_after = bool(task["swap_out_after"])

        if not profile_id:
            summary = "未绑定目标窗口，已完成排期标记"
            with db.session() as conn:
                conn.execute(
                    "UPDATE ops_calendar_tasks SET status='completed', last_run_at=?, result_summary=?, updated_at=? WHERE id=?",
                    (db.now(), summary, db.now(), task_id),
                )
            return {"task_id": task_id, "status": "completed", "summary": summary}

        with db.session() as conn:
            prof = conn.execute("SELECT * FROM profiles WHERE id=?", (profile_id,)).fetchone()
            active_sess = conn.execute(
                "SELECT id FROM sessions WHERE profile_id=? AND state IN ('starting','running') LIMIT 1",
                (profile_id,),
            ).fetchone()
        if prof is None:
            raise ValueError("绑定的窗口已被删除")

        was_running = active_sess is not None
        memory_governor.acquire_lease(profile_id, f"timeslice:{task_type}")
        swapped_out = False
        try:
            if not was_running:
                memory_governor.ensure_capacity_for_launch(profile_id, force_evict_idle=True)
                launcher.launch(profile_id, actor="timeslice", background=True)
                time.sleep(0.8)

            profile_dir = config.stored_profile_directory(profile_id, prof["user_data_dir"])
            if task_type == "warmup":
                feed_url = task["target_url"] or PLATFORM_HOME_URLS.get(platform, "https://www.tiktok.com/explore")
                urls = [feed_url] + bookmarks_warmup.WARMUP_PRESETS["social_global"][:2]
                res = bookmarks_warmup.run_cookie_robot_on_directory(
                    profile_dir, urls, dwell_seconds=2.4, scroll_rounds=3
                )
                with db.session() as conn:
                    conn.execute(
                        "UPDATE profiles SET cookie_robot_warmed_at=?, updated_at=? WHERE id=?",
                        (db.now(), db.now(), profile_id),
                    )
                summary = f"完成 {platform} 站内推荐流拟人刷流养号（访问 {res['succeeded']}/{res['visited_total']} 页）"
            elif task_type == "inspect":
                snap = inspect_profile_health_and_metrics(profile_id, auto_launch_slice=False)
                summary = f"巡检完成：{snap['health_status']} · 粉丝 {snap['followers']} · 近7天曝光 {snap['views_7d']}"
            elif task_type == "post":
                studio_url = task["target_url"] or PLATFORM_STUDIO_URLS.get(platform, "https://x.com/compose/post")
                cdp.navigate(profile_dir, studio_url, wait_until="domcontentloaded", timeout=20.0)
                local_files = resolve_media_local_paths(json.loads(task["media_urls"] or "[]"))
                uploaded_ok = False
                if local_files:
                    time.sleep(1.0)
                    try:
                        cdp.set_file_input(profile_dir, local_files)
                        uploaded_ok = True
                        time.sleep(0.8)
                    except Exception:  # noqa: BLE001
                        uploaded_ok = False
                body = (task["content_body"] or "").strip()
                typed_ok = False
                if body:
                    for sel in ("[contenteditable='true']", "textarea", "[role='textbox']"):
                        try:
                            cdp.fill(profile_dir, sel, body[:500], humanize_input=True, speed=1.35)
                            typed_ok = True
                            break
                        except Exception:  # noqa: BLE001
                            continue
                parts_done = []
                if uploaded_ok:
                    parts_done.append(f"挂入 {len(local_files)} 个本地素材")
                if typed_ok:
                    parts_done.append("拟人敲入文案草稿")
                summary = (
                    f"已打开 {platform} 创作者页面并{'、'.join(parts_done)}（待确认发布）"
                    if parts_done
                    else f"已就绪 {platform} 创作者发布页（{studio_url}）"
                )
            else:
                nav_url = task["target_url"] or PLATFORM_HOME_URLS.get(platform, "https://x.com/notifications")
                cdp.navigate(profile_dir, nav_url, wait_until="domcontentloaded", timeout=18.0)
                summary = f"已完成 {platform} 互动通知页时间片巡检"

            final_status = "pending_approval" if (task_type == "post" and not swap_after) else "completed"
        finally:
            memory_governor.release_lease(profile_id)
            if swap_after and not int(prof["pinned_resident"] or 0):
                try:
                    memory_governor.hibernate_profile(profile_id, reason="timeslice_complete", force=False)
                    swapped_out = True
                    summary += " · 已自动休眠换出释放内存"
                except Exception:  # noqa: BLE001
                    pass

        now_iso = db.now()
        with db.session() as conn:
            conn.execute(
                "UPDATE ops_calendar_tasks SET status=?, last_run_at=?, result_summary=?, updated_at=? WHERE id=?",
                (final_status, now_iso, summary[:300], now_iso, task_id),
            )
        db.log(
            "social.timeslice_run",
            profile_id,
            {"task_id": task_id, "task_type": task_type, "swapped_out": swapped_out},
            actor="timeslice",
        )
        return {
            "task_id": task_id,
            "status": final_status,
            "swapped_out": swapped_out,
            "summary": summary,
        }
    except Exception as exc:  # noqa: BLE001
        err_msg = str(exc)[:260]
        with db.session() as conn:
            conn.execute(
                "UPDATE ops_calendar_tasks SET status='failed', last_run_at=?, result_summary=?, updated_at=? WHERE id=?",
                (db.now(), f"执行异常：{err_msg}", db.now(), task_id),
            )
        return {"task_id": task_id, "status": "failed", "summary": err_msg}
    finally:
        with _task_lock:
            _running_task_ids.discard(task_id)


def tick_due_timeslice_tasks() -> int:
    """Dispatch due `scheduled` tasks in waves bounded by `timeslice_concurrency`."""
    slice_cap = max(1, int(db.get_setting("timeslice_concurrency", 3)))
    with _task_lock:
        in_flight = len(_running_task_ids)
    available_slots = max(0, slice_cap - in_flight)
    if available_slots == 0:
        return 0

    now_ts = time.time()
    with db.session() as conn:
        rows = conn.execute(
            "SELECT id, scheduled_at, jitter_minutes FROM ops_calendar_tasks "
            "WHERE status = 'scheduled' ORDER BY scheduled_at ASC LIMIT 25"
        ).fetchall()

    dispatched = 0
    for r in rows:
        if dispatched >= available_slots:
            break
        tid = r["id"]
        with _task_lock:
            if tid in _running_task_ids:
                continue
        due_ts = effective_due_timestamp(tid, r["scheduled_at"], r["jitter_minutes"])
        if due_ts <= now_ts and (now_ts - due_ts) <= 86400:
            _slice_executor.submit(execute_calendar_task, tid)
            dispatched += 1
    return dispatched


# ---------------------------------------------------------------------------
# 2. Account Analytics & Shadowban / Environment Health Detection
# ---------------------------------------------------------------------------

def _evaluate_account_health(
    *,
    prof: dict[str, Any],
    proxy: dict[str, Any] | None,
    cookies_count: int,
    posts_count: int,
    views_7d: int,
    zero_view_streak: int,
    login_wall_detected: bool = False,
) -> tuple[str, list[str]]:
    notes: list[str] = []
    status = "healthy"

    if proxy is None:
        notes.append("未绑定独立代理 IP，多账号直连存在同出口关联风险")
        status = "proxy_issue"
    elif proxy.get("status") in ("failed", "mismatch"):
        notes.append(f"代理通道异常（状态：{proxy.get('status')}），建议立即更换或重测")
        status = "proxy_issue"
    else:
        lat = proxy.get("latency_ms")
        if lat and int(lat) > 900:
            notes.append(f"代理延迟偏高（{lat} ms），可能影响视频上传与推荐流加载")
            if status == "healthy":
                status = "warning"
        else:
            cc = proxy.get("country") or "海外"
            notes.append(f"独立代理出口正常（{cc}{f' · {lat}ms' if lat else ''}）")

    if login_wall_detected or (prof.get("account_username") and cookies_count == 0 and not prof.get("last_opened_at")):
        notes.append("尚未建立持久化登录 Cookie，首次打开将自动填入托管凭证")
        if login_wall_detected:
            status = "auth_expired"

    if zero_view_streak >= 3 or (posts_count >= 3 and 0 < views_7d < 35):
        status = "shadowban_risk"
        notes.append(
            f"近 {max(zero_view_streak, 3)} 条内容连续 0 播/极低曝光（7天播放 {views_7d}），疑似触发平台限流，建议暂停硬广发帖并排入 48h 站内刷流养号"
        )
    elif posts_count > 0 and views_7d >= 35:
        notes.append("近期内容自然推荐分发正常，未见 0 播限流特征")

    return status, notes


def record_account_snapshot(profile_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    with db.session() as conn:
        prof = conn.execute("SELECT * FROM profiles WHERE id=?", (profile_id,)).fetchone()
        if prof is None:
            raise KeyError("环境不存在")
        proxy = (
            conn.execute("SELECT * FROM proxies WHERE id=?", (prof["proxy_id"],)).fetchone()
            if prof["proxy_id"]
            else None
        )
        prev = conn.execute(
            "SELECT followers FROM social_account_snapshots WHERE profile_id=? ORDER BY captured_at DESC LIMIT 1",
            (profile_id,),
        ).fetchone()

    prof_dict = dict(prof)
    proxy_dict = dict(proxy) if proxy else None
    profile_dir = config.stored_profile_directory(profile_id, prof["user_data_dir"])
    try:
        ck_count = len(cookie_store.read_chromium_cookies(profile_dir))
    except Exception:  # noqa: BLE001
        ck_count = 0

    followers = max(0, int(payload.get("followers") or 0))
    prev_followers = int(prev["followers"]) if prev else followers
    followers_delta = int(payload.get("followers_delta", followers - prev_followers))
    following = max(0, int(payload.get("following") or 0))
    posts_count = max(0, int(payload.get("posts_count") or 0))
    views_7d = max(0, int(payload.get("views_7d") or 0))
    likes_7d = max(0, int(payload.get("likes_7d") or 0))
    comments_7d = max(0, int(payload.get("comments_7d") or 0))
    shares_7d = max(0, int(payload.get("shares_7d") or 0))
    zero_streak = max(0, int(payload.get("zero_view_streak") or 0))

    if "engagement_rate" in payload and payload["engagement_rate"] is not None:
        eng_rate = round(float(payload["engagement_rate"]), 2)
    elif views_7d > 0:
        eng_rate = round(((likes_7d + comments_7d + shares_7d) / views_7d) * 100.0, 2)
    elif followers > 0:
        eng_rate = round(((likes_7d + comments_7d + shares_7d) / followers) * 100.0, 2)
    else:
        eng_rate = 0.0

    health_status, health_notes = _evaluate_account_health(
        prof=prof_dict,
        proxy=proxy_dict,
        cookies_count=ck_count,
        posts_count=posts_count,
        views_7d=views_7d,
        zero_view_streak=zero_streak,
        login_wall_detected=bool(payload.get("login_wall_detected", False)),
    )
    if payload.get("health_status") in ("healthy", "warning", "shadowban_risk", "auth_expired", "proxy_issue"):
        health_status = str(payload["health_status"])
    if isinstance(payload.get("health_notes"), list) and payload["health_notes"]:
        health_notes = [str(x) for x in payload["health_notes"][:6]]

    sid = _new_id("snap")
    now_iso = db.now()
    platform = str(payload.get("platform") or _primary_platform(prof["social_platform"], _profile_custom_platforms(prof)))
    handle = str(payload.get("handle") or prof["account_username"] or prof["name"])
    source = str(payload.get("source") or "manual")

    with db.session() as conn:
        conn.execute(
            """
            INSERT INTO social_account_snapshots (
              id, profile_id, platform, handle, followers, followers_delta, following,
              posts_count, views_7d, likes_7d, comments_7d, shares_7d, engagement_rate,
              zero_view_streak, health_status, health_notes, source, captured_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                sid, profile_id, platform, handle, followers, followers_delta, following,
                posts_count, views_7d, likes_7d, comments_7d, shares_7d, eng_rate,
                zero_streak, health_status, json.dumps(health_notes, ensure_ascii=False),
                source, now_iso,
            ),
        )
        row = conn.execute("SELECT * FROM social_account_snapshots WHERE id=?", (sid,)).fetchone()
    out = dict(row)
    out["health_notes"] = json.loads(out["health_notes"] or "[]")
    return out


def _extract_metrics_from_text(text: str) -> dict[str, int]:
    """Best-effort stealth extraction of follower/view metrics from visible profile page text."""
    out: dict[str, int] = {}
    if not text:
        return out
    patterns = [
        ("followers", r"(\d+(?:[.,]\d+)?\s*[KMBW万]?)\s*(?:Followers|Subscribers|粉丝|关注者)", re.IGNORECASE),
        ("following", r"(\d+(?:[.,]\d+)?\s*[KMBW万]?)\s*(?:Following|正在关注)", re.IGNORECASE),
        ("likes_7d", r"(\d+(?:[.,]\d+)?\s*[KMBW万]?)\s*(?:Likes|获赞|赞)", re.IGNORECASE),
        ("views_7d", r"(\d+(?:[.,]\d+)?\s*[KMBW万]?)\s*(?:Views|Impressions|播放|浏览)", re.IGNORECASE),
    ]
    for key, pat, flags in patterns:
        m = re.search(pat, text, flags)
        if m:
            out[key] = _parse_compact_number(m.group(1))
    return out


def inspect_profile_health_and_metrics(
    profile_id: str,
    *,
    auto_launch_slice: bool = False,
) -> dict[str, Any]:
    """Inspect proxy alignment, login Cookie persistence, and (when running) live DOM metrics."""
    from . import launcher

    with db.session() as conn:
        prof = conn.execute("SELECT * FROM profiles WHERE id=?", (profile_id,)).fetchone()
        if prof is None:
            raise KeyError("环境不存在")
        sess = conn.execute(
            "SELECT id FROM sessions WHERE profile_id=? AND state IN ('starting','running') LIMIT 1",
            (profile_id,),
        ).fetchone()
        prev = conn.execute(
            "SELECT * FROM social_account_snapshots WHERE profile_id=? ORDER BY captured_at DESC LIMIT 1",
            (profile_id,),
        ).fetchone()

    was_running = sess is not None
    launched_temp = False
    extracted: dict[str, Any] = {}
    login_wall = False

    if was_running or auto_launch_slice:
        try:
            if not was_running and auto_launch_slice:
                memory_governor.acquire_lease(profile_id, "inspect")
                memory_governor.ensure_capacity_for_launch(profile_id, force_evict_idle=True)
                launcher.launch(profile_id, actor="social_inspect", background=True)
                launched_temp = True
                time.sleep(0.8)

            profile_dir = config.stored_profile_directory(profile_id, prof["user_data_dir"])
            snap = cdp.snapshot(profile_dir, max_elements=60, include_text=True)
            page_text = str(snap.get("text") or "")
            page_url = str(snap.get("url") or "").lower()
            extracted = _extract_metrics_from_text(page_text)
            if any(tok in page_url for tok in ("/login", "/signin", "i/flow/login", "accounts/login")):
                login_wall = True
        except Exception:  # noqa: BLE001
            pass
        finally:
            if launched_temp:
                memory_governor.release_lease(profile_id)
                if not int(prof["pinned_resident"] or 0):
                    try:
                        memory_governor.hibernate_profile(profile_id, reason="inspect_complete", force=False)
                    except Exception:  # noqa: BLE001
                        pass

    base_payload: dict[str, Any] = {
        "followers": extracted.get("followers", prev["followers"] if prev else 0),
        "following": extracted.get("following", prev["following"] if prev else 0),
        "posts_count": prev["posts_count"] if prev else 0,
        "views_7d": extracted.get("views_7d", prev["views_7d"] if prev else 0),
        "likes_7d": extracted.get("likes_7d", prev["likes_7d"] if prev else 0),
        "comments_7d": prev["comments_7d"] if prev else 0,
        "shares_7d": prev["shares_7d"] if prev else 0,
        "zero_view_streak": prev["zero_view_streak"] if prev else 0,
        "login_wall_detected": login_wall,
        "source": "cdp_live" if (was_running or launched_temp) else "env_audit",
    }
    return record_account_snapshot(profile_id, base_payload)


def get_analytics_dashboard(platform_filter: str = "all") -> dict[str, Any]:
    with db.session() as conn:
        profiles = conn.execute(
            """
            SELECT p.*, px.name AS proxy_name, px.exit_ip, px.country AS proxy_country,
                   px.latency_ms AS proxy_latency, px.status AS proxy_status
              FROM profiles p
              LEFT JOIN proxies px ON px.id = p.proxy_id
             ORDER BY p.created_at ASC
            """
        ).fetchall()
        latest_snaps = conn.execute(
            """
            SELECT s.*
              FROM social_account_snapshots s
              JOIN (
                SELECT profile_id, MAX(captured_at) AS max_cap
                  FROM social_account_snapshots
                 GROUP BY profile_id
              ) m ON s.profile_id = m.profile_id AND s.captured_at = m.max_cap
            """
        ).fetchall()
        history_rows = conn.execute(
            """
            SELECT substr(captured_at, 1, 10) AS day,
                   SUM(followers) AS followers,
                   SUM(views_7d) AS views,
                   SUM(likes_7d + comments_7d + shares_7d) AS interactions
              FROM social_account_snapshots
             GROUP BY substr(captured_at, 1, 10)
             ORDER BY day ASC
             LIMIT 30
            """
        ).fetchall()

    snap_by_pid = {r["profile_id"]: dict(r) for r in latest_snaps}
    accounts: list[dict[str, Any]] = []

    for p in profiles:
        plat = _primary_platform(p["social_platform"], _profile_custom_platforms(p))
        if platform_filter and platform_filter != "all" and plat.lower() != platform_filter.lower():
            continue
        snap = snap_by_pid.get(p["id"])
        if snap:
            notes = json.loads(snap.get("health_notes") or "[]")
            health_status = snap["health_status"]
        else:
            proxy_stub = (
                {"status": p["proxy_status"], "country": p["proxy_country"], "latency_ms": p["proxy_latency"]}
                if p["proxy_id"]
                else None
            )
            health_status, notes = _evaluate_account_health(
                prof=dict(p),
                proxy=proxy_stub,
                cookies_count=1 if p["last_opened_at"] else 0,
                posts_count=0,
                views_7d=0,
                zero_view_streak=0,
            )
        accounts.append(
            {
                "profile_id": p["id"],
                "profile_name": p["name"],
                "status": p["status"],
                "hibernated": bool(p["hibernated_at"]),
                "pinned_resident": bool(p["pinned_resident"]),
                "platform": snap["platform"] if snap else plat,
                "handle": (snap["handle"] if snap else "") or p["account_username"] or "—",
                "proxy_country": p["proxy_country"] or "",
                "proxy_exit_ip": p["exit_ip"] or "",
                "proxy_latency": p["proxy_latency"],
                "followers": int(snap["followers"]) if snap else 0,
                "followers_delta": int(snap["followers_delta"]) if snap else 0,
                "posts_count": int(snap["posts_count"]) if snap else 0,
                "views_7d": int(snap["views_7d"]) if snap else 0,
                "likes_7d": int(snap["likes_7d"]) if snap else 0,
                "comments_7d": int(snap["comments_7d"]) if snap else 0,
                "shares_7d": int(snap["shares_7d"]) if snap else 0,
                "engagement_rate": float(snap["engagement_rate"]) if snap else 0.0,
                "zero_view_streak": int(snap["zero_view_streak"]) if snap else 0,
                "health_status": health_status,
                "health_notes": notes,
                "warmed_at": p["cookie_robot_warmed_at"],
                "captured_at": snap["captured_at"] if snap else None,
            }
        )

    total_followers = sum(a["followers"] for a in accounts)
    net_delta = sum(a["followers_delta"] for a in accounts)
    total_views = sum(a["views_7d"] for a in accounts)
    eng_values = [a["engagement_rate"] for a in accounts if a["engagement_rate"] > 0]
    avg_eng = round(sum(eng_values) / len(eng_values), 2) if eng_values else 0.0

    shadowban_cnt = sum(1 for a in accounts if a["health_status"] == "shadowban_risk")
    issue_cnt = sum(1 for a in accounts if a["health_status"] in ("proxy_issue", "auth_expired", "warning"))
    healthy_cnt = sum(1 for a in accounts if a["health_status"] == "healthy")

    return {
        "summary": {
            "accounts_total": len(accounts),
            "total_followers": total_followers,
            "followers_delta": net_delta,
            "total_views_7d": total_views,
            "avg_engagement_rate": avg_eng,
            "healthy_count": healthy_cnt,
            "shadowban_risk_count": shadowban_cnt,
            "issue_count": issue_cnt,
        },
        "accounts": accounts,
        "daily_trend": [dict(r) for r in history_rows],
    }


def export_analytics_csv() -> str:
    dash = get_analytics_dashboard()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "窗口名称", "平台", "账号 Handle", "出口地区/IP", "粉丝数", "净增粉",
        "累计发帖", "点赞", "评论", "更新时间",
    ])
    for a in dash["accounts"]:
        writer.writerow([
            a["profile_name"],
            a["platform"],
            a["handle"],
            f"{a['proxy_country']} {a['proxy_exit_ip']}".strip(),
            a["followers"],
            a["followers_delta"],
            a["posts_count"],
            a["likes_7d"],
            a["comments_7d"],
            a["captured_at"] or "",
        ])
    return buf.getvalue()


# ---------------------------------------------------------------------------
# 3. Competitor Watchlist & High-Intent B2B Leads / Sentiment Radar
# ---------------------------------------------------------------------------

def list_competitors(platform: str = "all") -> list[dict[str, Any]]:
    with db.session() as conn:
        if platform and platform != "all":
            rows = conn.execute(
                "SELECT c.*, p.name AS scout_profile_name FROM social_competitors c "
                "LEFT JOIN profiles p ON p.id = c.scout_profile_id "
                "WHERE lower(c.platform) = lower(?) ORDER BY c.viral_alert DESC, c.followers DESC",
                (platform,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT c.*, p.name AS scout_profile_name FROM social_competitors c "
                "LEFT JOIN profiles p ON p.id = c.scout_profile_id "
                "ORDER BY c.viral_alert DESC, c.followers DESC"
            ).fetchall()
    out = [dict(r) for r in rows]
    for item in out:
        item["viral_alert"] = bool(item.get("viral_alert"))
    return out


def create_competitor(payload: dict[str, Any]) -> dict[str, Any]:
    handle = str(payload.get("handle") or "").strip()
    if not handle:
        raise ValueError("请填写竞品账号 Handle（如 @brand_global）")
    platform = str(payload.get("platform") or "TikTok").strip() or "TikTok"
    display_name = str(payload.get("display_name") or handle.lstrip("@")).strip()
    profile_url = str(payload.get("profile_url") or "").strip()
    if not profile_url:
        clean_h = handle.lstrip("@")
        url_templates = {
            "TikTok": f"https://www.tiktok.com/@{clean_h}",
            "X": f"https://x.com/{clean_h}",
            "Instagram": f"https://www.instagram.com/{clean_h}/",
            "YouTube": f"https://www.youtube.com/@{clean_h}",
            "Reddit": f"https://www.reddit.com/user/{clean_h}/",
            "LinkedIn": f"https://www.linkedin.com/company/{clean_h}/",
        }
        profile_url = url_templates.get(platform, f"https://x.com/{clean_h}")

    followers = max(0, int(payload.get("followers") or 0))
    avg_views = max(0, int(payload.get("avg_views") or 0))
    viral_views = max(0, int(payload.get("latest_viral_views") or 0))
    viral_alert = 1 if (payload.get("viral_alert") or (avg_views > 0 and viral_views >= avg_views * 2.2)) else 0

    cid = _new_id("comp")
    now_iso = db.now()
    scout_pid = str(payload.get("scout_profile_id") or "").strip() or None

    with db.session() as conn:
        conn.execute(
            """
            INSERT INTO social_competitors (
              id, platform, handle, display_name, profile_url, scout_profile_id, category,
              followers, followers_delta, posts_per_week, avg_views, engagement_rate,
              viral_alert, latest_viral_title, latest_viral_views, latest_viral_url,
              last_checked_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                cid,
                platform,
                handle if handle.startswith(("@", "u/", "r/")) else f"@{handle}",
                display_name,
                profile_url,
                scout_pid,
                str(payload.get("category") or "").strip(),
                followers,
                int(payload.get("followers_delta") or 0),
                float(payload.get("posts_per_week") or 0.0),
                avg_views,
                float(payload.get("engagement_rate") or 0.0),
                viral_alert,
                str(payload.get("latest_viral_title") or "").strip(),
                viral_views,
                str(payload.get("latest_viral_url") or "").strip(),
                now_iso if followers or avg_views else None,
                now_iso,
                now_iso,
            ),
        )
        row = conn.execute("SELECT * FROM social_competitors WHERE id=?", (cid,)).fetchone()
    d = dict(row)
    d["viral_alert"] = bool(d["viral_alert"])
    return d


def delete_competitor(comp_id: str) -> bool:
    with db.session() as conn:
        deleted = conn.execute("DELETE FROM social_competitors WHERE id=?", (comp_id,)).rowcount
    return bool(deleted)


def list_signals(
    *,
    sentiment: str = "all",
    status: str = "all",
) -> list[dict[str, Any]]:
    clauses = ["1=1"]
    params: list[Any] = []
    if sentiment and sentiment != "all":
        clauses.append("s.sentiment = ?")
        params.append(sentiment)
    if status and status != "all":
        clauses.append("s.status = ?")
        params.append(status)
    where_sql = " AND ".join(clauses)
    with db.session() as conn:
        rows = conn.execute(
            f"""
            SELECT s.*, p.name AS profile_name
              FROM social_signals s
              LEFT JOIN profiles p ON p.id = s.profile_id
             WHERE {where_sql}
             ORDER BY
               CASE s.sentiment WHEN 'high_intent' THEN 0 WHEN 'negative' THEN 1 ELSE 2 END,
               s.captured_at DESC
             LIMIT 100
            """,
            tuple(params),
        ).fetchall()
    return [dict(r) for r in rows]


def create_signal(payload: dict[str, Any]) -> dict[str, Any]:
    content = str(payload.get("content") or "").strip()
    if not content:
        raise ValueError("内容不能为空")
    platform = str(payload.get("platform") or "X").strip() or "X"
    sig_type, sentiment, auto_reply = classify_signal_intent(
        content,
        str(payload.get("sentiment") or ""),
        str(payload.get("signal_type") or ""),
    )
    reply = str(payload.get("ai_suggested_reply") or auto_reply).strip()
    sid = _new_id("sig")
    now_iso = db.now()
    profile_id = str(payload.get("profile_id") or "").strip() or None

    with db.session() as conn:
        conn.execute(
            """
            INSERT INTO social_signals (
              id, platform, profile_id, signal_type, sentiment, author_handle,
              keyword_matched, content, source_url, ai_suggested_reply, status, captured_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unread', ?)
            """,
            (
                sid,
                platform,
                profile_id,
                sig_type,
                sentiment,
                str(payload.get("author_handle") or "@prospect").strip(),
                str(payload.get("keyword_matched") or "").strip(),
                content,
                str(payload.get("source_url") or "").strip(),
                reply,
                now_iso,
            ),
        )
        row = conn.execute("SELECT * FROM social_signals WHERE id=?", (sid,)).fetchone()
    return dict(row)


def update_signal_status(sig_id: str, status: str, reply_override: str | None = None) -> dict[str, Any]:
    if status not in ("unread", "replied", "followed_up", "archived"):
        raise ValueError("无效的处理状态")
    with db.session() as conn:
        cur = conn.execute("SELECT id FROM social_signals WHERE id=?", (sig_id,)).fetchone()
        if cur is None:
            raise KeyError("记录不存在")
        if reply_override is not None:
            conn.execute(
                "UPDATE social_signals SET status=?, ai_suggested_reply=? WHERE id=?",
                (status, reply_override.strip(), sig_id),
            )
        else:
            conn.execute("UPDATE social_signals SET status=? WHERE id=?", (status, sig_id))
        row = conn.execute("SELECT * FROM social_signals WHERE id=?", (sig_id,)).fetchone()
    return dict(row)


# ---------------------------------------------------------------------------
# 4. 7/14-Day Escalating Account Warmup Playbooks & Cold-Start Post Lock
# ---------------------------------------------------------------------------

WARMUP_PLAYBOOKS: dict[str, dict[str, Any]] = {
    "tiktok_7d": {
        "key": "tiktok_7d",
        "platform": "TikTok",
        "icon": "tiktok",
        "label": "TikTok 新号破冷启动",
        "summary": "搜索赛道关键词模拟完播停留，前 3 天禁发帖，自然打上垂类推荐标签",
        "total_days": 7,
        "cold_start_days": 3,
        "default_minutes": 12,
        "phases": [
            "Day 1–3 冷启动：搜索赛道词刷 For You 完播停留，暂不发帖",
            "Day 4–5 轻互动：随机点赞收藏同垂类视频，自动解锁发帖",
            "Day 6–7 首投期：正常发布原创视频，观察基础播放池",
        ],
    },
    "reddit_karma_14d": {
        "key": "reddit_karma_14d",
        "platform": "Reddit",
        "icon": "reddit",
        "label": "Reddit 社区攒 Karma",
        "summary": "浏览目标 Subreddit 长帖与随机 Upvote，前 4 天禁发主帖稳步提权",
        "total_days": 14,
        "cold_start_days": 4,
        "default_minutes": 15,
        "phases": [
            "Day 1–4 潜水期：浏览垂直版块长帖并随机 Upvote，禁发主帖",
            "Day 5–10 评论期：在热帖下自然回复积累 Comment Karma",
            "Day 11–14 成熟期：信誉分达标，可正常发布讨论主帖",
        ],
    },
    "x_authority_7d": {
        "key": "x_authority_7d",
        "platform": "X",
        "icon": "x",
        "label": "X 防冻结与权重预热",
        "summary": "浏览同赛道长推串、添加书签与轻量互动，降低新号风控折叠率",
        "total_days": 7,
        "cold_start_days": 3,
        "default_minutes": 10,
        "phases": [
            "Day 1–3 静默期：阅读同领域推文串并收藏书签，暂不发推",
            "Day 4–5 互动期：在头部推文下补充高质量回复积累权重",
            "Day 6–7 发布期：开启日常原创推文发布",
        ],
    },
    "instagram_7d": {
        "key": "instagram_7d",
        "platform": "Instagram",
        "icon": "instagram",
        "label": "Instagram 视觉号预热",
        "summary": "浏览 Explore 与 Reels 完播停留并收藏灵感帖，建立同调性推荐池",
        "total_days": 7,
        "cold_start_days": 3,
        "default_minutes": 10,
        "phases": [
            "Day 1–3 浏览期：刷 Explore 与同调性账号收藏帖子，暂不发帖",
            "Day 4–5 互动期：完整观看 Story 并随机点赞同垂类 Reels",
            "Day 6–7 首发期：解锁图文轮播与 Reels 正常发布",
        ],
    },
    "youtube_7d": {
        "key": "youtube_7d",
        "platform": "YouTube",
        "icon": "youtube",
        "label": "YouTube 频道与 Shorts 预热",
        "summary": "观看同领域长视频与 Shorts 信息流，沉淀真实观看历史与受众画像",
        "total_days": 7,
        "cold_start_days": 3,
        "default_minutes": 12,
        "phases": [
            "Day 1–3 观影期：搜索行业词自然观看长视频与 Shorts，暂不上传",
            "Day 4–5 订阅期：订阅同赛道频道并随机点赞优质内容",
            "Day 6–7 首投期：解锁 Shorts 与长视频日常排期上传",
        ],
    },
    "linkedin_ssi_14d": {
        "key": "linkedin_ssi_14d",
        "platform": "LinkedIn",
        "icon": "linkedin",
        "label": "LinkedIn B2B 账号预热",
        "summary": "每日自然阅读行业动态并轻量互动，稳步提升职场号信誉度",
        "total_days": 14,
        "cold_start_days": 4,
        "default_minutes": 10,
        "phases": [
            "Day 1–4 静置期：完善职业资料，每日阅读行业动态流",
            "Day 5–9 互动期：给同行动态点赞评论，少量发送连接请求",
            "Day 10–14 投产期：解锁行业图文发布与客户建联",
        ],
    },
}


_CUSTOM_TPL_PLATFORMS: dict[str, tuple[str, str]] = {
    "tiktok": ("TikTok", "tiktok"),
    "reddit": ("Reddit", "reddit"),
    "x": ("X", "x"),
    "instagram": ("Instagram", "instagram"),
    "youtube": ("YouTube", "youtube"),
    "facebook": ("Facebook", "facebook"),
    "linkedin": ("LinkedIn", "linkedin"),
    "pinterest": ("Pinterest", "pinterest"),
    "discord": ("Discord", "discord"),
    "telegram": ("Telegram", "telegram"),
    "custom": ("Web", "custom"),
}


def _ensure_custom_tpl_table(conn) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS social_warmup_templates (
          key              TEXT PRIMARY KEY,
          label            TEXT NOT NULL,
          platform         TEXT NOT NULL DEFAULT 'Web',
          icon             TEXT NOT NULL DEFAULT 'custom',
          summary          TEXT NOT NULL DEFAULT '',
          target_urls      TEXT NOT NULL DEFAULT '[]',
          default_keywords TEXT NOT NULL DEFAULT '',
          total_days       INTEGER NOT NULL DEFAULT 7,
          cold_start_days  INTEGER NOT NULL DEFAULT 3,
          default_minutes  INTEGER NOT NULL DEFAULT 10,
          scroll_steps     INTEGER NOT NULL DEFAULT 3,
          created_at       TEXT NOT NULL,
          updated_at       TEXT NOT NULL
        )
        """
    )


def _hydrate_custom_tpl_row(row: Any) -> dict[str, Any]:
    r = dict(row)
    try:
        urls = json.loads(r.get("target_urls") or "[]")
        if not isinstance(urls, list):
            urls = []
    except Exception:  # noqa: BLE001
        urls = []
    total = max(1, int(r.get("total_days") or 7))
    cold = max(0, min(int(r.get("cold_start_days") or 0), total))
    mins = max(3, min(int(r.get("default_minutes") or 10), 60))
    scrolls = max(1, min(int(r.get("scroll_steps") or 3), 15))
    plat = str(r.get("platform") or "Web")
    url_hint = f"访问 {len(urls)} 个指定站点" if urls else f"浏览 {plat} 推荐流"
    summary = str(r.get("summary") or "").strip() or (
        f"{url_hint}并拟人滚动停留，前 {cold} 天禁发帖保护" if cold > 0 else f"{url_hint}并拟人滚动停留，日常活跃保号"
    )
    phases = [
        f"Day 1–{cold} 冷启动：{url_hint}积累 Cookie，暂不发帖" if cold > 0 else f"日常预热：{url_hint}模拟自然停留",
        f"中期活跃：搜索兴趣词并执行 {scrolls} 轮惯性滚动浏览",
        f"Day {total} 稳态期：完成预热周期，账号可正常排期发布",
    ]
    return {
        "key": r["key"],
        "platform": plat,
        "icon": r.get("icon") or "custom",
        "label": r["label"],
        "summary": summary,
        "target_urls": urls,
        "default_keywords": r.get("default_keywords") or "",
        "total_days": total,
        "cold_start_days": cold,
        "default_minutes": mins,
        "scroll_steps": scrolls,
        "phases": phases,
        "custom": True,
    }


def _all_playbooks_map(conn) -> dict[str, dict[str, Any]]:
    _ensure_custom_tpl_table(conn)
    merged: dict[str, dict[str, Any]] = {
        k: {**v, "custom": False, "target_urls": [], "default_keywords": "", "scroll_steps": 2}
        for k, v in WARMUP_PLAYBOOKS.items()
    }
    rows = conn.execute("SELECT * FROM social_warmup_templates ORDER BY created_at ASC").fetchall()
    for row in rows:
        item = _hydrate_custom_tpl_row(row)
        merged[item["key"]] = item
    return merged


def _parse_and_validate_tpl_payload(payload: dict[str, Any]) -> dict[str, Any]:
    label = str(payload.get("label") or "").strip()[:48]
    if not label:
        raise ValueError("请填写自定义养号模版名称")
    raw_icon = str(payload.get("icon") or payload.get("platform_key") or "custom").strip().lower()
    plat_label, icon_key = _CUSTOM_TPL_PLATFORMS.get(raw_icon, ("Web", "custom"))
    if payload.get("platform") and str(payload["platform"]).strip() and raw_icon not in _CUSTOM_TPL_PLATFORMS:
        plat_label = str(payload["platform"]).strip()[:24]

    raw_urls = payload.get("target_urls")
    if isinstance(raw_urls, str):
        lines = [ln.strip() for ln in raw_urls.replace(",", "\n").splitlines() if ln.strip()]
    elif isinstance(raw_urls, list):
        lines = [str(ln).strip() for ln in raw_urls if str(ln).strip()]
    else:
        lines = []
    cleaned_urls = config.validate_startup_urls(lines[:8]) if lines else []

    total_days = max(1, min(int(payload.get("total_days") or 7), 60))
    cold_raw = payload.get("cold_start_days")
    cold_days = max(0, min(int(cold_raw if cold_raw is not None else 3), total_days))
    default_minutes = max(3, min(int(payload.get("default_minutes") or 10), 60))
    scroll_steps = max(1, min(int(payload.get("scroll_steps") or 3), 15))
    default_keywords = str(payload.get("default_keywords") or "").strip()[:120]
    summary = str(payload.get("summary") or "").strip()[:140]
    return {
        "label": label,
        "platform": plat_label,
        "icon": icon_key,
        "summary": summary,
        "target_urls": cleaned_urls,
        "default_keywords": default_keywords,
        "total_days": total_days,
        "cold_start_days": cold_days,
        "default_minutes": default_minutes,
        "scroll_steps": scroll_steps,
    }


def save_custom_warmup_template(payload: dict[str, Any], tpl_key: str | None = None) -> dict[str, Any]:
    parsed = _parse_and_validate_tpl_payload(payload)
    ts = db.now()
    with db.session() as conn:
        _ensure_custom_tpl_table(conn)
        if tpl_key:
            if tpl_key in WARMUP_PLAYBOOKS:
                raise ValueError("系统预置模版不可直接覆盖，请新建自定义模版")
            cur = conn.execute("SELECT key FROM social_warmup_templates WHERE key = ?", (tpl_key,)).fetchone()
            if cur is None:
                raise KeyError("自定义模版不存在")
            key = tpl_key
            conn.execute(
                """
                UPDATE social_warmup_templates
                   SET label=?, platform=?, icon=?, summary=?, target_urls=?, default_keywords=?,
                       total_days=?, cold_start_days=?, default_minutes=?, scroll_steps=?, updated_at=?
                 WHERE key=?
                """,
                (
                    parsed["label"], parsed["platform"], parsed["icon"], parsed["summary"],
                    json.dumps(parsed["target_urls"], ensure_ascii=False), parsed["default_keywords"],
                    parsed["total_days"], parsed["cold_start_days"], parsed["default_minutes"],
                    parsed["scroll_steps"], ts, key,
                ),
            )
        else:
            key = _new_id("wtpl")
            conn.execute(
                """
                INSERT INTO social_warmup_templates (
                  key, label, platform, icon, summary, target_urls, default_keywords,
                  total_days, cold_start_days, default_minutes, scroll_steps, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    key, parsed["label"], parsed["platform"], parsed["icon"], parsed["summary"],
                    json.dumps(parsed["target_urls"], ensure_ascii=False), parsed["default_keywords"],
                    parsed["total_days"], parsed["cold_start_days"], parsed["default_minutes"],
                    parsed["scroll_steps"], ts, ts,
                ),
            )
        row = conn.execute("SELECT * FROM social_warmup_templates WHERE key = ?", (key,)).fetchone()
    return _hydrate_custom_tpl_row(row)


def delete_custom_warmup_template(tpl_key: str) -> bool:
    if tpl_key in WARMUP_PLAYBOOKS:
        raise ValueError("系统预置模版不可删除")
    with db.session() as conn:
        _ensure_custom_tpl_table(conn)
        deleted = conn.execute("DELETE FROM social_warmup_templates WHERE key = ?", (tpl_key,)).rowcount
    return bool(deleted)


def _fallback_tpl_for_plan(d: dict[str, Any]) -> dict[str, Any]:
    total = max(1, int(d.get("total_days") or 7))
    plat = str(d.get("platform") or "Web")
    return {
        "key": d.get("template_key") or "custom",
        "platform": plat,
        "icon": plat.lower() if plat.lower() in _CUSTOM_TPL_PLATFORMS else "custom",
        "label": f"{plat} 自定义养号",
        "total_days": total,
        "cold_start_days": 0,
        "default_minutes": int(d.get("daily_minutes") or 10),
        "scroll_steps": 3,
        "target_urls": [],
        "phases": [
            f"日常浏览：{plat} 页面自然停留与滚动",
            f"互动积累：{plat} 推荐流阅读",
            "稳态期：完成养号周期",
        ],
    }


def _stage_and_note_for_day(tpl: dict[str, Any], day: int) -> tuple[str, int, str]:
    total = int(tpl["total_days"])
    cold = int(tpl["cold_start_days"])
    phases = tpl["phases"]
    if cold > 0 and day <= cold:
        return ("cold_start", 1, phases[0])
    if day < total - 1:
        return ("engagement_build", 0, phases[1])
    if day < total:
        return ("post_ready", 0, phases[2])
    return ("graduated", 0, "已完成养号周期，账号权重稳定可正常发布")


def _hydrate_warmup_row(row: Any, playbooks_map: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    d = dict(row)
    d["post_lock"] = bool(d.get("post_lock", 0))
    lookup = playbooks_map if playbooks_map is not None else WARMUP_PLAYBOOKS
    tpl = lookup.get(d.get("template_key") or "tiktok_7d") or _fallback_tpl_for_plan(d)
    d["template_label"] = tpl["label"]
    d["template_icon"] = tpl.get("icon", "custom")
    d["phases"] = tpl["phases"]
    d["progress_note"] = _stage_and_note_for_day(tpl, int(d.get("current_day") or 1))[2]
    d["hibernated"] = bool(d.get("hibernated_at"))
    return d


def list_warmup_plans() -> dict[str, Any]:
    with db.session() as conn:
        pb_map = _all_playbooks_map(conn)
        rows = conn.execute(
            """
            SELECT w.*, p.name AS profile_name, p.account_username, p.status AS profile_status,
                   p.hibernated_at, px.country AS proxy_country
              FROM social_warmup_plans w
              JOIN profiles p ON p.id = w.profile_id
              LEFT JOIN proxies px ON px.id = p.proxy_id
             ORDER BY w.created_at DESC
            """
        ).fetchall()
    plans = [_hydrate_warmup_row(r, pb_map) for r in rows]
    cold_locked = sum(1 for x in plans if x["post_lock"] and x["status"] == "active")
    graduated = sum(1 for x in plans if x["stage"] in ("post_ready", "graduated"))
    avg_trust = round(sum(int(x["trust_score"] or 0) for x in plans) / len(plans)) if plans else 0
    return {
        "summary": {
            "total_plans": len(plans),
            "cold_locked_count": cold_locked,
            "graduated_count": graduated,
            "avg_trust_score": avg_trust,
        },
        "playbooks": list(pb_map.values()),
        "plans": plans,
    }


def enroll_warmup_plan(payload: dict[str, Any]) -> dict[str, Any]:
    raw_pids = payload.get("profile_ids")
    if isinstance(raw_pids, list) and raw_pids:
        pids = [str(x).strip() for x in raw_pids if str(x).strip()]
    elif payload.get("profile_id"):
        pids = [str(payload["profile_id"]).strip()]
    else:
        pids = []
    if not pids:
        raise ValueError("请选择要加入阶梯养号剧本的窗口")

    template_key = str(payload.get("template_key") or "tiktok_7d").strip()
    with db.session() as conn:
        pb_map = _all_playbooks_map(conn)
    tpl = pb_map.get(template_key) or WARMUP_PLAYBOOKS["tiktok_7d"]
    niche = str(payload.get("niche_keywords") if payload.get("niche_keywords") is not None else tpl.get("default_keywords") or "").strip()
    daily_min = max(3, min(int(payload.get("daily_minutes") or tpl["default_minutes"]), 60))
    start_day = max(1, min(int(payload.get("current_day") or 1), int(tpl["total_days"])))
    stage, post_lock, note = _stage_and_note_for_day(tpl, start_day)
    init_trust = min(95, 20 + start_day * (70 // max(1, int(tpl["total_days"]))))

    enrolled: list[dict[str, Any]] = []
    now_iso = db.now()
    with db.session() as conn:
        for pid in pids:
            prof = conn.execute("SELECT * FROM profiles WHERE id=?", (pid,)).fetchone()
            if prof is None:
                continue
            plat = (tpl["platform"] if tpl["platform"] != "Web" else "") or _primary_platform(prof["social_platform"], _profile_custom_platforms(prof))
            existing = conn.execute("SELECT id FROM social_warmup_plans WHERE profile_id=?", (pid,)).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE social_warmup_plans
                       SET platform=?, template_key=?, total_days=?, current_day=?, stage=?,
                           post_lock=?, niche_keywords=?, daily_minutes=?, trust_score=?,
                           progress_note=?, status='active', updated_at=?
                     WHERE profile_id=?
                    """,
                    (
                        plat, tpl["key"], tpl["total_days"], start_day, stage,
                        post_lock, niche, daily_min, init_trust, note, now_iso, pid,
                    ),
                )
            else:
                wid = _new_id("wmp")
                conn.execute(
                    """
                    INSERT INTO social_warmup_plans (
                      id, profile_id, platform, template_key, total_days, current_day,
                      stage, post_lock, niche_keywords, daily_minutes, trust_score,
                      progress_note, runs_completed, status, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'active', ?, ?)
                    """,
                    (
                        wid, pid, plat, tpl["key"], tpl["total_days"], start_day,
                        stage, post_lock, niche, daily_min, init_trust, note, now_iso, now_iso,
                    ),
                )
            row = conn.execute(
                """
                SELECT w.*, p.name AS profile_name, p.account_username, p.status AS profile_status,
                       p.hibernated_at, px.country AS proxy_country
                  FROM social_warmup_plans w
                  JOIN profiles p ON p.id = w.profile_id
                  LEFT JOIN proxies px ON px.id = p.proxy_id
                 WHERE w.profile_id = ?
                """,
                (pid,),
            ).fetchone()
            enrolled.append(_hydrate_warmup_row(row, pb_map))
    db.log("social.warmup_enroll", None, {"template_key": tpl["key"], "count": len(enrolled)})
    return {"enrolled_count": len(enrolled), "plans": enrolled}


def update_warmup_plan(plan_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    with db.session() as conn:
        pb_map = _all_playbooks_map(conn)
        cur = conn.execute("SELECT * FROM social_warmup_plans WHERE id=?", (plan_id,)).fetchone()
        if cur is None:
            raise KeyError("养号计划不存在")
        post_lock = (1 if payload["post_lock"] else 0) if "post_lock" in payload else int(cur["post_lock"])
        status = str(payload.get("status") or cur["status"]).strip()
        if status not in ("active", "paused", "completed"):
            status = cur["status"]
        conn.execute(
            "UPDATE social_warmup_plans SET post_lock=?, status=?, updated_at=? WHERE id=?",
            (post_lock, status, db.now(), plan_id),
        )
        row = conn.execute(
            """
            SELECT w.*, p.name AS profile_name, p.account_username, p.status AS profile_status,
                   p.hibernated_at, px.country AS proxy_country
              FROM social_warmup_plans w
              JOIN profiles p ON p.id = w.profile_id
              LEFT JOIN proxies px ON px.id = p.proxy_id
             WHERE w.id = ?
            """,
            (plan_id,),
        ).fetchone()
    return _hydrate_warmup_row(row, pb_map)


def advance_warmup_day(plan_id: str, *, auto_launch_slice: bool = False) -> dict[str, Any]:
    """Execute one daily warmup wave (optional live browser time-slice + RAM swap) and advance maturity day."""
    from . import launcher

    with db.session() as conn:
        pb_map = _all_playbooks_map(conn)
        cur = conn.execute("SELECT * FROM social_warmup_plans WHERE id=?", (plan_id,)).fetchone()
        if cur is None:
            raise KeyError("养号计划不存在")
        prof = conn.execute("SELECT * FROM profiles WHERE id=?", (cur["profile_id"],)).fetchone()
        sess = conn.execute(
            "SELECT id FROM sessions WHERE profile_id=? AND state IN ('starting','running') LIMIT 1",
            (cur["profile_id"],),
        ).fetchone()

    tpl = pb_map.get(cur["template_key"]) or _fallback_tpl_for_plan(dict(cur))
    pid = cur["profile_id"]
    was_running = sess is not None
    launched_temp = False

    if (was_running or auto_launch_slice) and prof is not None:
        try:
            if not was_running and auto_launch_slice:
                memory_governor.acquire_lease(pid, f"warmup:{plan_id}")
                memory_governor.ensure_capacity_for_launch(pid, force_evict_idle=True)
                launcher.launch(pid, actor="warmup_playbook", background=True)
                launched_temp = True
                time.sleep(0.8)
            profile_dir = config.stored_profile_directory(pid, prof["user_data_dir"])
            custom_urls = [u for u in (tpl.get("target_urls") or []) if u]
            scroll_rounds = max(1, min(int(tpl.get("scroll_steps") or 2), 10))
            if custom_urls:
                urls_to_visit = custom_urls[:4]
            else:
                first_kw = (str(cur["niche_keywords"] or "").split(",")[0]).strip()
                feed_url = PLATFORM_HOME_URLS.get(cur["platform"], "https://www.wikipedia.org/")
                if first_kw:
                    from urllib.parse import quote_plus
                    q = quote_plus(first_kw)
                    kw_urls = {
                        "TikTok": f"https://www.tiktok.com/search?q={q}",
                        "Reddit": f"https://www.reddit.com/search/?q={q}",
                        "X": f"https://x.com/search?q={q}&src=typed_query",
                        "YouTube": f"https://www.youtube.com/results?search_query={q}",
                    }
                    feed_url = kw_urls.get(cur["platform"], feed_url)
                urls_to_visit = [feed_url]

            for u in urls_to_visit:
                cdp.navigate(profile_dir, u, wait_until="domcontentloaded", timeout=15.0)
                for _ in range(scroll_rounds):
                    cdp.scroll(profile_dir, delta_y=520.0, humanize_input=True)
                    time.sleep(0.25)
        except Exception:  # noqa: BLE001
            pass
        finally:
            if launched_temp:
                memory_governor.release_lease(pid)
                if not int(prof["pinned_resident"] or 0):
                    try:
                        memory_governor.hibernate_profile(pid, reason="warmup_slice_done", force=False)
                    except Exception:  # noqa: BLE001
                        pass

    total = int(cur["total_days"] or tpl["total_days"])
    next_day = min(total, int(cur["current_day"] or 1) + 1)
    runs = int(cur["runs_completed"] or 0) + 1
    stage, auto_lock, note = _stage_and_note_for_day(tpl, next_day)
    step_gain = max(6, round(75 / max(1, total)))
    new_trust = min(100, int(cur["trust_score"] or 25) + step_gain)
    new_status = "completed" if stage == "graduated" and runs >= total else "active"
    now_iso = db.now()

    with db.session() as conn:
        conn.execute(
            """
            UPDATE social_warmup_plans
               SET current_day=?, stage=?, post_lock=?, trust_score=?, progress_note=?,
                   runs_completed=?, last_run_at=?, status=?, updated_at=?
             WHERE id=?
            """,
            (next_day, stage, auto_lock, new_trust, note, runs, now_iso, new_status, now_iso, plan_id),
        )
        conn.execute("UPDATE profiles SET cookie_robot_warmed_at=?, updated_at=? WHERE id=?", (now_iso, now_iso, pid))
        row = conn.execute(
            """
            SELECT w.*, p.name AS profile_name, p.account_username, p.status AS profile_status,
                   p.hibernated_at, px.country AS proxy_country
              FROM social_warmup_plans w
              JOIN profiles p ON p.id = w.profile_id
              LEFT JOIN proxies px ON px.id = p.proxy_id
             WHERE w.id = ?
            """,
            (plan_id,),
        ).fetchone()
    return _hydrate_warmup_row(row, pb_map)


def generate_warmup_calendar_tasks(plan_id: str, days_ahead: int = 5) -> dict[str, Any]:
    """Populate the next N days of daily time-sliced `warmup` tasks into `#/social-calendar`."""
    with db.session() as conn:
        pb_map = _all_playbooks_map(conn)
        cur = conn.execute("SELECT * FROM social_warmup_plans WHERE id=?", (plan_id,)).fetchone()
    if cur is None:
        raise KeyError("养号计划不存在")

    tpl = pb_map.get(cur["template_key"]) or _fallback_tpl_for_plan(dict(cur))
    total = int(cur["total_days"] or tpl["total_days"])
    start_day = int(cur["current_day"] or 1)
    span = max(1, min(int(days_ahead), total - start_day + 1, 14))
    base_dt = datetime.now().astimezone().replace(hour=10, minute=30, second=0, microsecond=0)

    created: list[dict[str, Any]] = []
    for offset in range(span):
        day_num = min(total, start_day + offset)
        _stg, _lck, phase_desc = _stage_and_note_for_day(tpl, day_num)
        sched_dt = base_dt + timedelta(days=offset)
        task = create_calendar_task(
            {
                "domain": "social",
                "profile_id": cur["profile_id"],
                "platform": cur["platform"],
                "task_type": "warmup",
                "title": f"[Day {day_num}/{total} 阶梯养号] {cur['platform']} 垂直刷流互动",
                "content_body": f"{phase_desc}" + (f" · 兴趣词：{cur['niche_keywords']}" if cur["niche_keywords"] else ""),
                "scheduled_at": sched_dt.strftime("%Y-%m-%dT%H:%M"),
                "jitter_minutes": 18,
                "slice_duration_min": int(cur["daily_minutes"] or 10),
                "swap_out_after": True,
            }
        )
        created.append(task)
    return {"created_count": len(created), "tasks": created}


def delete_warmup_plan(plan_id: str) -> bool:
    with db.session() as conn:
        deleted = conn.execute("DELETE FROM social_warmup_plans WHERE id=?", (plan_id,)).rowcount
    return bool(deleted)
