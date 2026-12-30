# 阵容助手完整对齐（浏览器参考实现）

本文记录阵容助手中“已保存阵容 → 应用”功能的实现方式，便于其他开发者理解、复用和排查问题。该实现直接复用页面现有的 `XyzwWebSocketClient`，不依赖额外后端服务。

## 1. 功能流程

1. 用户在阵容助手保存阵容时，除兼容展示字段外，同时保存完整的 `schemaVersion=1` 预设（`formation.heroes`、装备、鱼珠、科技、武器、宠物和皮肤）。
2. 点击已保存阵容的“应用”后，先读取当前账号完整角色状态，执行只读预览计划。
3. 根据培养包核心指纹做全局分配，生成最少 `hero_exchange` 互换序列，再依次对齐：
   `swaps → position → artifact → pearl → quenchFace → research → weapon → pet → skin`。
4. 同一阶段内依据成功回执连续写入，阶段结束后读回完整角色并重新规划；只有超时、断线或限流时先回读确认，不盲目重发非幂等命令。
5. 最终独立验收；失败时根据运行前快照自动恢复，并保留失败验收和回滚日志。

旧版保存的阵容如果没有 `formation`，会继续走原有本地兼容逻辑。重新保存一次即可升级为完整预设。

## 2. 浏览器兼容实现

核心模块位于 `src/utils/lineup/`：

| 文件 | 作用 |
| --- | --- |
| `lineupPolicy.js` | 红/橙淬炼锚点、匹配评分、全局子集 DP、最少互换计划 |
| `lineupSnapshot.js` | 预设/角色归一化、校验、状态指纹、独立验收、浏览器安全哈希 |
| `lineupPlanner.js` | 只读预览、站位/鱼灵/鱼珠/翻面/科技/武器/宠物/皮肤计划 |
| `lineupExecutor.js` | 阶段级执行、回执/回读、`200400` 冷却、验收与自动/手动恢复 |
| `lineupLogExport.js` | 切换日志摘要、凭据脱敏和 JSON 下载 |

这些模块不依赖 `node:crypto`：

- 运行 ID 优先使用 `globalThis.crypto.randomUUID()`，不可用时使用兼容 UUID 回退；
- 指纹与 `planHash` 使用确定性的纯 JS 哈希，仅用于状态一致性校验，不用于安全签名。

执行器通过适配器调用现有连接：

```js
const client = {
  sendWithPromise: (cmd, params, timeoutMs) =>
    tokenStore.sendMessageWithPromise(tokenId, cmd, params, timeoutMs),
};
```

`src/utils/xyzwWebSocket.js` 额外注册了 `hero_useskin`、`pet_load` 和 `equipment_changequench`。

## 3. 进度与耗时

应用时弹出进度窗口，显示：

- 当前阶段说明；
- 已执行动作数 / 总动作数；
- 进度条百分比；
- 已消耗时间（精确到 0.1 秒）；
- 失败原因和是否已自动恢复。

默认节奏：普通写命令 `160ms`、军团科技 `90ms`、阶段回读等待 `600ms`、科技每 `20` 条读回一次。遇到 `200400`、`400312`、`400340` 时按 10/20/40/60 秒冷却，写命令和角色读回共用冷却。

## 4. 保存切换日志

应用成功或失败后，进度窗口和“已保存的阵容”弹窗都会出现“保存日志 / 保存上次日志”按钮，下载格式为：

```text
xyzw-lineup-log-<roleId>-<runId>-<timestamp>.json
```

日志包含：

- 目标预设；
- 运行前状态与脱敏后的运行/最终状态；
- 只读计划、每一步动作、参数、耗时、重试和恢复标记；
- 失败验收差异、回滚结果；
- 命令间隔和限流计数摘要；
- 浏览器环境与执行器节奏参数。

导出前会递归移除 `token`、`tokenId`、`roleToken`、`accessToken`、`refreshToken`、`authorization`、`cookie`、`apiKey`、`sessId`、`sessionId`、`connId`、`password` 等凭据/会话字段。日志仍包含游戏阵容和装备状态，请只发送给可信的维护者。

## 5. 验证

```bash
npm run lint
npm test
npm run build
```

已覆盖：

- 完整阵容收敛与精确恢复；
- 超时但实际成功时不重复发送互换/翻面/科技；
- 写命令、角色读回、自动回滚和手动恢复中的 `200400` 冷却；
- 重复鱼珠技能与重复鱼珠技能快照恢复；
- 进程重建后的持久化恢复适配器；
- 浏览器模块不依赖 Node 加密库；
- 保存日志的凭据脱敏、耗时与限流摘要。

## 6. 当前边界

- 未实现清空宠物协议；
- 未直接写入 `trumpId`，只能通过培养包匹配间接满足；
- 不修改淬炼词条，只切换已有两面；
- 不包含自动重洗、自动升级和批量多账号；
- 前端缓存无法在页面刷新后保留上一次内存日志，需在关闭进度窗口前或同一页面会话内保存。
