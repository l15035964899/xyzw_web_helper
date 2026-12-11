# 月赛助威奖励领取

> 状态：已实现、部署并完成测试账号领取验证
> 交接同步：2026-12-05 CST
> 部署镜像：`ghcr.io/l15035964899/xyzw-nas-all:d33ae33-nightmare-unattended-1e684d69-20261207-r2`
> 目标：批量领取上期月赛助威达到名次后尚未领取的助威奖励
> 抓包账号：`安～-0-105554675`

## 1. 游戏流程

游戏入口：

1. 月赛助威页面进入“我的助威”。
2. 页面显示上期俱乐部、助威次数、名次和“助威奖励”。
3. 有未领取奖励时点击奖励图标领取。

截图中的奖励为助威币 ×100，物品 ID 为 `2101`。

## 2. 抓包协议

### 2.1 查询我的月赛助威

```text
warguess_getguessinfo({})
```

响应中的关键字段：

```text
guessLegionList[]:
  id          俱乐部 ID
  name        俱乐部名称
  guessId     本期助威记录 ID
  guessNum    助威次数
  state       奖励状态
  matchRank   本俱乐部名次
  canClaimedReward[] 奖励配置
  claimedTime 领取时间
```

实测状态：

- `state = 2`：奖励可领取。
- `state = 3`：奖励已领取。
- 领取完成后 `canClaimedReward` 仍可能返回原奖励配置，不能据此判断是否已领取。

### 2.2 领取奖励

```text
warguess_guessclaim({
  guessId: 1795929946,
  legionId: 326051
})
```

实测响应：

```json
{
  "reward": [
    {
      "type": 3,
      "itemId": 2101,
      "value": 100,
      "ext": 0
    }
  ]
}
```

领取后重新查询：

```text
state: 2 -> 3
guessId 保持不变
canClaimedReward 仍可能保留
```

2026-12-05 使用账号 `105554675` 实测领取成功：

- 领取响应返回助威币 ×100。
- `syncresp` 将助威币 `2101` 数量增加 100。
- 再查询时状态由 `2` 变为 `3`。
- 服务器任务再次执行时返回“当前没有待领取的月赛助威奖励”，没有重复发写命令。

## 3. 实现规则

- 每个账号先查询 `warguess_getguessinfo`。
- 只处理同时具备 `state=2`、有效 `guessId` 和有效俱乐部 ID 的条目。
- 同一 `guessId` 只发送一次领取请求。
- 每项领取后统一重新查询，并以最新 `state` 决定是否完成。
- 没有可领取条目时不发送写命令。
- 领取后仍有 `state=2` 时记录 warning，不盲目立即重放。
- 已领取错误码按“可能已领取”处理，最终仍以重新查询状态为准。
- 不使用 `warguess_getguesscoinreward`；该命令领取的是助威前拍手器，不是月赛奖励。

## 4. 页面与批量任务

- “月赛助威”弹窗新增“领取月赛奖励”按钮，对当前选择的全部账号执行。
- 即使当前不在助威开放时间，仍可以打开弹窗领取上期奖励；助威按钮本身继续按赛程门禁。
- 定时任务目录新增：

```text
warGuessClaimRewards
月赛助威领奖
```

该任务没有固定时间，用户可以自行选择每天时间或 Cron，并与其他日常任务混合。

## 5. 代码位置

```text
src/utils/warGuessRewards.js
src/utils/batch/tasksHangUp.js
src/utils/batch/constants.js
src/utils/xyzwWebSocket.js
src/views/BatchDailyTasks.vue
render-backend/lib/gameClient.js
render-backend/lib/nativeBatchTasks.js
render-backend/lib/taskLogDescriptions.js
```

## 6. 验证

测试：

```text
test/warGuessRewards.test.js
test/nativeBatchTasks.test.js
test/batchDailyFeatureUi.test.js
```

覆盖：

- 只选 `state=2`。
- 同周期去重。
- 精确传递 `guessId` 和 `legionId`。
- 领取后二次查询。
- 无可领取内容时不发送写命令。
- 浏览器与服务器端响应映射。
- 页面按钮与定时任务目录。

部署验证：

- Web/服务端全量测试 456 项通过。
- 桌面端测试 18 项通过。
- ESLint、Prettier、生产构建和 NAS 镜像健康检查通过。
