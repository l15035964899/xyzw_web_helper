# XYZW 服务器自动化整体交接方案

> 更新时间：2026-12-30 CST
> 适用对象：第一次接手本项目的开发者或新会话
> 当前分支：`main`
> 本次功能基线：`3a845dd` 加上当前未提交上游同步工作区
> 最近部署镜像：`ghcr.io/l15035964899/xyzw-nas-all:3a845dd-lineup-align-20261230-r11`
> 当前 Fork：`git@github.com:l15035964899/xyzw_web_helper.git`
> 镜像说明：当前镜像包含俱乐部商店月度/周度任务、Token 稳定角色去重、服务器 BIN
> 首次连接自动恢复、十殿自动领取铃铛/寻宝、江湖黑市周双免费礼包和服务器周常/
> 怪异塔调度门禁、月赛助威领奖、周末账号保留时段避让、十殿建房响应丢失恢复、
> `7100110` 全队重连重试、挑战阶段队长独占连接、周批次寻宝门禁和手动单队阵容恢复；
> 本次增加日常/周常积分奖励 `200020` 落账回读复核；
> 怪异塔非执行窗口日志按周、任务和原因去重；
> “即将执行”不再显示当前周常窗口外的纯怪异塔任务；
> 逐鹿盐山竞猜已接入服务器定时任务，并配置每日 09:30、20:30 全账号执行；
> 十殿寻宝遇到 `400312`/`400340` 限流时会完成其余账号后延迟补跑；
> 本次增加上游 BIN 批量导入与登录错误修复、日常免费竞技场按服务器计数补差、
> 官方配置缺项容错、宝库任务下线及历史任务安全跳过、批量日常移动端布局修复；
> 营地挑战沙盘与督战台改版、多窗口网格/聚焦模式、账号独立黑市目标价和只读比价、
> 升级与怪异塔卡片容错；清理失效反混淆副本、空 Python 后端依赖和旧 README 说明；
> 自动十殿临时故障统一最多 10 次重试，异常后可从“自动十殿”定时任务或十殿配置页一键恢复完整序列；
> 十殿配置页同时保留完整自动序列与当前队伍手动执行，执行日志进度只表示本页批量任务的账号处理比例；
> 阵容对齐改为阶段级批量回执与回读，加入写命令/角色读回的 `200400` 指数冷却、鱼珠重复技能防抢占、派生字段与空映射验收修正，并完成实机基准→`毒` `diff=0` 验证；
> 目标预设允许同一鱼珠技能出现在多名武将上，阵容助手移除无用的保护武将输入框；
> 阵容助手恢复原布局，删除独立智能换将面板；已保存阵容的“应用”按钮直接调用服务器完整对齐事务，并显示阶段进度条和耗时计时；
> 阵容对齐写间隔减半为普通 160ms、科技 90ms、阶段回读等待 600ms，实机 `毒`→`吴国` 117 条命令 37 秒完成、`diff=0` 且无 `200400`；
> 补齐名称映射：鱼灵 `1122` 为“惊雷”，鱼珠技能 `1033018` 为“安澜”；
> 后续服务器迁移应使用对应提交重新构建不可变镜像。

## 0. 文档定位

本文件只负责全局交接：当前状态、架构、代码入口、开发规则、提交策略和部署流程。
具体功能规则拆到 `requirements/`，每做一个需求只需更新对应文档，避免总文档持续膨胀。

阅读顺序：

1. 先读本文件。
2. 按任务选择一份需求文档。
3. 再检查当前源码、运行状态和 Git 状态。

不要要求用户重复解释历史背景，不要重新输出项目分析报告。

## 1. 当前状态快照

| 项目 | 2026-12-30 状态 |
| --- | --- |
| 服务器 | `192.168.0.222:3002` |
| 容器 | `xyzw-nas-all`，`running / healthy` |
| 镜像 | `ghcr.io/l15035964899/xyzw-nas-all:3a845dd-lineup-align-20261230-r11` |
| 存储 | `STORE_MODE=local` |
| 健康接口 | `status=ok`、`storage=local`、`activeCrons=17` |
| 服务器账号 | 12 个，全部启用 |
| 角色身份 | 12/12 已验证，0 个身份错误 |
| 服务器任务 | 共 17 个任务，启用 14 个；宝库已从选择器和执行分支下线 |
| 十殿任务 | 没有运行中的队伍；建房响应丢失恢复已实现 |
| 抢符任务 | 每日 `59 11 * * *`，3 个账号，任务内等待 12:00 |
| 服务器推图 | 自动恢复已多次实录；同一关第 10 次确认失败会停止该账号 |
| Web/服务端测试 | 607 项测试通过；桌面端 18 项通过 |
| 周常实机校验 | 2026-12-05 江湖黑市周，游戏活动 `matched`，怪异塔为 `climb` |
| 桌面端测试 | 18 项通过 |
| 桌面端版本 | `2.1.3` |
| 服务器迁移 | 可行性评估完成；当前仍运行在服务器，等待服务器环境确认 |

数量与任务配置是快照。用户会持续修改，写入前必须重新读取服务器 API。

## 2. Fork 与提交策略

```text
origin（源仓库）：
https://github.com/w1249178256/xyzw_web_helper.git

fork（个人 Fork）：
git@github.com:l15035964899/xyzw_web_helper.git
```

规则：

- Fork 只有用户一人开发。
- 长期只维护 `main`，不创建普通功能分支，不要求 PR。
- 以后直接提交到本地 `main`，通过 `git push fork main` 更新远端。
- 不推送到 `origin/main`。
- 没有用户明确的“提交”或“推送”指令时，不提交、不推送；仅修改、验证并按默认规则部署。
- 功能代码修改并完成相关验证后，默认继续构建、导入并替换服务器容器，不需要再次等待“部署”确认。
- 自动部署授权不包含 `git commit` 或 `git push`；提交和推送仍只在用户明确要求时执行。
- Commit 使用中文标题和说明。
- 尽量按功能拆分 commit；共享文件可合理使用 hunk 级拆分。
- 不使用无信息的 `git add .`。
- 不删除或改写远端历史，除非用户明确要求。

当前远端状态：

```text
本地 main 与 fork/main 已通过用户授权同步
本次功能代码提交为 de5c486、c4fdc2b
本次文档同步随当前分支一并推送
origin/main = cf45acf
```

## 3. 需求文档索引

| 功能 | 文档 | 当前状态 |
| --- | --- | --- |
| 自动十殿 | [auto-nightmare.md](requirements/auto-nightmare.md) | 自动挑战、建房恢复、阵容恢复和挑战后寻宝均已实现 |
| 十殿自动寻宝 | [nightmare-auto-lottery.md](requirements/nightmare-auto-lottery.md) | 已抓包、实机验证并接入挑战结束与独立定时任务 |
| 十殿星级挑战 | [nightmare-star-challenge.md](requirements/nightmare-star-challenge.md) | 已实现单账号逐层一次、星章领取、三罗盘抽奖，并接入三队全部完成后的自动周批次 |
| 周常礼包与日志 | [weekly-gifts-and-logs.md](requirements/weekly-gifts-and-logs.md) | 招募周、宝箱周、江湖黑市周双免费礼包均已完成并部署 |
| 周常状态与怪异塔调度 | [weekly-activity-scheduler.md](requirements/weekly-activity-scheduler.md) | 已实现服务器周常门禁、游戏校验和当前活动周状态；触发时间由用户自定义 |
| 月赛助威奖励 | [war-guess-reward-claim.md](requirements/war-guess-reward-claim.md) | 已实现、部署并完成测试账号领取与幂等验证 |
| 服务器调度与任务运行 | [nas-batch-runtime.md](requirements/nas-batch-runtime.md) | 已实现 |
| 定时任务账号保留时段 | [scheduled-task-reserved-windows.md](requirements/scheduled-task-reserved-windows.md) | 周六盐场、周日蟠桃期间自动任务延期 |
| 角色身份与 Token | [role-identity-and-token.md](requirements/role-identity-and-token.md) | 已实现并在线验证 |
| 桌面端、浏览器与 BIN | [desktop-client-and-bin.md](requirements/desktop-client-and-bin.md) | 已实现服务器 BIN 临时读取 |
| 日常任务可靠性 | [daily-task-reliability.md](requirements/daily-task-reliability.md) | 已实现主要修复 |
| 服务器原生自动推图 | [nas-auto-pushing.md](requirements/nas-auto-pushing.md) | 已实现并部署，协议、进度、结算和自动恢复均已真实验证 |
| 自动蟠桃浏览器执行器 | [peach-browser-automation.md](requirements/peach-browser-automation.md) | 设计完成，待无头游戏可行性验证 |
| 月末活动补齐 | [monthly-progress-top-up.md](requirements/monthly-progress-top-up.md) | 已实现自适应竞技场补齐和月末执行守卫 |
| 俱乐部商店 | [club-monthly-stores.md](requirements/club-monthly-stores.md) | 已实现全量商品目录、按账号选择、4 商店小标签页及月度/周度双任务 |
| 服务器迁移 | [server-deployment.md](requirements/server-deployment.md) | 可行性评估完成，待目标服务器信息 |
| 服务器界面文案 | [server-branding.md](requirements/server-branding.md) | 已完成用户可见服务器文案替换；内部兼容标识保留 |
| 完整阵容对齐 | [lineup-full-alignment.md](requirements/lineup-full-alignment.md) | 已部署并完成真机切换/恢复、限流与验收修复，最终 diff=0 |
| 后续路线 | [future-roadmap.md](requirements/future-roadmap.md) | 只记录尚未完成和待真实验收的事项 |

需求目录另有 [索引](requirements/README.md)。

## 4. 项目运行架构

单容器 `xyzw-nas-all`：

- Express 托管 Vue 构建产物和 `/api`。
- Node 进程负责游戏 WebSocket、Cron、账号锁、任务执行、十殿和日志。
- 服务器本地 JSON/JSONL 是权威数据源。
- 容器端口 `3002:3000`，重启策略 `unless-stopped`。
- 唯一自动调度源是服务器 `node-cron`。

主要持久文件：

```text
/volume1/docker/xyzw-nas-all/data/tokens.json
/volume1/docker/xyzw-nas-all/data/cron-tasks.json
/volume1/docker/xyzw-nas-all/data/batch-settings.json
/volume1/docker/xyzw-nas-all/data/task-logs.jsonl
/volume1/docker/xyzw-nas-all/data/token-refresh-credentials.json
/volume1/docker/xyzw-nas-all/data/nightmare-runs.json
/volume1/docker/xyzw-nas-all/data/pushing-runs.json
/volume1/docker/xyzw-nas-all/data/weekly-activity-config.json
/volume1/docker/xyzw-nas-all/data/weekly-activity-state.json
```

Cloudflare、Render、Supabase 暂不是运行依赖。没有明确授权，不删除这些云端资源，
也不要把主运行链路迁回去。

## 5. 代码导航

| 模块 | 主要文件 | 用途 |
| --- | --- | --- |
| 前端路由与布局 | `src/router/index.js`、`src/layout/DefaultLayout.vue` | 页面、菜单、主题 |
| 批量日常 UI | `src/views/BatchDailyTasks.vue` | 任务、日志、十殿配置入口 |
| 批量任务定义 | `src/utils/batch/constants.js`、`tasksStore.js` | 任务目录和浏览器任务 |
| 俱乐部商店 | `clubStoreCatalog.js`、`clubStoreProfiles.js`、`clubMonthlyStore.js` | 商品目录、账号配置、目标解析和补差购买 |
| 服务器 API 客户端 | `src/api/*.js` | 前端调用后端 |
| 游戏前端协议 | `src/utils/xyzwWebSocket.js`、`gameCommands.js` | 前端命令注册 |
| 服务器主服务 | `render-backend/server.js` | API、Cron、队列、任务编排和十殿接口 |
| 服务器游戏连接 | `render-backend/lib/gameClient.js` | Backend WebSocket 和协议映射 |
| 原生任务 | `render-backend/lib/nativeBatchTasks.js` | 单账号定时任务 |
| 周常与怪异塔门禁 | `render-backend/lib/weeklyActivityState.js`、`src/utils/weeklyActivity.js` | 三周轮换、周五收尾、游戏校验和任务预检 |
| 调度状态 | `render-backend/lib/dailyTaskRunner.js`、`dailyTaskState.js` | 每日任务执行与官方配置 |
| 重试 | `render-backend/lib/taskRetry.js` | 安全重试与延期续跑 |
| 账号锁 | `render-backend/lib/tokenLockQueue.js`、`manualLeaseManager.js` | FIFO 锁与手动租约 |
| Token | `render-backend/lib/tokenRefresh.js` | BIN 换 Token |
| 角色身份 | `render-backend/lib/roleIdentity.js`、`src/utils/roleIdentity.js` | 防串号 |
| 存储 | `render-backend/lib/dataStore.js`、`localStore.js` | 服务器本地/Supabase 适配 |
| 日志 | `render-backend/lib/logSanitizer.js`、`logRetention.js`、`taskLogDescriptions.js` | 脱敏、保留和中文描述 |
| 桌面端 | `desktop/` | Electron、本地代理和临时 BIN |
| 十殿核心 | `render-backend/lib/nightmareRunner.js`、`nightmareSettings.js` | 建队、挑战、跨周、符咒 |
| 十殿星级挑战 | `render-backend/lib/nightmareStarChallenge.js` | 资格、预设阵容、单层挑战、星章领取和罗盘抽奖 |
| 十殿 UI | `src/components/Nightmare/NightmareConfigModal.vue` | 队伍和出战顺序配置 |
| 服务器推图会话 | `render-backend/lib/pushSessionManager.js` | 多账号并发、让锁、重启恢复和停止 |
| 服务器推图单账号 | `render-backend/lib/pushRunner.js` | 连接、计算、战斗、结算核对和重登 |
| 服务器推图状态 | `render-backend/lib/pushState.js` | 状态规范化、持久化白名单和日志映射 |
| 主线推关页面 | `src/views/PushingLevels.vue` | 浏览器 / 服务器切换、状态、日志和手动火把 |
| 测试 | `test/*.test.js`、`desktop/test/*.test.cjs` | 服务端、前端和桌面端验证 |

## 6. 开发前检查

1. 执行 `git status -sb`。
2. 检查 `git log -5 --oneline` 和当前分支。
3. 只读检查：

```bash
curl -fsS http://192.168.0.222:3002/health
```

4. 涉及任务和账号时检查：

```text
GET /api/tasks/runtime
GET /api/batch-settings
GET /api/tasks
GET /api/tokens
```

5. 涉及十殿时额外检查：

```text
GET /api/nightmare/status
GET /api/nightmare/teams/:id/status?refresh=1
```

6. 涉及服务器推图时额外检查：

```text
GET /api/pushing/status
```

7. 修改前确认没有真实任务正在使用目标账号。

## 7. 通用代码修改入口

### 新增批量任务

1. `src/utils/batch/constants.js`
2. `render-backend/lib/nativeBatchTasks.js`
3. `render-backend/server.js`（需要跨账号编排时）
4. `src/views/BatchDailyTasks.vue`
5. `render-backend/lib/taskLogDescriptions.js`
6. `src/utils/serverTaskLog.js`
7. 对应测试

### 新增游戏命令

1. 后端 `render-backend/lib/gameClient.js`
2. 浏览器端需要时同步 `src/utils/xyzwWebSocket.js`
3. 日志描述
4. 协议结构测试

### 新增账号字段

1. `render-backend/lib/dataStore.js`
2. `render-backend/lib/localStore.js`
3. `render-backend/server.js`
4. `src/stores/tokenStore.ts`
5. `src/utils/serverTokenSync.js`
6. 同步与身份测试

## 8. 安全规则

1. 不输出密码、API Key、Token、`roleToken`、`sessId`、`connId`、完整 BIN。
2. 不打印服务器 Compose 全文。
3. 同一角色通常只允许一个在线会话。
4. 没有明确要求，不触发真实十殿挑战，避免消耗门票和符咒。
5. 十殿房间操作只由队长连接发送。
6. 无法确认解散时保留现场，不能盲目退出或恢复阵容。
7. 可预期业务状态按警告处理，不能全部当作系统故障。
8. 用户描述的现场行为优先于代码猜测，修改前用只读状态或实验验证。

## 9. 验证与部署

### 修改后

功能代码完成以下验证后，默认继续执行镜像构建和服务器替换流程，不再单独等待部署指令。

```bash
node --test test/*.test.js
npm test --prefix desktop
./node_modules/.bin/eslint src render-backend test \
  public/game/multi-game-storage-bridge.js \
  public/game/diagnose_require.js \
  vite.config.js worker.js eslint.config.mjs uno.config.ts \
  --max-warnings 0
./node_modules/.bin/vite build
git diff --check
```

桌面端构建隔离测试不要和 `npm run build` 并行执行，因为两者都会读取/改写 `dist`。

### 构建服务器镜像

服务器是 x86_64：

```bash
SHA=$(git rev-parse --short HEAD)
IMAGE="ghcr.io/l15035964899/xyzw-nas-all:${SHA}-label"

docker buildx build \
  --platform linux/amd64 \
  --pull=false \
  --load \
  -t "$IMAGE" \
  -f Dockerfile.nas-all .
```

### 导入与替换

```bash
{
  security find-internet-password \
    -s 'Home_NAS._smb._tcp.local' \
    -a lolly -w 2>/dev/null
  docker save "$IMAGE"
} | ssh nas-lolly "sudo -S -p '' /usr/local/bin/docker load"
```

先备份服务器 Compose，再修改 image 标签并重建：

```bash
security find-internet-password \
  -s 'Home_NAS._smb._tcp.local' \
  -a lolly -w 2>/dev/null |
ssh nas-lolly "cd /volume1/docker/xyzw-nas-all && \
  sudo -S -p '' /usr/local/bin/docker compose -f compose.yaml up -d"
```

禁止输出 Compose 内容。

### 部署后

- `/health` 为 `ok`
- `storage=local`
- `activeCrons` 与启用任务数一致
- 容器健康且 RestartCount 合理
- 页面 bundle 已刷新
- 目标任务没有意外运行中

## 10. 日志与排障

常用接口：

```text
GET /api/logs/db?limit=100
GET /api/logs/db?status=error&limit=5000
GET /api/logs/db?run_id=<run-id>
GET /api/logs/db?task_id=<task-id>
GET /api/logs?limit=200
GET /api/tasks/runtime
```

常见错误：

| 错误/状态 | 含义 | 处理 |
| --- | --- | --- |
| `1006` | WebSocket 异常关闭 | 检查双端登录、Token、租约 |
| `未连接` | 命令发送前连接已断 | 先重连，不盲目整任务重跑 |
| `200750` | 战斗版本失效 | 已动态读取 `battleVersion` |
| `400122` | 开箱数量/库存被拒绝 | 保留待完成，不更换箱子规避 |
| `1100010` | 本周限购已领取 | 招募周场景按警告 |
| `200020` | 游戏临时异常 | 只有明确证明已领取的场景才降级 |

真实任务调试原则：

- 先读日志、房间快照和角色状态。
- 只读探测可以直接做。
- 有门票、购买、赠送、战斗副作用时，必须获得明确授权。
- 中途异常先保留现场，不要因第一个错误直接退出挑战。

## 11. 已知风险

1. 三套十殿已允许跨队共享主力，但同一队伍内仍禁止重复账号。
2. `nightmare-runs.json` 已持久化跨周状态，但运行中队列和缓存仍需通过 API 核实。
3. 同一账号只能一个会话在线；跨周队伍按成员互斥并行，其余队伍串行执行。
4. `nightmareRunner.js` 较大，新增复杂逻辑前先补测试。
5. 服务器镜像是本地导入，不一定已上传 GHCR。
6. 游戏活动规则和错误码可能变化，以实机返回为准。
7. 周常商店已覆盖招募周、宝箱周和江湖黑市周；后续活动轮换仍需重新抓包确认。
8. Fork 上仍存在历史分支 `codex/v3-refactor`，本次未删除。
9. 共享主力序列、建房响应丢失恢复已完成自动测试，多队跨周仍需实机演练。
10. 服务器推图已经支持自动恢复，但仍需持续观察长时间运行和未知业务码。
11. 迁移服务器时必须先停止服务器，不能允许两个实例同时连接同一批游戏账号。
12. 俱乐部月度商店共用 `legion_storebuygoods` 命令，但商品 ID、物品 ID 和月限
    必须继续使用已抓包映射，不能按四圣碎片商品 ID 推断。
13. 服务器部署完成后只替换用户可见文案，内部 `nas` 标识和旧存储键暂时保留兼容。
14. 自动十殿抽奖默认只能使用免费或赠送次数，付费抽奖必须单独显式开启。
15. 未重新保存的旧俱乐部任务仍会兼容回退固定三项；编辑并保存任务后会切换为
    `clubStoreProfilesRequired=true`。新增账号在使用显式模式前不能自动继承
    8/9/205。
16. 周常状态已由服务器共享时间模型和持久化运行态统一管理；下一次完整边界验收为
    `2026-12-11 00:00` 爬塔关闭、上午收尾和 `2026-12-11 12:00` 全部关闭。
    实现说明见 `requirements/weekly-activity-scheduler.md`。

## 12. 最终检查清单

```text
[ ] 已读取总交接和对应需求文档
[ ] 已检查 Git 状态与当前分支 main
[ ] 没有覆盖用户未提交修改
[ ] 没有触发未授权的真实游戏操作
[ ] /health、任务和账号状态正常
[ ] 目标测试、全量测试、桌面测试、构建通过
[ ] 功能代码验证后已直接部署并核对服务器健康状态
[ ] 提交信息为中文并按功能拆分
[ ] 推送目标是 fork/main
[ ] 没有输出敏感值
[ ] 已更新对应需求文档，而不是继续膨胀总文档
[ ] 服务器迁移前已停止服务器并完成数据快照
[ ] 服务器部署后已统一用户可见的服务器文案
```
