# 周常活动状态与怪异塔调度设计

> 状态：已实现并完成当前周游戏校验，等待 2026-12-11 完整周常边界实机观察
> 交接同步：2026-12-05 CST
> 目标：用服务器周常状态控制怪异塔高频定时任务是否执行
> 适用时区：`Asia/Shanghai`
> 实现日期：2026-12-04
> 部署镜像：`ghcr.io/l15035964899/xyzw-nas-all:d33ae33-weekly-ui-20261211-r1`

## 1. 需求背景

标准 Cron 无法准确表达“每三周一次”的周常轮换。即使能用日期取模模拟，
也很难同时处理活动延迟、服务重启、周五间歇和周五上午的怪异塔收尾期。

因此不能把三周轮换写进 Cron。正确分层是：

1. Cron 只控制检查频率。
2. 服务器维护当前周常状态。
3. 每个任务执行前读取状态和服务时间。
4. 只有当前任务窗口开放时才连接账号并发送游戏命令。

## 2. 已确认的游戏时间

一个周常周期从周五开始：

```text
本周五 12:00:00
至
下周四 23:59:59.999
```

时间边界必须按左闭右开处理：

```text
[周五 12:00, 下周五 00:00)
```

周五 `00:00–11:59` 是没有周活动开放的间歇期。

怪异塔时间分为两段：

| 窗口 | 时间 | 允许操作 |
| --- | --- | --- |
| 爬塔窗口 | 周五 12:00 至下周五 00:00 前 | 爬塔、领取钥匙、使用、合成 |
| 收尾窗口 | 下周五 00:00 至下周五 12:00 前 | 禁止爬塔；允许领取免费钥匙、使用和合成 |

因此怪异塔不能只使用一个 `activityOpen` 布尔值。

## 3. 调度原则

怪异塔爬塔任务仍按高频执行，例如：

```cron
10 */4 * * *
```

领取钥匙、使用钥匙和合成任务以后按两小时执行，例如：

```cron
40 */2 * * *
```

Cron 始终按固定频率触发，服务器根据以下条件决定是否执行：

```text
当前周常类型
当前活动阶段
当前怪异塔阶段
服务器时间
```

非执行窗口应快速跳过，不能连接游戏账号，不能发送游戏写命令，也不应触发失败重试。

## 4. 服务器状态模型

### 4.1 持久化轮换配置

轮换锚点和顺序必须是可配置数据，不能散落在前端组件中。

建议结构：

```json
{
  "timezone": "Asia/Shanghai",
  "anchorAt": "2026-12-04T00:00:00+08:00",
  "anchorWeek": "black_market",
  "rotation": ["black_market", "recruit", "box"],
  "weekDays": 7,
  "cycleDays": 21
}
```

`anchorAt` 是黑市周所在周的周五 00:00。实际活动开放时间是
`anchorAt + 12 小时`。这样计算时可以使用完整的七天周窗口，不会在周五 12:00
重复叠加 12 小时。

### 4.2 运行态变量

建议在服务器内存和持久化状态文件中维护：

```env
CURRENT_ACTIVITY_WEEK=black_market
CURRENT_ACTIVITY_LABEL=江湖黑市
CURRENT_ACTIVITY_PHASE=active
CURRENT_TOWER_PHASE=climb
```

推荐状态：

```text
CURRENT_ACTIVITY_WEEK:
  black_market | recruit | box | none

CURRENT_ACTIVITY_PHASE:
  active | gap | closed

CURRENT_TOWER_PHASE:
  climb | aftercare | closed
```

完整运行态建议：

```json
{
  "weekKey": "black_market",
  "weekLabel": "江湖黑市",
  "activityPhase": "active",
  "towerPhase": "climb",
  "activityStartAt": "2026-12-04T12:00:00+08:00",
  "activityEndAt": "2026-12-11T00:00:00+08:00",
  "towerClimbEndAt": "2026-12-11T00:00:00+08:00",
  "towerMaintenanceEndAt": "2026-12-11T12:00:00+08:00",
  "verifiedActivityIds": [9, 5],
  "source": "calculated",
  "updatedAt": "2026-12-04T12:05:00+08:00"
}
```

### 4.3 环境变量与持久化文件

`.env` 是启动配置，不是运行时数据库。

运行中的 Node 进程不能通过修改 `.env` 自动刷新环境变量，而且多个进程之间不会自动共享。

推荐：

- 轮换配置保存在服务器配置或 `data/`。
- 当前运行态保存在 `data/weekly-activity-state.json`。
- 内存中同步维护服务器状态变量。
- 如代码需要，可以刷新 `process.env.CURRENT_ACTIVITY_WEEK`，但不能把它作为唯一持久化来源。
- 文件写入使用临时文件加原子重命名。

## 5. 时间阶段

### 5.1 正常周活动阶段

| 阶段 | 时间 | 周活动 | 怪异塔 |
| --- | --- | --- | --- |
| `gap` | 周五 00:00–11:59 | 未开放 | 上期为黑市周时处于 `aftercare`，否则关闭 |
| `active` | 周五 12:00–下周四 23:59 | 开放 | 黑市周为 `climb`，其他周关闭 |
| 下一周期 `gap` | 下周五 00:00–11:59 | 未开放 | 上期为黑市周时处于 `aftercare` |

### 5.2 周五上午双状态

周五 `00:00–11:59` 必须同时表达：

```text
当前周活动：无活动
上一期怪异塔：可能正在收尾
```

不能只看 `CURRENT_ACTIVITY_WEEK`：

- 如果周五 00:00 已切换成新周周常，合成任务可能误以为黑市周仍在爬塔。
- 如果继续保留上一期黑市周，面板又会错误显示“当前活动周：江湖黑市”。

因此必须单独维护 `CURRENT_TOWER_PHASE` 和当前/上一期周常上下文。

## 6. 状态计算

不要只依赖每周一次的 Cron 修改布尔值。读取状态时应根据服务器时间动态计算，
Cron 负责刷新缓存、面板和记录日志。

建议计算流程：

```text
elapsed = now - anchorAt
cyclePosition = elapsed mod 21 天
weekIndex = floor(cyclePosition / 7 天)
weekStart = anchorAt + floor(elapsed / 7 天) * 7 天
activityStart = weekStart + 12 小时
activityEnd = weekStart + 7 天
towerMaintenanceEnd = activityEnd + 12 小时
```

所有计算必须明确使用上海时区，并且：

```text
activityStartAt <= now < activityEndAt
```

不能使用 `<= 下周五 00:00`，否则周五 0 点会多执行一个瞬时点。

## 7. 周常刷新与游戏校验

### 7.1 刷新时间

建议至少有两个刷新点：

```cron
5 0 * * 5
5 12 * * 5
```

- 周五 00:05：切换活动间歇，刷新上一期怪异塔收尾状态和新一期轮换信息。
- 周五 12:05：将新活动标记为开放，并尝试与游戏活动状态校验。

如果只做周五一次刷新，无法同时准确覆盖周五 0 点的收尾切换和周五 12 点的开放切换。

即使 Cron 漏执行，服务启动和每次任务预检也必须重新计算状态。

### 7.2 游戏状态校验

服务器计算只用于预判。真正执行写操作前，仍应通过 `activity_get` 验证：

| 周常 | 关键活动 ID | 名称 |
| --- | --- | --- |
| 招募周 | `6` | 招募周限时商店 |
| 宝箱周 | `7` | 宝箱周限时商店 |
| 江湖黑市周 | `9` | 江湖黑市 |

黑市周还可能在活动列表中同时看到：

```text
activityId = 5
name = 金砖商店
type = 4
```

金砖商店只能作为黑市周的附加活动，不能单独用于判断黑市周。

出现服务器计算与游戏返回不一致时：

- 停止该次写操作。
- 面板显示“状态不一致”。
- 记录 warning。
- 不能盲目按本地周期继续执行。

## 8. 怪异塔任务门禁

| 任务 | 允许阶段 | 说明 |
| --- | --- | --- |
| `climbWeirdTower` | `CURRENT_TOWER_PHASE = climb` | 周五 00:00 后禁止 |
| `batchUseAndMergeItems` | `climb` 或 `aftercare` | 包含领取免费钥匙、使用和合成 |
| `batchClaimFreeEnergy` | `climb` 或 `aftercare` | 收尾期仍可领取 |
| `batchUseItems` | `climb` 或 `aftercare` | 收尾期仍可使用 |
| `batchMergeItems` | `climb` 或 `aftercare` | 收尾期仍可合成 |

推荐任务判断：

```text
canClimbWeirdTower =
  CURRENT_TOWER_PHASE === "climb"

canMaintainWeirdTower =
  CURRENT_TOWER_PHASE === "climb" ||
  CURRENT_TOWER_PHASE === "aftercare"
```

不是黑市周时，上述任务全部跳过。

领取免费道具、单独使用、单独合成的三个旧任务入口已从选择器移除，仅保留隐藏兼容
执行能力处理历史定时任务。新任务只提供“一键爬怪异塔”和
“一键怪异塔领取+使用+合成”。

## 9. 推荐 Cron 配置

以下频率仅是示例，不作为任务保存时的固定值。当前界面允许用户自行选择每天时间或
填写任意 Cron。

### 9.1 每四小时爬塔

```cron
10 */4 * * *
```

执行任务：

```text
一键爬怪异塔
```

实际运行时间示例：

```text
00:10, 04:10, 08:10, 12:10, 16:10, 20:10
```

周五 `12:10` 在活动开放后执行；下周五 `00:10` 已经进入收尾期，自动跳过爬塔。

### 9.2 每两小时领取和合成

```cron
40 */2 * * *
```

执行任务：

```text
一键怪异塔领取+使用+合成
```

在 `climb` 和 `aftercare` 阶段均执行。

错开 30 分钟是为了避免爬塔和合成在同一时刻争抢账号锁。

### 9.3 为什么不用三周 Cron

例如：

```text
每三个周五
```

标准 5 段 Cron 没有“周取模”能力。通过日期范围或月份字段模拟会在跨年、
月份边界、维护延期和服务器重启时产生漂移，因此禁止把三周轮换写死在 Cron。

## 10. 门禁执行位置

### 10.1 全怪异塔任务

如果定时任务只包含怪异塔任务，应在以下步骤之前判断：

1. 获取账号锁。
2. 刷新 Token。
3. 连接游戏账号。
4. 切换阵容。

这样非黑市周不会产生无意义的连接和账号占用。

### 10.2 混合任务

如果同一个定时任务还包含挂机、邮件、日常等任务：

- 不能因为不是黑市周而跳过整个账号。
- 只过滤怪异塔子任务。
- 其他任务按原逻辑执行。

建议怪异塔仍单独建定时任务，减少门禁和队列复杂度。

## 11. 面板显示

批量日常面板当前只显示活动周，例如：

```text
当前活动周：江湖黑市
```

建议 API：

```text
GET  /api/weekly-activity/state
POST /api/weekly-activity/refresh
```

阶段、截止时间和游戏校验结果仍保存在状态 API 中供服务器门禁使用，但不再展示在
批量日常面板。面板不直接允许匿名修改周常。

## 12. 日志和任务状态

非执行窗口：

```text
当前不是江湖黑市周，跳过怪异塔爬塔
当前为周五活动间歇，跳过周常任务
怪异塔爬塔已结束，进入收尾期
当前处于怪异塔收尾期，仅执行领取和合成
```

状态使用：

- 正常跳过：`info`
- 状态不一致或服务器返回 `200160`：`warning`
- 网络、身份和未知协议错误：`error`
- 纯怪异塔任务在预检阶段被全部跳过时，不记录“开始执行”和“执行完成”。
- 同一周、同一任务、同一组跳过原因只记录一次；原因或活动阶段变化时再记录一次。
- 去重状态保存在 `weekly-activity-state.json`，容器重启后继续保持。
- 混合任务仍记录正常的开始和完成，只对被移除的怪异塔子任务原因去重。
- 批量日常顶栏的“即将执行”只考虑当前周常窗口可执行的任务；纯怪异塔任务
  在关闭期不显示，混合任务仍可因普通子任务而显示。

`200160` 表示模块未开启，不能触发自动重试。

爬塔窗口过期后的历史失败：

```text
本期怪异塔爬塔窗口已结束，不再重试
```

收尾窗口内可继续安全执行领取、使用和合成。

## 13. 缺陷与风险

### 13.1 只存一个活动周变量

缺陷：无法区分新周未开放和上一期怪异塔收尾。

处理：同时保存周常类型、活动阶段、怪异塔阶段和上一期周常。

### 13.2 只依赖每周一次 Cron

缺陷：服务重启、容器停机、维护或 Cron 漏执行时状态会过期。

处理：启动重算、读取时动态计算、执行前重新校验。

### 13.3 把 `.env` 当运行时数据库

缺陷：修改 `.env` 不会自动更新当前 Node 进程，也无法跨实例同步。

处理：运行态写入 JSON 或数据库，内存变量由服务刷新，UI 通过 API 读取。

### 13.4 官方轮换变化

缺陷：锚点、顺序或活动 ID 可能在版本更新后变化。

处理：面板提供游戏校验状态；出现不一致时停止写操作，更新锚点或抓包配置。

### 13.5 时区和边界错误

缺陷：浏览器本地时间、服务器时区、夏令时或 `23:59` 写法可能导致多跑一次。

处理：只使用服务器 `Asia/Shanghai` 时间；活动结束使用下周五 00:00 作为排除边界。

### 13.6 任务并发

缺陷：每 4 小时爬塔和每 2 小时合并可能在整点同时触发。

处理：用户自行选择触发时间；账号锁继续作为第二道保护。

### 13.7 多实例部署

缺陷：多个实例同时刷新状态会互相覆盖。

处理：当前单实例可用原子文件写入；多实例迁移时使用共享数据库、版本号和租约。

## 14. 当前实现

已新增：

```text
render-backend/lib/weeklyActivityState.js
src/utils/weeklyActivity.js
data/weekly-activity-config.json（容器内轮换配置）
data/weekly-activity-state.json（容器内运行态）
test/weeklyActivityState.test.js
test/weeklyActivityScheduler.test.js
test/weeklyActivitySchedulerServer.test.js
```

已修改：

```text
render-backend/server.js
render-backend/lib/localStore.js
render-backend/lib/dataStore.js
render-backend/lib/nativeBatchTasks.js
src/views/BatchDailyTasks.vue
src/api/batchSchedules.js
src/components/Common/IdentityCard.vue
src/components/Tower/WeirdTowerStatus.vue
```

实现行为：

- 默认锚点为 `2026-12-04T00:00:00+08:00`，黑市周、招募周、宝箱周轮换。
- 活动按 `[周五 12:00, 下周五 00:00)` 计算，周五 00:00–11:59 为间歇期。
- 周五 00:00 单独进入上一期黑市周怪异塔 `aftercare`，12:00 全部关闭。
- 启动、每次读取和每次任务预检都会按当前时间重新计算，不依赖刷新 Cron 是否成功。
- 周五 `00:05` 和 `12:05` 自动刷新；`12:05` 尝试用首个空闲启用账号执行
  `activity_get` 校验。
- 纯怪异塔任务在账号锁、Token 刷新和连接前快速跳过；混合任务只移除关闭的
  怪异塔子任务。
- 连接后仍执行一次 `activity_get`；服务器周期与游戏不一致时停止怪异塔写操作。
- 爬塔和收尾任务执行过程中持续检查北京时间截止点，到达边界后停止后续命令。
- `200160` 继续按正常警告跳过，不进入失败重试。
- “一键爬怪异塔”和“一键怪异塔领取+使用+合成”的每天时间或 Cron
  均由用户自行设置，代码不强制固定时间。
- 定时任务选择器只保留上述两个怪异塔入口；领取免费道具、单独使用道具、
  单独合成三个旧入口从选择器移除，但保留隐藏兼容执行能力。
- 批量日常面板只在定时任务摘要下显示“当前活动周：江湖黑市”一行。

API：

```text
GET  /api/weekly-activity/state
POST /api/weekly-activity/refresh
```

`POST /api/weekly-activity/refresh` 默认只重算本地状态；传入
`{"verify_game":true}` 时才连接首个空闲启用账号做只读游戏校验。

线上任务：

```text
怪异塔爬塔  用户自定义  仅 climbWeirdTower
怪异塔收尾  用户自定义  仅 batchUseAndMergeItems
```

已经存在的任务会保留服务器中上一次保存的时间，升级时不会自动改写。用户之后在
“编辑定时任务”中选择每天时间或任意 Cron，保存时不会再被强制改回固定值。

2026-12-04 部署后实测：

- 容器 `healthy`，重启次数 `0`。
- `/health` 返回 `activeCrons=14`。
- 状态为江湖黑市周、活动进行中、怪异塔 `climb`。
- `POST /api/weekly-activity/refresh` 的游戏校验为 `matched`，
  游戏活动识别为 `black_market`。
- 两个状态文件以 `0600` 权限写入 `/data`。

2026-12-05 状态复核仍为江湖黑市周、怪异塔 `climb`，游戏校验 `matched`。
下一次边界验收为 `2026-12-11 00:00/12:00`。

## 15. 测试重点

- 三周轮换跨月、跨年计算正确。
- 周五 11:59:59 仍为活动间歇。
- 周五 12:00:00 活动开放。
- 下周四 23:59:59 允许爬塔。
- 下周五 00:00:00 禁止爬塔，但允许收尾合成。
- 下周五 11:59:59 仍允许领取和合成。
- 下周五 12:00:00 全部关闭。
- 容器重启后状态自动恢复。
- 刷新 Cron 漏执行不影响任务正确判断。
- 非黑市周不获取账号锁、不连接账号。
- 混合任务只跳过怪异塔子任务。
- 状态不一致时停止写操作并记录 warning。
- `200160` 不触发自动重试。
- 同一周期重复执行不会重复消耗资源。

## 16. 验证

自动验证：

```bash
node --test test/weeklyActivityState.test.js \
  test/weeklyActivityScheduler.test.js \
  test/weeklyActivitySchedulerServer.test.js \
  test/nativeBatchTasks.test.js \
  test/batchSchedules.test.js \
  test/batchDailyFeatureUi.test.js \
  test/localStore.test.js

./node_modules/.bin/eslint src render-backend test \
  public/game/multi-game-storage-bridge.js \
  public/game/diagnose_require.js \
  vite.config.js worker.js eslint.config.mjs uno.config.ts \
  --max-warnings 0

./node_modules/.bin/vite build
```

上线后仍需使用测试账号观察一个完整周常周期，并实机观察周五 00:00、
周五 12:00 两个边界。

## 17. 剩余验收

自动测试已覆盖日期边界、跨月/跨年、重启恢复、混合任务过滤、游戏状态不一致、
API 和 Cron 注册。仍需在真实服务器观察一个完整三周周期，重点确认：

- 周五 00:00 之后持续运行中的爬塔任务能在下一条命令前停止。
- 周五上午 `aftercare` 中领取、使用和合成仍可正常执行。
- 游戏维护延迟时，`activity_get` 不一致能阻止写操作并在面板显示 warning。
- 官方轮换锚点或活动 ID 变化时，更新 `weekly-activity-config.json`
  或周常协议后无需修改 Cron。
