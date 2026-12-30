# 服务器批量调度与任务运行设计

> 状态：已实现
> 交接同步：2026-12-05 CST
> 目标：浏览器关闭后，账号任务仍由服务器持续运行

## 1. 运行架构

单容器 `xyzw-nas-all`：

- Express 前端和 API
- Node 游戏 WebSocket
- 服务器 Cron
- 账号队列和租约
- 任务日志
- 十殿跨账号执行
- 服务器原生推图会话

容器：

```text
端口：3002:3000
重启：unless-stopped
健康接口：GET /health
存储：STORE_MODE=local
```

## 2. 权威数据

```text
tokens.json
cron-tasks.json
batch-settings.json
task-logs.jsonl
token-refresh-credentials.json
study-retry-state.json
study-unmatched-questions.json
nightmare-runs.json
pushing-runs.json
```

`tokens.json` 不返回完整 Token 给前端。BIN 凭据单独存储且权限为 `600`。

## 3. Cron

- 唯一定时来源：服务器 `node-cron`
- 浏览器生命周期定时器不得作为正式调度
- 任务按 `priority` 从高到低注册
- 上海时区为业务时区

当前启用任务数量以 `/health.activeCrons` 和 `/api/tasks` 为准。

## 4. 账号锁与排队

- 同一账号不能同时被两个执行入口控制。
- 多个任务账号集合重叠时进入 FIFO 队列。
- 完全不重叠的任务可并行。
- 多账号锁按 ID 排序获取，避免死锁。
- 锁队列可查询等待任务，用于让正在运行的服务器推图在安全边界主动让锁。
- 服务器推图使用 `pushing:<runId>` 作为持锁者；自动任务出现等待者时，推图结算当前战斗后释放全部账号锁。
- 自动任务结束后，推图重新获取账号锁并恢复。
- 手动批量任务申请 90 秒 TTL 租约，每 30 秒续租。
- 页面关闭后租约过期，服务器任务继续排队。
- 暂停、删除任务或移出账号时取消相关延期任务。

## 5. Token 刷新顺序

正确顺序：

1. 获取账号锁。
2. 检查/刷新 Token。
3. 建立游戏连接。
4. 校验真实角色。
5. 执行任务。

不能在持锁前刷新连接，否则可能把正在运行的会话挤掉。

详细规则见
[role-identity-and-token.md](role-identity-and-token.md)。

## 6. 安全重试

- 通用连接重试不适用于会重复购买、赠送或战斗的任务。
- 仅明确安全的自动任务允许失败后延时重试一次。
- 功法残卷首次开始但奖励未成熟走独立延期续跑，不记为失败。
- 手动执行默认不自动重试。

## 7. 周五维护

- 自动 Cron 在周五 `05:00–07:05 Asia/Shanghai` 避让。
- 维护窗口内触发的任务等待到 `07:05` 后补跑。
- 手动执行不受此避让限制。
- 维护避让不能被当作任务失败。
- 该检查仍位于 Cron 回调；周六盐场和周日蟠桃使用独立的
  `executeTask` 中央门禁，详见
  [scheduled-task-reserved-windows.md](scheduled-task-reserved-windows.md)。

## 8. 日志

- 浏览器和服务器都使用 `{ time, message, type }`
- 时间格式：`MM-DD HH:mm:ss`
- 写入前脱敏密码、API Key、Token、`roleToken`、`sessId`、`connId`
- 普通页面显示最近 100 条
- “全部 ERROR”走独立 API，不能前端只过滤最近 100 条
- 每天 00:00 上海时间清理前天及更早日志
- 任务结束写 `taskCompleted`
- 定时任务列表“删除”后提供“上次执行日志”按钮
- “上次执行日志”按最近一次非空 `run_id` 汇总，不混入旧运行日志
- 原生日志没有 `run_id` 时，回退显示最近 200 条任务日志
- 上次执行日志和页面右侧执行日志统一使用 `all / info / warn / error` 下拉筛选
- `success` 日志归入 `info`，`warning` 日志归入 `warn`
- 页面右侧原“只看错误”复选框已移除

接口：

```text
GET /api/logs/db?limit=100
GET /api/logs/db?status=error&limit=5000
GET /api/logs/db?run_id=<run-id>
GET /api/logs/db?task_id=<task-id>
GET /api/logs?limit=200
```

## 9. 批量日常页面

主要文件：

```text
src/views/BatchDailyTasks.vue
src/utils/batch/constants.js
src/utils/batch/tasksStore.js
render-backend/lib/nativeBatchTasks.js
render-backend/server.js
src/api/batchSchedules.js
src/utils/lastTaskRunLogs.js
src/utils/logTypeFilter.js
```

页面能力：

- 服务器账号列表与同步
- 任务分组和参数
- 十殿配置入口
- 批量日常“十殿”标签提供“十殿抽奖”和“星级挑战抽奖”两个手动入口，分别处理选中账号的普通十殿免费寻宝次数与已持有星章；只抽奖，不发起普通/星级挑战
- Cron/每日固定时间
- 下次执行时间
- 服务器日志切换
- 手动执行
- 查看每个定时任务上次执行日志
- 两侧执行日志均支持 `all / info / warn / error` 类型筛选
- 月赛助威不以本地日期或 Apex 赛程禁用按钮；已选账号且当前没有本页批量任务时，
  可随时打开弹窗、刷新排行并点击助威，是否处于活动窗口由游戏服务端裁决
- 月赛助威奖励使用独立的 `warGuessClaimRewards` 任务，读取
  `warguess_getguessinfo` 后领取 `state=2` 的上期奖励，再以 `state=3` 复核
- 逐鹿盐山竞猜使用 `batchApexGuess` 任务，复用 Apex 赛程规则筛选真实开放阶段，
  自动选择每组助威数更高的队伍；非淘汰赛窗口按成功跳过，不产生写操作
- 当前线上配置两条全账号任务：每日 `09:30` 和 `20:30`；服务器串行处理账号，
  `200400` 限流按自适应冷却重试，未完成部分保留到下次执行续押
- 删除定时任务前必须弹出确认框，明确显示任务名称、执行时间或 Cron，并说明
  删除后不会删除游戏账号数据

自动十殿必须单独成为一个定时任务。

## 10. 运行状态接口

```text
GET /api/tasks/runtime
```

返回：

- 正在运行的任务
- 手动租约
- 服务器推图会话、账号锁和等待者
- 账号锁持有者

写入任务前先读取，避免与当前运行冲突。

## 11. 当前任务目录

任务定义来自：

- `src/utils/batch/constants.js`
- `render-backend/lib/nativeBatchTasks.js`
- `render-backend/lib/nativeBatchTasks.js` 的 `NATIVE_TASK_CATALOG`

新增任务时必须同时更新：

1. 前端任务列表
2. 后端任务目录
3. 执行 switch
4. 中文日志描述
5. 测试

## 12. 周期任务门禁

周常轮换不能通过 Cron 表达。Cron 只决定检查频率，服务器在任务执行前读取当前周常状态，
再决定是否获取账号锁、连接账号和执行写操作。

需要区分：

- 周活动窗口。
- 上一期怪异塔收尾窗口。
- 每个子任务自己的执行门禁。

混合任务不能因为一个周常子任务关闭就跳过整组日常任务。完整设计见
[weekly-activity-scheduler.md](weekly-activity-scheduler.md)。

服务器已实现该门禁：启动和任务预检动态计算状态，持久化文件为
`weekly-activity-config.json`、`weekly-activity-state.json`；纯怪异塔任务在账号锁
和游戏连接前跳过，混合任务只过滤怪异塔子任务。

### 12.1 账号保留时段

所有自动任务统一避开：

```text
周六 20:00-21:00
周日 20:00-21:00
```

窗口内触发的任务延期到窗口结束补跑；手动执行不受限制。实现和边界见
[scheduled-task-reserved-windows.md](scheduled-task-reserved-windows.md)。

## 12. 测试重点

```bash
node --test test/*.test.js
./node_modules/.bin/eslint src render-backend test --max-warnings 0
./node_modules/.bin/vite build
```

重点覆盖：

- FIFO 锁
- 不重叠账号并行
- 手动租约过期
- Token 刷新顺序
- 维护避让
- 推图让锁和自动恢复
- 服务器推图容器重启恢复
- 任务完成日志
- 全量错误日志扫描
- 上次执行日志按最新 `run_id` 分组
- 日志筛选兼容 `success→info`、`warning→warn`
- 月赛助威兼容当月第 5 个周日作为决赛日，并在开赛前 5 分钟准确截止
- 删除定时任务确认框取消时不发送删除请求，确认后才删除并刷新列表
