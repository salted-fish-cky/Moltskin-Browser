# QFD 控制面（custom/qfd）

QFD 通过本接口启动、查询和关闭 Moltskin profile。接口只返回 QFD 需要的
稳定字段，不暴露 `user_data_dir`、SQLite 表结构或 Cookie。

所有路径位于 `/api/v1/custom/qfd/*`，继承主应用的 Bearer、Host 和 Origin
校验。错误统一为：

```json
{"error": {"code": "STABLE_CODE", "message": "用户可读说明"}}
```

## 1. 端点

### GET /api/v1/custom/qfd/health

```json
{
  "data": {
    "provider": "moltskin",
    "api_version": 1,
    "custom": true,
    "moltskin_version": "0.13.0-beta",
    "schema_version": 1,
    "expected_schema_version": 1,
    "ready": true,
    "engine": {"available": true, "version": "159.0.0", "message": null},
    "profiles_total": 3
  }
}
```

`ready=false` 表示 custom 迁移未完成或 engine 不可用；QFD 应阻止启动任务
并展示 `engine.message`。

### GET /api/v1/custom/qfd/groups

```json
{"data": [{"id": "grp_x", "name": "默认分组", "profile_count": 3}]}
```

### GET /api/v1/custom/qfd/groups/{group_id}/profiles

```json
{
  "data": [
    {
      "provider": "moltskin",
      "external_id": "pf_x",
      "profile_id": "pf_x",
      "group_id": "grp_x",
      "group_name": "默认分组",
      "name": "账号 A",
      "status": "ready",
      "headless": false,
      "browser_version": "159.0.0",
      "session_id": null,
      "session_state": "stopped",
      "debugger_address": null
    }
  ]
}
```

`external_id` 是 QFD 的稳定外部键；QFD 自行分配内部 `seq`，本接口不生成、
不返回 seq。列表不读取 profile 目录，`debugger_address` 恒为 `null`。

### POST /api/v1/custom/qfd/profiles/{profile_id}/open

请求体可选：

```json
{"background": false}
```

成功响应：

```json
{
  "data": {
    "provider": "moltskin",
    "external_id": "pf_x",
    "profile_id": "pf_x",
    "session_id": "ss_ab12cd34ef56",
    "debugger_address": "127.0.0.1:9222",
    "browser_version": "159.0.0",
    "state": "running"
  }
}
```

open 会等待 `DevToolsActivePort` 可读后再返回。等待失败时先关闭本次
session 再返回 `CDP_UNAVAILABLE`，不会留下 QFD 无法 attach 的环境。

### GET /api/v1/custom/qfd/profiles/{profile_id}/status

```json
{
  "data": {
    "provider": "moltskin",
    "external_id": "pf_x",
    "profile_id": "pf_x",
    "profile_status": "running",
    "state": "running",
    "session_state": "running",
    "session_id": "ss_ab12cd34ef56",
    "browser_version": "159.0.0",
    "debugger_address": "127.0.0.1:9222"
  }
}
```

未运行时 `session_id`、`debugger_address` 为 `null`，`state` 为 `stopped`。
调试端口探测是尽力而为：运行中但端口暂不可读时返回 `null`，不改变
会话状态。

### POST /api/v1/custom/qfd/profiles/{profile_id}/close

请求体可选：

```json
{"session_id": "ss_ab12cd34ef56"}
```

- 传 `session_id` 时只关闭该会话；会话属于其他 profile 返回
  `SESSION_MISMATCH`。
- 不传时关闭该 profile 当前活跃会话。
- 未运行或会话已消失时返回 `state=stopped`，保证幂等。
- 不提供全局 close-all；QFD 只能回收本轮登记的会话。

## 2. 错误码

| code | HTTP | 含义 |
|---|---|---|
| `PROFILE_NOT_FOUND` | 404 | profile 不存在 |
| `GROUP_NOT_FOUND` | 404 | 分组不存在 |
| `PROFILE_LOCKED` | 409 | profile 已在启动或运行 |
| `PROFILE_STARTING` | 409 | 启动中，暂不能关闭 |
| `PROCESS_CHANGED` | 409 | 进程与 profile 记录不匹配 |
| `SESSION_MISMATCH` | 409 | 会话不属于该 profile |
| `CDP_UNAVAILABLE` | 409 | DevToolsActivePort 未就绪 |
| `CHROMIUM_UNAVAILABLE` | 503 | 缺少可执行的 Moltskin Chromium |
| `INVALID_PROFILE_DIRECTORY` | 422 | profile 目录与记录不一致 |
| `PROXY_FAILED` | 422 | 绑定代理不可用 |

上游 `launcher` 的其余 `LaunchError.code` 原样透传。QFD 认证失败由主应用
返回 401，不经过本模块。

## 3. 测试

```bash
python -m pytest -q tests/test_custom_qfd.py
```

离线测试覆盖：Bearer 鉴权、health/schema、分组与 profile 字段、open 成功、
启动错误透传、调试端口失败回收、status、幂等 close、跨 profile 会话拒绝。
真实 Chromium 启动与 CDP attach 仍需原生运行包，见
`docs/custom/README.md` 的 fork 约定。
