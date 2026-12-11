# 周常礼包与日志设计文档

> 状态：招募周、宝箱周、江湖黑市周已实现并部署
> 交接同步：2026-12-05 CST
> 来源会话：“6.周常礼包领取优化”

部署验证：

- 功能实现提交：`4563d69`
- 当前统一部署镜像：`ghcr.io/l15035964899/xyzw-nas-all:d33ae33-nightmare-unattended-1e684d69-20261207-r2`
- 功能部署日期：2026-12-04。
- 线上按钮已改为“领取周常免费礼包”。
- `安安-0-101336362` 在线上识别为江湖黑市周，并分别识别江湖黑市、金砖商店两个免费礼包均已领取，没有重复发送领取请求。

## 1. 功能范围

该需求实际包含：

1. 主页“十殿礼包”免费礼包。
2. 周常限时商店免费礼包。
3. 相关错误码降级。
4. 日志显示月和日。

## 2. 十殿礼包

入口：

```text
游戏主页 → 十殿礼包
```

不是十殿试炼活动页。

只领取第一个可见“免费”礼包。实测命令：

```text
activity_claimrolluppack
{"id":17}
```

行为：

- 成功：记录十殿免费礼包领取完成。
- `12000116`、`1000020`、`700020`、`3500020`：今日已领取，按 info 跳过。
- `200020`：在本场景下记录 warning“可能已领取，未重试”。

`200020` 是通用临时异常，不能在其他任务中全局认定已领取。

## 3. 周常免费礼包

入口：

```text
限时活动 → 周活动 → 限时商店 → 获得
```

任务名称：

```text
领取周常免费礼包
```

任务先发送 `activity_get`，按当前活动列表中的限时商店活动 ID 判断周常类型。
活动类型 `4` 同时用于招募周和宝箱周，不能单独作为招募周判断条件。

服务器为怪异塔和面板提供的三周轮换状态属于独立运行态设计，见
[weekly-activity-scheduler.md](weekly-activity-scheduler.md)。该状态不能替代
周常礼包任务中的 `activity_get` 实时校验。

已抓取协议：

```text
// 招募周
activity_buystoregoods
{"activityId":6,"goodsIndex":0,"buyNum":1}

// 宝箱周
activity_buystoregoods
{"activityId":7,"goodsIndex":0,"buyNum":1}

// 江湖黑市周：江湖黑市
activity_buystoregoods
{"activityId":9,"goodsIndex":0,"buyNum":1}

// 江湖黑市周：金砖商店
activity_buystoregoods
{"activityId":5,"goodsIndex":0,"buyNum":1}
```

当前识别规则：

- `activityId = 6`：招募周。
- `activityId = 7`：宝箱周。
- `activityId = 9`：江湖黑市周，使用它作为黑市周识别标志。
- `activityId = 5`：金砖商店，只在 `activityId = 9` 同时存在时作为黑市周第二个免费礼包处理。
- 以上商店活动类型均为 `type = 4`，不能只靠类型区分。
- 读取 `myStoreInfo[activityId].complete[goodsIndex]`，值大于 `0` 表示本周已领取。
- 线上解码结果中的 `myStoreInfo`、`complete` 可能是 `Map`，前端和服务器后端均兼容 `Map` 与普通对象。

判定：

- 只对已抓包的活动 ID 发送购买请求。
- 未知周常不会猜测参数，也不会购买其他周商品。
- 只有当前活动未领取时才发送 `activity_buystoregoods`。
- 同一周存在多个免费礼包时逐个处理；已经领取的会跳过，不影响另一个未领取礼包。

宝箱周实测：

- 当前周为宝箱周，限时商店活动 ID 为 `7`。
- 免费礼包为 `goodsIndex = 0`，奖励为白玉 ×100、青铜宝箱 ×10。
- 领取后界面出现“恭喜获得”，商品状态变为 `1/1` 并显示已领取。
- `myStoreInfo` 中 `complete[0]` 变为 `1`。
- 本次未出现错误码。

`1100010`、`12000116`、`1000020`、`700020`、`7900023` 在该场景均按“可能已领取”处理并记录 warning。

江湖黑市周实测（2026-12-04）：

- `activityId = 9`，名称“江湖黑市”，类型 `4`。
- 江湖黑市免费礼包为 `goodsIndex = 0`，奖励金砖 ×500。
- `activityId = 5`，名称“金砖商店”，类型 `4`。
- 金砖商店 `goodsList` 共 6 项，只有索引 `0` 的“金砖回馈”价格为 `0`、限购 `1`，奖励金砖 ×200；索引 `1～5` 均为付费礼包。
- 领取后 `myStoreInfo[9].complete[0] = 1`、`myStoreInfo[5].complete[0] = 1`。
- 测试账号 `安安-0-101336362` 两项领取均成功。
- 如果活动列表只有 `activityId = 5` 而没有 `activityId = 9`，不得推断为黑市周。

## 4. 当前任务

线上配置：

| 名称 | Cron | 内容 | 账号 |
| --- | --- | --- | --- |
| 周常 | `30 0 * * MON` | 包含 `activity_claimrolluppack` | 12 |
| 周常免费礼包 | `01 12 * * FRI` | 包含 `activity_buystoregoods` | 12 |

任务配置可能变化，执行前调用 `/api/tasks` 重新确认。

## 5. 代码位置

```text
src/utils/xyzwWebSocket.js
render-backend/lib/gameClient.js
src/utils/batch/constants.js
src/utils/batch/tasksStore.js
render-backend/lib/nativeBatchTasks.js
src/views/BatchDailyTasks.vue
src/utils/serverTaskLog.js
render-backend/lib/taskLogDescriptions.js
src/utils/batch/logUtils.js
test/nativeBatchTasks.test.js
test/logTime.test.js
```

## 6. 日志时间

格式：

```text
MM-DD HH:mm:ss
```

覆盖：

- 浏览器本页日志
- 服务器日志
- 每日任务日志

旧日志如果只保存 `HH:mm:ss`，没有原始日期，只能用格式化当天补齐月日。
需要精确跨天历史时应读取 `created_at`。

## 7. 未完成事项

### `1100010` 范围

当前在招募周任务和日志文案中降为 warning，但通用命令异常路径没有全局降级。
需确认用户是否要求所有任务统一按 warning 处理。

## 8. 验证重点

- 未抓包或未识别的周常不得误买其他周商品。
- 已领取时不重复发送购买请求。
- `200020` 只允许在十殿礼包场景按“可能已领取”处理。
- 日志日期不能因为本地时区产生偏差。
