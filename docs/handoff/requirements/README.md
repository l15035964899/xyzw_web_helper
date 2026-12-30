# 需求设计文档索引

> 同步日期：2026-12-30 CST
> 当前部署镜像：`ghcr.io/l15035964899/xyzw-nas-all:3a845dd-lineup-align-20261230-r11`
> 当前测试基线：Web/服务端 607 项、桌面端 18 项

本目录保存各功能的独立设计和维护说明。新增需求时优先新建文档，并从
[整体交接方案](../OVERALL_HANDOFF.md) 和本索引链接过去。

| 文档 | 内容 |
| --- | --- |
| [auto-nightmare.md](auto-nightmare.md) | 自动十殿、队长独占、建房恢复、周批次寻宝、跨周、符咒和阵容恢复 |
| [nightmare-star-challenge.md](nightmare-star-challenge.md) | 十殿星级挑战、每层单次、星章领取、星级罗盘自动抽奖，以及三队完成后的自动接入 |
| [nightmare-auto-lottery.md](nightmare-auto-lottery.md) | 十殿铃铛领取、免费寻宝、每 5 次奖励、结果重查和限流补跑 |
| [weekly-gifts-and-logs.md](weekly-gifts-and-logs.md) | 十殿礼包、周常免费礼包、错误码和日志时间 |
| [weekly-activity-scheduler.md](weekly-activity-scheduler.md) | 三周轮换状态、活动间歇、怪异塔用户自定义调度与执行门禁 |
| [war-guess-reward-claim.md](war-guess-reward-claim.md) | 月赛助威状态、上期奖励领取和定时任务 |
| [nas-batch-runtime.md](nas-batch-runtime.md) | 服务器 Cron、账号锁、租约、推图会话协调和持久化 |
| [scheduled-task-reserved-windows.md](scheduled-task-reserved-windows.md) | 周六盐场、周日蟠桃期间的自动任务避让 |
| [role-identity-and-token.md](role-identity-and-token.md) | 角色身份校验、BIN 续期和防串号 |
| [desktop-client-and-bin.md](desktop-client-and-bin.md) | Electron、浏览器认证会话和临时 BIN 通道 |
| [daily-task-reliability.md](daily-task-reliability.md) | 每日任务、宝箱、黑市、功法残卷、竞技场清票和错误处理 |
| [nas-auto-pushing.md](nas-auto-pushing.md) | 服务器原生自动推图、并发、自动恢复、持久化、账号让锁和手动火把 |
| [peach-browser-automation.md](peach-browser-automation.md) | 复用游戏页面和 BIN 注入的无头 Chromium 自动蟠桃设计 |
| [monthly-progress-top-up.md](monthly-progress-top-up.md) | 月末钓鱼/竞技场补齐、胜负兼容和月末 Cron 守卫 |
| [club-monthly-stores.md](club-monthly-stores.md) | 俱乐部全量商品目录、按账号配置、月度/周度任务和补差购买 |
| [server-deployment.md](server-deployment.md) | 从服务器迁移到通用服务器的可行性、步骤和回滚 |
| [server-branding.md](server-branding.md) | 服务器部署后用户可见的服务器文案统一 |
| [lineup-full-alignment.md](lineup-full-alignment.md) | 目标预设驱动的培养包全局匹配、整套互换、完整配置对齐与恢复 |
| [future-roadmap.md](future-roadmap.md) | 仅记录尚未完成和待真实验收的事项 |

维护原则：

- 一个稳定功能一份文档。
- 总交接只保留摘要和链接。
- 需求完成后更新“当前实现”“代码位置”“验证方式”“未完成事项”。
- 不把临时调试过程写进总交接。
