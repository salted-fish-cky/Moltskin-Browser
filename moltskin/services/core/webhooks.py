"""Unified multi-platform Webhook formatter & sender.

Supports out-of-the-box payload adaptation and response `errcode` validation for:
  - 飞书 / Lark (`open.feishu.cn`, `open.larksuite.com`, optional `#secret=...` signing)
  - 钉钉 (`oapi.dingtalk.com`, keyword `Moltskin` included + optional `#secret=SEC...` signing)
  - 企业微信 (`qyapi.weixin.qq.com`)
  - 个人微信转发通道：Server酱 (`sctapi.ftqq.com`) / PushPlus (`pushplus.plus`)
  - Bark (`api.day.app`), Slack (`hooks.slack.com`), Discord (`discord.com/api/webhooks`)
  - Generic JSON Webhooks (n8n / Make / custom HTTP receivers)
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from typing import Any
import urllib.error
from urllib.parse import parse_qs, quote_plus, urlencode, urlsplit, urlunsplit
import urllib.request

from . import db

_IM_BOT_DOMAINS = (
    "feishu.cn",
    "larksuite.com",
    "dingtalk.com",
    "qyapi.weixin.qq.com",
    "sctapi.ftqq.com",
    "pushplus.plus",
    "api.day.app",
    "hooks.slack.com",
    "discord.com/api/webhooks",
    "discordapp.com/api/webhooks",
)


def is_im_bot_url(webhook_url: str) -> bool:
    low = (webhook_url or "").lower()
    return any(d in low for d in _IM_BOT_DOMAINS)


def _extract_clean_url_and_secret(raw_url: str) -> tuple[str, str]:
    """Extract optional `#secret=...` (or `#SEC...`) signing secret without leaking it in HTTP URL."""
    s = (raw_url or "").strip()
    if not s:
        return "", ""
    parts = urlsplit(s)
    secret = ""
    frag = (parts.fragment or "").strip()
    if frag:
        if frag.startswith("secret="):
            secret = frag[len("secret=") :].strip()
        elif "=" in frag:
            q = parse_qs(frag)
            secret = (q.get("secret") or [""])[0].strip()
        else:
            secret = frag
    qdict = parse_qs(parts.query, keep_blank_values=True)
    if "secret" in qdict and not secret:
        secret = (qdict.pop("secret") or [""])[0].strip()
        new_query = urlencode(qdict, doseq=True)
        clean_url = urlunsplit((parts.scheme, parts.netloc, parts.path, new_query, ""))
    else:
        clean_url = urlunsplit((parts.scheme, parts.netloc, parts.path, parts.query, ""))
    return clean_url, secret


def build_webhook_request(
    webhook_url: str,
    title: str,
    message: str,
    *,
    tag: str = "Moltskin 通知",
    event: str = "moltskin.notification",
    level: str = "info",
    extra: dict[str, Any] | None = None,
) -> tuple[str, dict[str, Any]]:
    """Return `(final_post_url, json_payload)` tailored to the target webhook platform."""
    clean_url, secret = _extract_clean_url_and_secret(webhook_url)
    low = clean_url.lower()
    header = f"【{tag}】{title}".strip()
    full_text = f"{header}\n{message}".strip()

    # 1. Feishu / Lark
    if "feishu.cn" in low or "larksuite.com" in low:
        payload: dict[str, Any] = {"msg_type": "text", "content": {"text": full_text}}
        if secret:
            ts_sec = str(int(time.time()))
            str_to_sign = f"{ts_sec}\n{secret}".encode("utf-8")
            sign = base64.b64encode(hmac.new(str_to_sign, digestmod=hashlib.sha256).digest()).decode("ascii")
            payload["timestamp"] = ts_sec
            payload["sign"] = sign
        return clean_url, payload

    # 2. DingTalk (supports both keyword `Moltskin` and `SEC...` HMAC-SHA256 signature)
    if "dingtalk.com" in low:
        target_url = clean_url
        if secret:
            ts_ms = str(int(time.time() * 1000))
            str_to_sign = f"{ts_ms}\n{secret}".encode("utf-8")
            digest = hmac.new(secret.encode("utf-8"), str_to_sign, digestmod=hashlib.sha256).digest()
            sign = quote_plus(base64.b64encode(digest))
            sep = "&" if "?" in target_url else "?"
            target_url = f"{target_url}{sep}timestamp={ts_ms}&sign={sign}"
        return target_url, {"msgtype": "text", "text": {"content": full_text}}

    # 3. WeCom (企业微信群机器人，开启微信插件可同步推送到个人微信)
    if "qyapi.weixin.qq.com" in low:
        return clean_url, {"msgtype": "text", "text": {"content": full_text}}

    # 4. Personal WeChat gateways: Server酱 & PushPlus
    if "sctapi.ftqq.com" in low:
        return clean_url, {"title": header[:32], "desp": message or title}

    if "pushplus.plus" in low:
        parsed = urlsplit(clean_url)
        tok = (parse_qs(parsed.query).get("token") or [""])[0].strip()
        if not tok:
            segs = [seg for seg in parsed.path.split("/") if seg and seg.lower() != "send"]
            tok = segs[-1] if segs else ""
        pp_body: dict[str, Any] = {"title": header[:60], "content": message or title, "template": "txt"}
        if tok:
            pp_body["token"] = tok
        return "https://www.pushplus.plus/send" if tok and "/send/" in parsed.path else clean_url, pp_body

    # 5. Bark (iOS) / Discord / Slack
    if "api.day.app" in low:
        return clean_url, {"title": header, "body": message}
    if "discord.com/api/webhooks" in low or "discordapp.com/api/webhooks" in low:
        return clean_url, {"content": f"**{header}**\n{message}"}
    if "hooks.slack.com" in low:
        return clean_url, {"text": f"*{header}*\n{message}"}

    # 6. Generic JSON webhook
    return clean_url, {
        "event": event,
        "level": level,
        "title": title,
        "message": message,
        "timestamp": db.now(),
        "task": extra or {},
    }


def post_webhook_json(target_url: str, payload: dict[str, Any], *, timeout: float = 5.0) -> tuple[bool, str]:
    """POST JSON payload and inspect IM platform `errcode` / `code` fields so soft rejections aren't masked."""
    url = (target_url or "").strip()
    if not url.startswith(("http://", "https://")):
        return False, "Webhook URL 须以 http:// 或 https:// 开头"
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json; charset=utf-8", "User-Agent": "Moltskin-Notifier/1.0"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            code = int(getattr(resp, "status", 200) or 200)
            raw_resp = resp.read(4096).decode("utf-8", errors="replace").strip()
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        return False, str(exc)[:160]

    if not (200 <= code < 300):
        return False, f"HTTP {code}"

    if raw_resp.startswith("{"):
        try:
            parsed = json.loads(raw_resp)
            if isinstance(parsed, dict):
                # DingTalk & WeCom return {"errcode": 0, "errmsg": "ok"} or {"errcode": 310000, ...}
                if "errcode" in parsed and int(parsed["errcode"] or 0) != 0:
                    errmsg = str(parsed.get("errmsg") or "请求被平台拒绝")[:100]
                    return False, f"errcode {parsed['errcode']}: {errmsg}"
                # Feishu returns {"code": 0, "msg": "success"} (or StatusCode: 0); PushPlus returns {"code": 200}
                if "code" in parsed and isinstance(parsed["code"], int) and parsed["code"] not in (0, 200):
                    msg = str(parsed.get("msg") or parsed.get("message") or "请求被平台拒绝")[:100]
                    return False, f"code {parsed['code']}: {msg}"
        except (ValueError, TypeError):
            pass

    return True, f"HTTP {code}"


def send_webhook(
    webhook_url: str,
    title: str,
    message: str,
    *,
    tag: str = "Moltskin 通知",
    event: str = "moltskin.notification",
    level: str = "info",
    extra: dict[str, Any] | None = None,
    timeout: float = 5.0,
) -> tuple[bool, str]:
    target_url, payload = build_webhook_request(
        webhook_url, title, message, tag=tag, event=event, level=level, extra=extra
    )
    return post_webhook_json(target_url, payload, timeout=timeout)
