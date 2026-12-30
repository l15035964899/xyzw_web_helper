# 日常任务可靠性设计

> 状态：已完成主要修复；日常竞技场按官方免费计数补差，清票和怪异塔批量入口已接入服务器定时任务
> 交接同步：2026-12-19 CST
> 清票实现提交：`3e40df5`
> 目标：按服务器实际状态补差，不重复消耗资源

## 1. 原则

- 每次执行先读取服务器当前状态。
- 已完成但未领取的任务只领取，不重复执行。
- 单个业务错误不能中断其他任务类型。
- 不能凭界面提示判断成功。
- 有写操作的任务不能随意整账号重跑。
- 无法确认结果时保留待继续状态。

## 2. 官方每日任务配置

服务器返回任务配置版本后，优先读取当前 Cocos 资源包：

```text
https://xxz-xyzw-res.hortorgames.com/remote/config/config.<version>.json
```

从 manifest 解析 `DailyTaskConf` 资源。

兼容回退：

```text
/data/<version>/config.json
```

代码：

```text
render-backend/lib/dailyTaskState.js
src/utils/dailyTaskState.js
test/dailyTaskState.test.js
```

官方配置删除或合并某个完成条件时，浏览器与服务器执行器都只记录一次 warning，跳过该条件自己的动作，其余补差和领奖继续执行。缺失条件返回 `status: unknown`、`remaining: 0`，不能伪装成已完成或成功领奖。

## 3. 宝箱

规则：

- 优先钻石宝箱 `2005`。
- 钻石箱库存不少于 3 时选择钻石箱。
- 否则使用用户配置的箱子类型。
- 单次数量使用界面当前可见库存数量，即 `min(库存, 10)`。
- 不能固定写回 3。

实测：

```text
库存 9，请求 3 → 400122
库存 9，请求 10 → 400010
库存 9，请求 9 → 成功
```

代码：

```text
render-backend/lib/dailyTaskRunner.js
src/utils/dailyTaskRunner.js
```

## 4. 黑市

日常黑市步骤：

1. 先使用游戏内已有采购配置执行一键采购。
2. 只读取服务器进度。
3. 未完成时发送：

```text
store_buy
{"goodsId":3}
```

购买 1 个铂金宝箱。

禁止：

- 覆写游戏已保存的一键采购清单。
- 为完成日常而替换用户黑市配置。

独立的“一键配置黑市采购清单”任务仍由用户显式配置。

### 4.1 黑市只读比价

- “黑市比价”卡片使用 `store_goodslist {storeId: 1}` 读取当前折扣，只估算价格和判断是否达到该账号目标价，不购买、不刷新、不修改游戏采购清单。
- 目标价按 Token ID 保存在浏览器 `localStorage` 的 `shop_plan_<tokenId>`；无效商品位、负数、非整数和空值不保存。
- `store_goodslistresp` 必须映射回 `store_goodslist`，否则卡片无法收到报价。
- 连接必须已认证且读取期间不得切换账号或更换连接；旧请求晚到会丢弃。
- 原价表由实机截图和折扣交叉估算，其中黄金宝箱原价 375 为估算值；页面提示以游戏内结算价为准。

## 5. 功法残卷

流程：

1. `legacy_getinfo`
2. 未开始则 `legacy_beginhangup`
3. 首张奖励约 5 分钟成熟
4. 自动任务首次不阻塞等待，记录 `deferred`
5. 约 6 分钟后自动续跑领取
6. 已成熟时立即领取
7. `12400000` 领取过于频繁时保留到下次
8. `800040`、`12400160` 按未成熟处理

代码：

```text
render-backend/lib/nativeBatchTasks.js
src/utils/batch/tasksLegacy.js
render-backend/lib/taskRetry.js
render-backend/server.js
```

## 6. 战斗版本

战斗前调用：

```text
fight_startlevel
```

读取最新 `battleData.version`，不能使用固定版本。

已修复竞技场 `200750` 战斗版本失效问题。

## 6.1 竞技场

### 6.1.1 日常免费次数

- 完成状态与免费次数分开判断；日常任务 `13` 已领奖时仍按免费次数补差。
- 免费次数读取 `role.statistics["area:arena:last"]` 和 `role.statisticsTime["area:arena:last"]`。
- 两个字段都不存在时视为今日尚未挑战，可补 `3` 次。
- 时间戳早于 `dailyTask.dailyTime` 时视为跨日，可补 `3` 次。
- 时间戳有效且属于今日时，只允许 `max(0, 3 - area:arena:last)`；负数、非整数、非数字和已满 `3` 次都不再发起挑战。
- 每场结束后重新读取角色。服务器计数不变或没有下降时立即停止，避免消耗付费次数。
- 进入竞技场遇到 `200400` 等限流时直接中止，不读取目标也不重试。
- 上述规则由浏览器和服务器执行器共同遵守，并共用目标选择逻辑。

### 6.1.2 竞技场清票

- 上海时间 `06:00-22:00` 才执行。
- 服务器任务在开放时间外连接账号前直接记录日志并正常结束。
- 批量日常执行前也校验时间；执行中到达 `22:00` 时提前停止。
- 每次目标次数范围 `1～100`，实际次数取目标次数、当前门票和 100 的最小值。
- 无论单场胜负或普通战斗异常都继续下一场；连接级错误和停止请求仍会中止。
- 结束后恢复执行前的竞技场阵容。
- 非开放时间跳过属于正常业务状态，不触发失败重试。

## 6.2 怪异塔

- 服务器定时任务、批量页面和单账号怪异塔页面统一默认最多挑战 `400` 次，
  输入和服务器执行参数都不能超过 `400`。
- 旧配置中的默认值 `100` 在读取任务设置时自动迁移到 `400`。
- 批量页面怪异塔页签只保留“一键爬怪异塔”和
  “一键怪异塔领取+使用+合成”两个操作入口。
- 聚合入口已覆盖领取免费道具、使用钥匙、合成和领取累计奖励，
  不再单独展示“使用道具”“合成”“领取免费道具”三个按钮。
- 服务器已统一读取周常状态，并在获取账号锁和连接前过滤纯怪异塔任务。
- 怪异塔门禁区分爬塔窗口和周五上午收尾窗口：00:00 后爬塔禁止，
  领取钥匙、使用和合成仍允许到 12:00。
- 爬塔和领取/使用/合成的 Cron 由用户自行安排；服务器只按周常窗口放行，
  不把三周周期写死在 Cron 中。
- 连接后通过 `activity_get` 校验；不一致或 `200160` 均不盲目重试。

完整方案见
[weekly-activity-scheduler.md](weekly-activity-scheduler.md)。

代码：

```text
src/utils/towerClimbLimit.js
src/views/BatchDailyTasks.vue
src/components/Tower/WeirdTowerStatus.vue
render-backend/lib/batchSettings.js
render-backend/lib/nativeBatchTasks.js
render-backend/lib/weeklyActivityState.js
src/utils/weeklyActivity.js
```

验证：

```text
test/towerClimbLimit.test.js
test/batchSettings.test.js
test/batchDailyFeatureUi.test.js
test/nativeBatchTasks.test.js
test/weeklyActivityState.test.js
test/weeklyActivityScheduler.test.js
test/weeklyActivitySchedulerServer.test.js
```

## 6.3 一键答题

- 每题必须等待服务器回包后才发送下一题，不能只发送本地队列然后判定成功。
- 软件层不限制每天答题轮数；只要游戏继续返回题目，就持续尝试到本周达到
  10 道或游戏返回 `3100080 今日答题次数已用完`。
- 游戏返回 `3100080` 时写入 `data/study-retry-state.json`，记录账号、
  当日实际次数、最高答对数和次日重试日期，当天后续触发不再发送
  `study_startgame`。
- 上海时间每天 `08:30` 自动扫描次日待补答账号；同一周内持续补答，周切换后
  旧记录不再进入队列。
- `GET /api/study-retry/status` 返回当前日期、周键、软件答题上限（当前已取消）、
  待补答账号和完整账号状态。
- 批量日常“一键答题”按钮改为调用 `POST /api/study/run`，由服务器执行并共享
  游戏次数与次日重试状态；不能再走旧的浏览器直连答题分支。
- 全部作答后重新读取 `role_getroleinfo`，以
  `role.study.maxCorrectNum >= 10` 且 `beginTime` 属于上海时区本周作为完成条件。
- 最高答对战果不足 10 道时返回 `success: false`、`deferred: true`，保留待继续状态。
- 中途连接关闭立即停止答题，不能静默丢弃后续答案，也不能继续领取完成奖励。
- 自动定时来源的失败或未完成答题允许在同任务中延时重试一次；只有任务全部
  子项都属于幂等安全任务时才启用，避免混合答题与招募、战斗等任务时重复消耗。
- 题库匹配不到答案时停止并记录题目，不再默认选择选项 `1`。
- 未匹配题目按标准化文本去重写入 `data/study-unmatched-questions.json`，
  记录出现次数、首次/最近出现时间、最近账号、任务和来源。
- `GET /api/study/unmatched-questions` 可直接读取待复核题目列表。
- 已经完成的周答题再次执行时直接跳过，不重复作答或领取奖励。
- 2026-12-08 已部署镜像
  `ghcr.io/l15035964899/xyzw-nas-all:d33ae33-study-review-20261208-r1`；
  容器 `healthy`、重启次数 `0`，无运行任务、手动租约或账号锁。

代码：

```text
render-backend/lib/nativeBatchTasks.js
render-backend/lib/taskRetry.js
src/stores/events/study.ts
src/stores/tokenStore.ts
src/components/cards/StudyChallengeCard.vue
src/utils/batch/tasksHangUp.js
render-backend/lib/studyRetryState.js
render-backend/lib/studyQuestionReview.js
```

验证：

```text
test/nativeBatchTasks.test.js
test/taskRetry.test.js
test/studyRetryState.test.js
test/studyRetrySchedulerServer.test.js
test/studyQuestionReview.test.js
```

### 6.4 积分奖励 `200020` 回读复核

日常或周常积分奖励返回 `200020` 时，不重发领奖请求。立即重新读取
`role_getroleinfo`：

- 对应 `dailyReward[rewardId]` 或 `weekReward[rewardId]` 已为 `true`：
  记录 warning，按成功继续，不增加失败或待继续数量。
- 回读后仍未领取：保留原始失败，继续计为失败和待继续。
- 回读失败或连接已变化：停止本次执行，等待下次重新读取服务器状态。

2026-12-11 已部署镜像
`ghcr.io/l15035964899/xyzw-nas-all:d33ae33-weekly-ui-20261211-r1`。
部署后容器 `healthy`、重启次数 `0`；12 个账号正常加载，15 个 Cron 启用，
没有运行任务、手动租约、推图会话或账号锁。

验证：

```text
test/dailyTaskRunner.test.js
```

## 6.5 咸王宝库下线

游戏已下线咸王宝库，浏览器和服务器不再提供宝库任务入口：

- 删除 `BossTower.vue` 和宝库 Tab，移除 `batchbaoku13`、`batchbaoku45` 的浏览器任务与服务器执行分支。
- 从服务器任务目录、任务分组、单次任务定义、前端/后端日志翻译中移除宝库。
- 历史定时配置仍可能保存旧任务键，因此后端保留隐藏墓碑定义；调度在获取账号锁和连接前识别 `retired`，记录 warning 并跳过。它们不出现在任何任务选择器，也不会发送 `bosstower_*` 游戏命令。
- 底层通用协议注册可保留作历史诊断，不属于可调度任务。

## 7. 可预期跳过

以下返回通常属于业务状态，不是系统故障：

```text
1000020  今日奖励已领取
12000116 今日免费奖励已领取
1400010  未购买月卡
3500020  没有可领取奖励
700020   已经领取过
2600040  梦境阵容已选择
1100010  本周限购已领取（对应场景）
400340   操作过快/服务端限频，应等待冷却而不是立即连续重试
```

是否降级必须结合任务上下文，不能全部全局忽略。

## 8. 日常结果状态

账号状态：

- `completed`：所有步骤完成
- `pending`：存在未完成或延期步骤
- `failed`：执行异常
- `stopped`：用户停止

服务器已领取但本地尚未领取的步骤仍需返回 pending，直到奖励确认领取。

## 9. 已知错误

| 错误 | 含义 | 处理 |
| --- | --- | --- |
| `400122` | 开箱数量/库存拒绝 | 保留任务待继续，不更换箱子规避 |
| `400010` | 物品不足 | 记录并保留 |
| `200020` | 临时服务器问题 | 日常/周常积分领奖后回读角色；已落账按成功，不重发领奖 |
| `200750` | 战斗版本无效 | 重新读取最新版本 |
| `12400160` | 尚未开始收集 | 先开始功法残卷 |
| `1100010` | 本周限购已领取 | 对应活动按 warning |

服务器推图已完成 raw-body、randomSeed 同步和 `200020` 未知结算处理；`200020` 不再计为真实败场。详见
[nas-auto-pushing.md](nas-auto-pushing.md)，
并已完成第 7918 关到第 7919 关的真实结算验证。

## 10. 验证

重点测试：

```text
test/dailyTaskRunner.test.js
test/dailyTaskState.test.js
test/nativeBatchTasks.test.js
test/renderBackendTasks.test.js
test/taskRetry.test.js
test/batchDailyRun.test.js
```

覆盖：

- 已完成任务不重复消耗
- 失败写操作不整账号重放
- 宝箱可见库存
- 钻石箱优先级
- 黑市不覆写配置
- 功法残卷延期
- 单业务错误不阻断其他任务
- 官方条件缺失只跳过对应动作
- 免费竞技场按服务器计数补差，计数不变时停止
- 宝库历史任务只安全跳过，不连接账号或发送游戏命令
