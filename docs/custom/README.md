# Fork 定制与上游同步约定

本仓库是上游 [`yushui2022/Moltskin-Browser`](https://github.com/yushui2022/Moltskin-Browser)
的 fork。上游近 30 天约 350 次提交，同步是常态操作。本文规定定制代码的边界，
目标只有两个：

1. `git merge upstream/main` 的文本冲突面尽可能小；
2. 合并后不出现「Git 没冲突、行为已经错了」的语义事故。

## 1. 硬规则

| # | 规则 |
|---|---|
| 1 | 定制业务代码只写在 `moltskin/custom/`，不新增 `moltskin/services/core/` 下的文件 |
| 2 | 定制数据表只在 `moltskin/custom/db/migrations.py` 里按版本追加，已发布条目永不改写 |
| 3 | 定制前端资源只放 `web/custom/`，经 `/custom/assets/<path>` 提供 |
| 4 | 上游补丁 `0001..0010` 只读；fork 补丁从 `0100` 起编号，且不改上游补丁已占用的文件 |
| 5 | 不修改 `chromium/upstream.json`、`release/`、`.github/workflows/` 的既有逻辑 |
| 6 | 上游文件只允许两处 hook：`services/core/main.py` 末尾、`services/core/db.py::init_db` |

## 2. 目录职责

| 路径 | 职责 | 合并风险 |
|---|---|---|
| `moltskin/custom/__init__.py` | 唯一注册入口 `register(app)`，无副作用导入 | 无 |
| `moltskin/custom/routers/` | 定制 API，聚合到 `ALL_ROUTERS` | 无 |
| `moltskin/custom/db/migrations.py` | 独立迁移 + `custom_schema_migrations` 版本表 | 无 |
| `moltskin/custom/*` | 定制领域逻辑、客户端、任务 | 无 |
| `web/custom/` | 定制静态资源 | 无 |
| `chromium/patches/0100-*.patch` | fork 内核补丁 | 低 |
| `services/core/main.py`（末尾 5 行） | 挂载定制路由 | 低 |
| `services/core/db.py`（`init_db` 内 4 行） | 跑定制迁移 | 低 |

## 3. 两处 hook

`moltskin/services/core/main.py` 末尾：

```python
from moltskin.custom import register as _register_custom_extensions

_register_custom_extensions(app)
```

`moltskin/services/core/db.py::init_db`，紧跟上游 `_migrate(conn)`：

```python
from moltskin.custom.db import migrate as _migrate_custom

_migrate_custom(conn)
```

定制迁移与上游 schema 共用同一个 `session()` 事务：任一迁移失败会整体回滚，
不会留下半套表。**不要**在 `migrate()` 里自己 `commit()`。

## 4. 新增功能怎么放

### 4.1 业务 API

1. 新建 `moltskin/custom/routers/<domain>.py`，导出 `router`；
2. 加进 `moltskin/custom/routers/__init__.py` 的 `ALL_ROUTERS`；
3. 路径用 `/api/v1/custom/<domain>/...`，自动继承主应用的 Bearer token 与 Host/Origin 校验。

不要往 `moltskin/services/routers/` 里加文件——那是上游目录，上游改动会直接冲突。

### 4.2 数据表

在 `moltskin/custom/db/migrations.py` 的 `_MIGRATIONS` 末尾追加
`(版本号, 名称, SQL 语句元组)`，并把 `CUSTOM_SCHEMA_VERSION` 加一。

- 只建 / 改自己的表；不改 `profiles`、`proxies`、`sessions` 等核心表。
- 需要挂在环境上的扩展字段，用 `profile_custom_fields(profile_id, field_key, field_value)`，
  不要往 `profiles` 加列——那会牵动上游的 schema、三处 `INSERT`、duplicate、导入导出和
  `PROFILE_FORMAT_VERSION` 共 7 个位置。
- 迁移必须幂等（`CREATE TABLE IF NOT EXISTS`），因为启动时每次都会跑。

### 4.3 前端

资源放 `web/custom/`，例如 `web/custom/bootstrap.js` → `GET /custom/assets/bootstrap.js`。
需要在面板里加载时，`web/index.html` 只加一行：

```html
<script src="/custom/assets/bootstrap.js" defer></script>
```

不要使用 `/js/`、`/styles/`：那两个前缀由上游 `main.py` 的 `JS_FILES` / `STYLE_FILES`
白名单控制，每加一个文件都要改上游代码。

### 4.4 内核能力（C++）

新增补丁文件 `chromium/patches/0100-<slug>.patch`（下一个用 `0101`）。

构建与 rebase 脚本都按 `patches/*.patch` 排序后 glob，**不需要改**
`build_linux.py`、`build_windows.py` 或 `rebase_upstream.py`。

约束来自上游测试 `tests/test_site_cli.py::test_chromium_patch_orthogonality_and_geolocation_ownership`：

- 同一个上游文件只能被一个补丁修改。fork 补丁优先只新增文件；
- 如果必须改 `0001..0010` 已占用的文件，先在补丁注释里写明原因，再显式调整该测试的
  文件归属断言——不要静默放宽；
- 补丁必须是 `git apply` 可解析的 LF 文本，用 `git apply --stat` 自检。

可观测性：需要产品层检测的内核能力，加到 `--moltskin-capabilities` 输出，
在 `moltskin/custom/` 里读取判断，不要把它写进上游 `chromium/native.py` 的必需能力集合。

## 5. 为什么 fork 补丁是 0100 而不是 0011

- `0001..0010`：上游基线，随上游 rebase 重新生成；
- `0040`：`chromium/windows_support.py` 在构建时生成的 Windows 补丁，已被 glob 排除；
- `0100+`：fork 专属命名空间。

上游随时可能在 `0010` 之后追加 `0011`、`0012`，fork 用 `0011` 会正面撞号。
`rebase_upstream.export_rebased_patches` 会把提交按排序逐一对齐到补丁文件名，
`0100` 排序在最后，正好对应 rebase 分支上的最后一个提交，不会错位。

上游文档里的「10 个补丁」指上游基线，不包含 fork 的 `0100`。

## 6. 上游同步流程

```bash
git fetch upstream
git switch -c sync/$(date +%Y%m%d) upstream/main
git merge main                      # 先演练，冲突在这里解
# 跑门禁，见第 7 节
git switch main
git merge upstream/main
git push origin main
```

看清「我到底改了什么」：

```bash
git branch -f upstream-main upstream/main   # 只读镜像，不提交
git diff --stat upstream-main main
```

节奏建议每 1–2 周一次。攒到几百个提交再合，等于重做。

## 7. 合并后必跑

```bash
uv tool run ruff check --select E9,F chromium moltskin tests
uv run python -m compileall -q chromium moltskin tests
MOLTSKIN_CHROMIUM_BINARY=/nonexistent uv run pytest -q
```

涉及补丁或指纹行为时，再跑原生验收（见 `AGENTS.md` 8.3）。原生验收要求能力探针
`>= 31`、`failed == 0`、`skipped == 0`、`passed >= 100`；新增能力不会破坏门槛。

## 8. Git 不报错但会坏的语义冲突

| 区域 | 合并后要人工核对 |
|---|---|
| `profiles` 写入路径 | `main.py` 三处 `INSERT INTO profiles`、duplicate、import/export 是否仍字段守恒 |
| `PROFILE_FORMAT_VERSION` | 上游升版后，fork 的导入导出是否还兼容旧包 |
| 能力常量 | `chromium/native.py` 常量、`--moltskin-capabilities` 输出、启动参数三者一致 |
| 启动参数 | `chromium.py` 构造的命令行与补丁读取的 switch 名一致 |
| 前端注入 | `web/index.html` 的定制 `<script>` 行仍在 |
| 发布脚本 | `release/` 与 `.github/workflows/` 是否被上游重写 |

## 9. 自检

```bash
uv run pytest -q tests/test_custom_skeleton.py
```

覆盖：迁移幂等、`/api/v1/custom/health`、`web/custom/` 静态资源与目录穿越拦截、
fork 补丁命名空间。
