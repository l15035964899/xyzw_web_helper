# 十殿自动寻宝

> 状态：已实现，2026-12-28 优化分队即时抽奖、全局冷却和手动抽奖入口
> 交接同步：2026-12-28 CST
> 目标：十殿挑战结束后领取本周铃铛，用完免费寻宝次数并领取每 5 次额外机会
> 测试账号：`摸ゆ_德凯撒-0-257709231`
> 关联功能：[auto-nightmare.md](auto-nightmare.md)

## 1. 页面流程

游戏入口：

1. 进入十殿试炼，点击左侧“罗盘”。
2. 混沌罗盘上的每个铃铛代表一次本周免费寻宝机会。
3. 点击任意未领取铃铛会一次领取本周全部已通关层奖励。
4. 点击“翻转”进入罗盘背面“前往寻宝”。
5. 点击“寻宝觅珍”消耗一次寻宝机会。
6. 每累计 5 次寻宝，可领取一次额外寻宝机会。

正常完整通关 8 层会获得 8 次基础寻宝机会。额外机会进度不是逐周清零，
由 `bookScore - turnRewardTime` 计算；达到 5 后领取，领取后
`turnRewardTime` 增加 5。

## 2. 实机抓包协议

### 2.1 查询状态

```text
nightmare_getroleinfo({ roleId })
```

关键响应字段：

```text
weekAward.maxLevel
weekAward.levelReward
weekAward.turntableCnt
weekAward.turntableLeftCnt
weekAward.turntableReward
nightMareData.roleId
nightMareData.bookScore
nightMareData.turnRewardTime
```

说明：

- `levelReward` 是本周已领取的 1～8 层铃铛映射。
- `maxLevel - levelReward.size` 是当前可领取铃铛数量。
- `turntableLeftCnt` 是当前可用免费寻宝次数。
- `turntableCnt` 是当前周罗盘统计值。
- `turntableReward` 是本周已经抽到的奖励映射。
- 每 5 次奖励进度为 `bookScore - turnRewardTime`。

### 2.2 一次领取全部铃铛

```text
nightmare_claimweekreward({})
```

实机响应：

```json
{
  "reward": [{ "type": 3, "itemId": 1037, "value": 5 }],
  "rewardLevelList": [1, 2, 3, 4, 5, 6, 7, 8],
  "weekAward": {
    "maxLevel": 8,
    "levelReward": {
      "1": 1796307252,
      "2": 1796307252,
      "3": 1796307252,
      "4": 1796307252,
      "5": 1796307252,
      "6": 1796307252,
      "7": 1796307252,
      "8": 1796307252
    },
    "turntableLeftCnt": 8
  }
}
```

实机确认一次命令会领取全部已通关铃铛，不需要逐个铃铛发送请求。

### 2.3 单次寻宝

```text
nightmare_clickturntable({})
```

实机响应：

```json
{
  "reward": [{ "type": 3, "itemId": 1023, "value": 5 }],
  "confIdList": [1],
  "weekAward": {
    "turntableReward": {
      "1": [{ "type": 3, "itemId": 1023, "value": 5 }]
    },
    "turntableLeftCnt": 7
  },
  "nightMare": {
    "bookScore": 10
  }
}
```

- 每次请求只消耗一次机会。
- `confIdList` 对应本次抽中的罗盘奖励配置索引。
- `reward` 是实际发放奖励。
- 响应同步返回最新 `weekAward.turntableLeftCnt` 和 `bookScore`。

### 2.4 领取每 5 次奖励机会

```text
nightmare_claimturnrewardtimes({})
```

实机确认领取后：

```text
turntableLeftCnt + 1
turnRewardTime + 5
```

本次测试从 5 次进度 `5/5` 领取后，`turnRewardTime` 从 5 变为 10，
剩余寻宝次数同步增加 1。

## 3. 自动执行状态机

实现位于：

```text
render-backend/lib/nightmareLottery.js
```

流程：

1. 调用 `nightmare_getroleinfo` 读取当前周状态并校验真实角色。
2. `levelReward` 未满 `maxLevel` 时调用一次 `nightmare_claimweekreward`。
3. 当前 `bookScore - turnRewardTime >= 5` 时领取额外机会。
4. `turntableLeftCnt > 0` 时逐次调用 `nightmare_clickturntable`。
5. 每次寻宝后重新判断 5 次奖励进度。
6. 达到 `maxDraws` 安全上限后停止。
7. 最后重新查询状态，确认剩余次数、寻宝进度和新增奖励。

安全规则：

- 只使用铃铛提供的免费次数，不购买付费次数。
- 周奖励已经全部领取时不会重复调用领取命令。
- 每次寻宝只发送一次。
- 抽奖结果超时或未知时先重新查询 `bookScore` 和 `turntableLeftCnt`；
  已消耗则继续，未消耗则停止，不盲目重发。
- `400312`、`400340` 属于服务器限流，不视为最终失败，也不再用固定 15 秒高频探测。命中限流后立即熔断本批后续账号的即时请求并保存冷却截止时间；首次冷却 5 分钟，后续按 10 分钟上限退避，连续三次长冷却仍失败则保留账号状态供下次补跑。
- 补跑只处理尚未完成的账号，并重新读取角色状态；已领取的铃铛和已消耗的寻宝次数不会重复处理。
- 同一批账号之间额外间隔 15 秒，单次寻宝之间仍保留 1.2 秒间隔，降低连续抽奖触发限流的概率。
- 普通临时连接错误仍按短退避处理，不与服务器限流共用固定等待时间。
- 角色 ID 不一致时立即停止。
- 单账号失败不影响其他十殿成员。

## 4. 触发方式

### 4.1 十殿挑战结束后自动执行

十殿配置新增“十殿寻宝”选项，默认开启：

```json
{
  "lottery": {
    "enabled": true,
    "maxDraws": 100
  }
}
```

- 任意一支启用队伍成功通关 1～8 层后，立即对该队尚未完成的成员执行首轮寻宝；不再等三支队伍全部结束才集中抽奖。
- 自动十殿序列和手动逐队入口共用上海周一划分的周批次状态，按账号持久化 `completed / rate-limited / failed` 和下一可重试冷却时间。
- 共享账号若已在先完成的队伍抽完，后续队伍直接跳过，不再重复发送读取或抽奖命令。
- 首轮即时寻宝遇到限流会打开全局熔断：后续先完成的队伍不继续探测，只记录待补抽；所有挑战和星级挑战结束后，以同一账号状态做统一补跑。
- 同一周批次成功完成且没有寻宝错误时不再重复执行；有限流或失败记录时，后续触发只读取未成功账号并补跑剩余免费次数。
- 使用当前账号锁，不绕过账号互斥。
- 即时寻宝失败不会回滚已经成功的十殿挑战。

### 4.3 批量日常手动入口

“批量日常 → 十殿”新增两个独立按钮，只处理当前选中的账号：

- `十殿抽奖`：调用 `POST /api/nightmare/lottery`，领取这些账号本周已通关铃铛并抽完免费十殿寻宝次数；即使自动寻宝开关关闭，手动入口仍可显式执行。
- `星级挑战抽奖`：调用 `POST /api/nightmare/star-lottery`，只清空账号当前已持有的铜/银/金星章，不发起星级挑战、不领取里程碑。完整星级挑战仍使用副本页原有按钮。

手动十殿抽奖复用同一账号顺序节流和 5/10 分钟限流退避；两个入口都会进入服务器任务日志，并受账号锁保护。

### 4.2 独立定时任务

定时任务目录新增：

```text
nightmareAutoLottery
```

名称：

```text
十殿领取铃铛并自动寻宝
```

可用于手动触发、混在其他日常任务中，或独立配置 Cron。即使“挑战结束后自动执行”
关闭，显式选择该任务仍会执行。

## 5. 代码位置

```text
render-backend/lib/nightmareLottery.js
render-backend/lib/nightmareSettings.js
render-backend/lib/nativeBatchTasks.js
render-backend/server.js
render-backend/lib/gameClient.js
src/utils/nightmare.js
src/components/Nightmare/NightmareConfigModal.vue
src/views/BatchDailyTasks.vue
render-backend/lib/nightmareWeeklyBatch.js
```

测试：

```text
test/nightmareLottery.test.js
test/nightmare.test.js
test/nightmareUi.test.js
test/nightmareSequenceServer.test.js
test/nativeBatchTasks.test.js
```

## 6. 实机验证结果

测试账号 `257709231` 执行结果：

1. `nightmare_claimweekreward` 一次领取 8 个铃铛，寻宝次数变为 8。
2. `nightmare_clickturntable` 成功消耗一次并返回奖励与 `confIdList`。
3. 寻宝后 `bookScore` 从 9 增加到 10，形成 5 次奖励进度。
4. `nightmare_claimturnrewardtimes` 成功增加一次机会，`turnRewardTime` 从 5 增加到 10。

## 7. 验收条件

- 已领取铃铛不会重复领取。
- 8 个铃铛可以通过一个命令全部领取。
- 每次寻宝只消耗一次 `turntableLeftCnt`。
- 每 5 次奖励只领取一次，领取后增加一次机会。
- 没有免费次数时停止，不购买付费次数。
- 结果未知时先重查，不重复消耗。
- 所有日志不输出 Token、BIN、`roleToken`、`sessId` 或 `connId`。
- 首支成功队伍完成后即可开始该队寻宝，已成功账号不会在后续队伍或补跑中重复请求。
- 限流后不再按 15 秒重试，冷却状态跨任务重载保留，下一次只补未完成账号。
