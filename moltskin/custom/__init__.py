"""Fork 定制扩展区（上游同步的安全边界）。

所有 fork 定制代码只允许落在这个包里。上游文件只保留两处最小 hook：

- ``moltskin/services/core/main.py`` 末尾调用 :func:`register`
- ``moltskin/services/core/db.py`` 的 ``init_db`` 调用 ``custom.db.migrate``

这样 ``git merge upstream/main`` 的冲突面被压缩到两行以内，真实逻辑全部
在本包内演进。目录约定与同步流程见 ``docs/custom/README.md``。
"""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:  # pragma: no cover - 仅类型检查使用
    from fastapi import FastAPI


def register(app: "FastAPI") -> None:
    """挂载定制路由；由主应用末尾调用一次。

    本模块保持无副作用导入：``db.init_db`` 在启动早期就会导入
    ``moltskin.custom.db``，此时不能反向拉起路由器依赖链。
    """
    from .routers import ALL_ROUTERS

    for router in ALL_ROUTERS:
        app.include_router(router)
