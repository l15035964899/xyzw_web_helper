# 后续功能路线

> 状态：近期功能已实现并部署，剩余待优化事项继续记录
> 本文件记录已实现功能摘要、已知问题和后续方向

## 0. PR 评估记录

### PR #433：怪异塔聚合任务

链接：https://github.com/w1249178256/xyzw_web_helper/pull/433

状态：已实现、提交并部署（`8e8b6d6`）。

采用内容：

- 新增“一键怪异塔领取+使用+合成”。
- 先领取免费道具，再循环使用钥匙。
- 棋盘满或开箱失败时，先合成腾位，再继续使用。
- 每轮都尝试领取累计消耗奖励，避免多轮消耗后漏领。
- 每次重新读取剩余钥匙和累计消耗，避免使用本地旧值。
- 连续 3 轮“没有成功使用且合成无进展”才停止。
- 外层最多 50 轮，防止死循环。
- `12300040` 棋盘满按可恢复状态处理。
- `200160` 模块未开启按账号 warning 跳过，不再重试三次。
- `batchMergeItems` 区分读取失败、真实合成和无物品可合。
- 保留原有“领取免费道具 / 使用道具 / 合成”三个独立按钮。

本项目接入范围：

- 浏览器按钮与任务分组。
- NAS 原生任务目录与执行器。
- 聚合任务日志中文名。
- 棋盘满续用和模块未开启测试。

### PR #439：日常接口与宝库清理

链接：https://github.com/w1249178256/xyzw_web_helper/pull/439

状态：仅评估，未整体合并。

#### 值得采用

1. **竞技场免费次数**
   - PR 使用官方统计键 `area:arena:last`。
   - 根据今日已使用次数动态计算剩余免费次数。
   - 能处理“每日任务 13 已领奖，但免费次数尚未打满”的情况。
   - 建议保留本项目现有的稳健目标选择逻辑，只替换次数计算和循环条件。

2. **移除已下线宝库**
   - 删除 `BossTower.vue`。
   - 删除 `batchbaoku13`、`batchbaoku45`。
   - 删除宝库 Tab、活动开放判定、事件监听和任务映射。
   - 本项目当前仍保留这些代码，可作为后续清理候选。
   - 执行前需要确认用户不再需要旧宝库入口，并检查现有 NAS 任务是否引用。

3. **官方配置版本回退**
   - PR 指出 `dataBundleVer` 是 Cocos bundle 哈希，不能直接当作旧版 CDN 数据目录版本。
   - PR 改为先读 `/data/version.json`。
   - 2026-11-26 实测该接口存在，当前返回 `{"version":"da6870e190"}`。
   - 本项目当前已经使用 Cocos manifest 解析 `DailyTaskConf`，并保留旧配置回退，不能直接用 PR 版本覆盖。
   - 可考虑把 `/data/version.json` 作为第三层兼容回退，而不是替换现有主路径。

#### 不建议直接使用

- PR 基于较早版本，`BatchDailyTasks.vue` 会回退当前已有的分页、日志、NAS 调度和十殿 UI。
- 竞技场的 `roleList[0].roleId` 解析比本项目 `pickArenaTargetId` 更脆弱。
- 不能整 PR cherry-pick，应按功能重新实现。

#### 推荐优先级

1. 先验证并接入 `area:arena:last` 免费次数修复。
2. 再检查并移除宝库残留。
3. 最后评估 `data/version.json` 是否作为当前配置加载的额外回退。

## 1. 抢符咒改为可选层

状态：已实现并部署（2026-11-27）。

已确认规则：

- 选择按每个定时任务独立保存，不与其他抢符任务共享。
- 只处理任务勾选的第 1～6 层。
- 每层目标数量可选；留空按 1 张处理，范围 1～50。
- 未选层不购买、不记录未抢到警告。
- 已拥有、爱心不足、商店库存不足规则继续保留。
- 同一层目标大于 1 时逐张购买，直到达到目标或遇到库存/爱心限制。
- 旧任务没有任务级配置时，兼容原默认规则。

任务配置模型：

```text
options.charmLayers  = [2, 5, 6]
options.charmTargets = { 2: 1, 5: 2, 6: 1 }
```

代码入口：

```text
render-backend/lib/nightmareSettings.js
render-backend/lib/nightmareRunner.js
src/utils/nightmare.js
src/components/Nightmare/NightmareConfigModal.vue
render-backend/lib/nativeBatchTasks.js
test/nightmare.test.js
```

## 2. 竞技场清票

状态：已实现并部署（2026-11-27）。

已确认规则：

- 批量日常增加“竞技场清票”按钮和次数输入框。
- NAS 定时任务增加独立“竞技场清票”选项。
- 每次最多执行 100 次，目标次数也限制为 1～100。
- 实际次数取 `min(目标次数, 当前咸神门票, 100)`。
- 无论战斗胜利、失败或单场异常都继续下一场。
- 连接级错误和用户停止请求仍会中止，避免无效空转。
- 结束后恢复执行前的竞技场阵容。
- 记录每账号目标次数、计划次数、实际发起次数、异常次数和剩余门票。
- 竞技场开放时间为上海时间 `06:00-22:00`。
- NAS 任务在非开放时间连接账号前直接记录日志并正常结束。
- 批量日常执行前同样校验时间，非开放时间记录日志后结束。
- 任务执行中到达 `22:00` 时提前停止，并照常恢复竞技场阵容。
- 非开放时间跳过视为正常业务状态，不触发失败重试。

与旧任务的区别：

- `batcharenafight` 固定最多 3 次。
- `batchTopUpArena` 按月度进度补齐。
- `batchArenaClearTickets` 按门票和目标次数清票。

代码入口：

```text
src/views/BatchDailyTasks.vue
src/utils/batch/constants.js
src/utils/batch/tasksArena.js
render-backend/lib/nativeBatchTasks.js
render-backend/lib/taskLogDescriptions.js
src/utils/serverTaskLog.js
test/nativeBatchTasks.test.js
```

## 3. 周常轮换补全

已完成：

- 招募周。

待完成：

- 宝箱周限时商店。
- 江湖黑市周限时商店。

需要实机抓取：

- 活动 ID、type。
- 商品索引和数量。
- 是否免费。
- 已领取状态字段。
- 错误码。

见
[weekly-gifts-and-logs.md](weekly-gifts-and-logs.md)。

## 4. 三套十殿共享主力

状态：已实现并部署（2026-11-27），待真实多队跨周演练。

已实现规则：

- 同一队伍内禁止重复账号。
- 不同队伍允许所有成员重复，包括主力、队长和普通成员。
- 自动十殿固定为周日 `23:50`，按配置顺序执行全部启用队伍。
- 第一支实际执行队伍强制跨周。
- 跨周队伍必须两两成员完全不重复，并并行执行。
- 与任一跨周队伍重复时，后续队伍跨周关闭并置灰。
- 关闭状态的队伍同样执行跨周冲突校验，不能靠先关闭队伍绕过限制。
- 跨周队伍全部完成后，未跨周队伍按配置顺序执行。
- 每队使用自己的挑战次数，次数用完后继续后续队伍。
- 全部队伍结束后统一恢复账号竞技场阵容。
- 序列期间暂停所有 NAS 定时任务；重复触发只补跑一次。
- 定时任务列表禁止手动执行自动十殿。
- 十殿配置页的单队立即执行忽略时间与跨周。
- 解散无法确认时保持全局等待，手动清理成功后解除。

最终竞技场恢复目标为账号自己的竞技场阵容，不采用任何一队的十殿成员预设。

相关代码：

```text
src/utils/nightmare.js
src/components/Nightmare/NightmareConfigModal.vue
render-backend/lib/nightmareSettings.js
render-backend/lib/nightmareSequenceGate.js
render-backend/lib/nightmareSequenceState.js
render-backend/server.js
test/nightmare.test.js
test/nightmareUi.test.js
```

## 5. NAS 原生自动推关

状态：已实现、提交并部署（2026-11-27），单账号在线运行通过。

已实现能力：

- 改造现有“主线推关”页面，保留浏览器 / NAS 切换，默认 NAS。
- NAS 持有账号连接后，关闭浏览器或路由离开页面不会停止推图。
- 最大并发 `1～5`，默认 `5`；账号数超过并发数时按账号轮转分片，避免只推第一个账号。
- 自动任务等待任一推图账号时，整个会话在当前战斗结算后暂停、断开并释放全部账号锁；任务结束后自动恢复。
- 手动停止立即强制断开并释放锁，不等待当前战斗结束。
- 被顶号后按会话配置的 `0～120` 分钟延迟无限重登，并累计顶号次数。
- 每个 100 关自动升级挂机默认开启，可按会话关闭。
- 火把只允许用户手动选择类型、数量并点击使用，推图循环不会自动消耗。
- `fight_level` 超时后先读取真实关卡确认结果，禁止盲目重复发送结算。
- `pushing-runs.json` 持久化会话，NAS 容器重启后自动恢复未停止会话。
- SIGTERM/SIGINT 退出前强制保存推图状态。
- 页面轮询 NAS 状态和权威任务日志；卸载页面只清理浏览器定时器，不停止 NAS 会话。
- 同一账号在 NAS 推图期间禁止再从浏览器模式启动。

后端入口：

```text
render-backend/lib/pushState.js
render-backend/lib/pushRunner.js
render-backend/lib/pushSessionManager.js
render-backend/server.js
```

前端入口：

```text
src/views/PushingLevels.vue
src/api/pushing.js
```

接口：

```text
POST /api/pushing/runs
GET  /api/pushing/status
GET  /api/pushing/runs/:id
POST /api/pushing/runs/:id/stop
POST /api/pushing/runs/:id/use-torch
```

完整规则见 [nas-auto-pushing.md](nas-auto-pushing.md)。

## 6. 主线推关进度条显示

状态：已修复、已部署并通过真实会话验证（2026-11-30）。

修复前现象：

- NAS 推图状态卡能显示“战斗剩余 Ns”，但进度条一直为空。
- 浏览器模式进度条逻辑正常，问题只在 NAS 状态卡的数据模型。

根因：

- 前端 NAS 卡片把接口返回的 `account.battleTime` 同时赋给 `countdown` 和 `totalTime`。
- 服务端每次轮询只保存当前剩余时间，没有单独保存本场初始时长或预计结束时间。
- `progressPercent = 1 - countdown / totalTime` 因此长期接近 `0`。

本次实现：

1. `pushState.js` 新增并持久化 `battleDurationSeconds`。
2. `PushRunner` 在每场战斗开始时把 `fight_calcleveltime` 返回的预计时长写入 `battleDurationSeconds`。
3. 状态 API 同时返回本场总时长 `battleDurationSeconds` 和当前剩余时长 `battleTime`。
4. 前端使用 `battleDurationSeconds` 作为分母、`battleTime` 作为剩余时间计算百分比。
5. 旧状态缺少 `battleDurationSeconds` 时回退到 `battleTime`，保持兼容。
6. 增加状态归一化、Runner 和前端映射测试。

部署镜像：

```text
ghcr.io/l15035964899/xyzw-nas-all:7dbcc8e-progress-20261130-r1
```

真实验证：

- 测试会话开始时本场总时长为 56 秒。
- 第一次采样剩余 50 秒，进度 10.71%。
- 10 秒后剩余 40 秒，进度 28.57%。
- 百分比随 `battleTime` 递减持续增长，测试会话随后手动停止。

## 7. NAS 推图 `200020` 结算异常

状态：已修复并通过真实关卡验证（2026-11-30）。

现场时间线：

```text
18:18:26 开始第 7915 关，预计 434 秒
18:25:40 fight_level 返回 [200020] 出了点小问题
18:25:44 再次开始第 7915 关，预计 448 秒
18:33:12 fight_level 再次返回 [200020]
18:33:15 第三次开始第 7915 关，预计 455 秒
```

修复前错误处理：

1. `GameClient` 把协议错误码 `200020` 转成带 `code=200020` 的异常。
2. `PushRunner._settleBattle` 只把连接错误和 `200750` 当作“结算结果未知”。
3. `200020` 不命中上述分支，因此进入 `_recordLoss`。
4. 日志被写成“战斗失败”，`losses` 和连续失败次数增加。
5. 默认重试上限接近无限，等待 3 秒后重新打同一关。

浏览器与 NAS 协议差异：

- 浏览器 `CommandRegistry` 对 `fight_level` 单独注册为 `rawBody: true`。
- 因此浏览器发送 `fight_level` 时，请求体是普通对象 `{ battleVersion }`。
- NAS `GameClient` 修复前没有 raw-body 命令集合，所有命令都统一走 `bon.encode`，`fight_level` 请求体变成 BON 字节。
- 浏览器推图功能首次实现提交 `5846f71` 时，专门为 `fight_level` 增加了 rawBody 参数；这是该命令独有的协议处理，强指向 NAS 请求体格式不一致。
- NAS 心跳请求体是 `undefined`，浏览器是 `{}`；这是次要差异，需一并对齐验证。
- 浏览器在每次收到 `role_getroleinfo` 后都会从 `last:login:time` 计算并发送 `system_custom(randomSeed)`；NAS 修复前没有同步这个随机种子。
- 浏览器启动阶段还会额外发送一次 `fight_level` 用于读取 BOSS，NAS 没有这一步；该差异优先级低于请求体编码，但真实报文抓包时应一起确认。

判断：

- 浏览器正常、NAS 固定在同一关结算时返回 `200020`，且差异恰好落在 `fight_level` 请求体格式上。
- 因此首要根因候选是 NAS 对 `fight_level` 错误地做了 BON 编码，不是关卡战力或倒计时。
- 在抓取并对比两端实际发送报文前，结论保留为“高概率根因”，但应优先按 raw-body 对齐修复。
- 第一次只修复 raw-body 后，实机仍在约 5 分钟战斗结束时返回 `200020`，说明还存在第二个会话差异；随后定位到缺失的 randomSeed 同步。
- 补上 randomSeed 后第二次实机仍返回 `200020`；随后发现浏览器在启动阶段还会执行一次 `fight_startlevel → role_getroleinfo → fight_level` 探测，NAS 缺少该动作。

结论：

- 当前日志中的“战斗失败”不是服务器明确判定胜负，而是结算接口返回临时业务异常。
- 没有读取 `role_getroleinfo` 确认真实关卡，存在误记败场和重复开始战斗的风险。
- 每次重打约 7 分钟，错误分类不准确会让界面显示长期“连续失败”。

本次已实施：

1. 为 NAS `GameClient` 增加 raw-body 命令集合，先让 `fight_level` 与浏览器编码完全一致。
2. 心跳 body 从 `undefined` 对齐为 `{}`。
3. 只有 `fight_level` 明确返回 `success=false` / `isWin=false` 时记为真实失败。
4. `200020` 进入 `settlement-unknown` 核对，不再记为真实战斗失败。
5. 不重复发送 `fight_level`；等待 2～5 秒后读取 `role_getroleinfo`。
6. 关卡推进则按胜利处理；关卡未变则继续有限次核对。
7. 连续无法确认时暂停账号，不自动重新开战。
8. `200020` 计入 `consecutiveErrors`，不能计入 `losses` 和真实连续败场。
9. 增加协议测试，断言 `fight_level` 使用 raw body，其他命令仍使用 BON。
10. 增加结算测试，覆盖 `fight_level -> 200020 -> 关卡推进/未变`。
11. 为 NAS `GameClient` / `PushRunner` 增加 `randomSeed` 计算和同步。
12. 在获取战斗版本后重新读取角色并执行一次 `fight_level` 启动探测，严格对齐浏览器启动序列。

部署镜像：

```text
ghcr.io/l15035964899/xyzw-nas-all:7dbcc8e-nas-200020-20261130-r4
```

真实验证结果：

- 测试账号：`安～-0-105554675`。
- 第 7918 关正常完成，日志记录“胜利，当前关卡 7919”。
- 未出现 `200020`，未增加败场或连续异常计数。
- 为节省下一场时间，验证完成后手动停止会话。

### 7.1 `{nextTime, currLevel}` 同关卡响应

r5 部署后再次出现“结算响应结构无法识别”，实际报文为：

```json
{
  "nextTime": "...",
  "currLevel": "..."
}
```

现场证据：

- 第 7920 关等待完整预计时间后返回上述两个字段。
- 随后三次 `role_getroleinfo` 均读取到关卡仍为 7920。
- 因此这不是请求失败或 `200020`，而是服务器用关卡未变化表达的挑战失败。
- 修复前只处理 `currLevel > 战前关卡`，没有处理 `currLevel == 战前关卡`，最终误进入三次未知核对并暂停。

r6 修复规则：

1. `currLevel > 战前关卡`：判定胜利。
2. `currLevel == 战前关卡`：判定真实失败，败场和连续失败数增加。
3. 失败后按配置的重试次数和间隔继续挑战。
4. 只有响应缺少 `success`、`isWin` 和有效关卡信息时，才进入结算未知核对。
5. 未知响应日志补充 `currLevel`、`nextTime`、`success`、`isWin` 等安全标量值，不输出凭据。

部署镜像：

```text
ghcr.io/l15035964899/xyzw-nas-all:7dbcc8e-settlement-20261130-r1
```

验证结果：

- 新增同关卡响应测试，确认记录一次失败、状态回到 `idle`，不进入结算未知核对。
- 部署容器内直接执行 `{nextTime, currLevel: 7920}`：`losses=1`、`retries=1`、`consecutiveErrors=0`。
- Web/服务端 371 项测试全部通过。

### 7.2 无人值守错误恢复

状态：已实现并部署（2026-11-30）。

目标：

- 普通异常不再将会话或账号永久置为 `paused`。
- 错误发生后自动释放账号锁、退避、重连并从真实关卡继续。
- 达到配置的连败上限时结束当前轮次并自动开始下一轮。

实现：

1. 新增账号状态 `waiting-recovery` 和持久化字段 `recoveryAttempts`、`recoveryAt`。
2. 首次恢复等待 30 秒，后续按 60、120、240、300 秒退避，最长 5 分钟。
3. 结算未知、连接失败、计算失败、Token/BIN 刷新失败、身份校验失败和调度异常统一进入自动恢复。
4. 恢复时重新刷新 Token、建立新连接、校验角色并读取真实关卡，不重放未知结算。
5. 达到 `maxRetries` 后清零本轮连败并进入恢复，不再终止会话。
6. 容器重启时保留 `waiting-recovery/recoveryAt`；旧错误型 `paused` 在自动继续开启时迁移为 `queued`。
7. 页面显示“等待自动恢复”，连败提示改为达到上限后自动恢复。

验证：

- 临时计算错误自动重连后恢复，会话保持 `running`。
- `200020` 未知结算自动恢复，不重复发送 `fight_level`。
- 达到连败上限后自动开始新一轮。
- 容器恢复时旧 `paused` 账号自动重新进入工作队列。
- 部署后真实旧会话自动从第 7924 关恢复并推进到第 7925 关，无需人工重新启动。
- Web/服务端 375 项测试通过。

部署镜像：

```text
ghcr.io/l15035964899/xyzw-nas-all:7dbcc8e-unattended-20261130-r1
```

后续仍需：

- 长时间连续推图的稳定性观察。
- 评估其他未知业务码是否也应统一进入结算未知，而不是真实败场。

## 8. 运行状态持久化

当前跨周十殿状态已写入 `nightmare-runs.json`，NAS 推图会话已写入
`pushing-runs.json`，两者都会在容器启动后检查并恢复。

仍需补强：

- 持久化维护等待。
- 持久化手动租约。
- 对普通定时任务尚在内存中的队列和执行状态做恢复设计。

## 9. 事务与备份

当前 NAS 本地 JSON/JSONL 是权威数据。

后续建议：

- 定期备份 `data/`。
- 对写文件进行原子替换和校验。
- 为账号、任务、设置和日志提供恢复演练。

## 10. 镜像可追溯

当前镜像可能只存在于构建机和 NAS 本地。

后续建议：

- 推送不可变镜像到用户可控制的 GHCR。
- 记录源码 commit、构建时间和镜像 digest。
- NAS 部署只引用已验证镜像。

当前部署镜像：

```text
ghcr.io/l15035964899/xyzw-nas-all:05b2ab6-nas-pushing-20261127-r1
```

该镜像由提交前的同一工作区构建，功能内容对应 `1fb7ca6` 和 `792bcfc`。
