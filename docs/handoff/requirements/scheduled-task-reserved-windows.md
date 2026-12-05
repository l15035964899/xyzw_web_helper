# 定时任务账号保留时段

> 状态：已实现
> 交接同步：2026-12-05 CST
> 部署镜像：`ghcr.io/l15035964899/xyzw-nas-all:4dc50a3-reserved-windows-20261205-r4`
> 目标：自动定时任务避开盐场和蟠桃园固定上号时段
> 时区：`Asia/Shanghai`

## 1. 保留时段

```text
周六 20:00:00 <= now < 21:00:00   盐场
周日 20:00:00 <= now < 20:30:00   蟠桃园
```

这两个时段账号需要留给盐场和蟠桃园任务，不允许其他自动定时任务取得账号锁或建立游戏连接。

## 2. 调度行为

- 自动任务在窗口内触发时不会跳过整轮，而是等待窗口结束并补跑。
- 周六任务最多等待到 `21:00`，周日至多等待到 `20:30`。
- 等待期间记录 `info` 日志：

```text
账号保留时段（周六盐场）：任务“任务名”将延后到 21:00:00 执行
账号保留时段结束，开始补跑任务“任务名”
```

- 同一任务在窗口内重复触发时，只保留一个等待实例。
- 窗口结束后仍走正常任务检查、账号锁和异常重试流程。
- 手动立即执行不受该窗口限制，便于用户主动干预。

## 3. 生效范围

统一在服务器 `executeTask` 入口执行，因此覆盖：

```text
nas-cron
nas-scheduler
nas-retry
nas-cross-week-resume
```

默认自动来源 `nas` 也纳入门禁。`nas-manual` 明确排除。

### 3.1 与周五维护避让的关系

本功能沿用现有“命中窗口后等待、结束后补跑”的机制，但没有直接修改原有周五维护函数：

```text
周五维护：maintenanceWindow.js
周五 05:00-07:05，等待到 07:05

账号保留：accountReservedTime.js
周六 20:00-21:00
周日 20:00-20:30
```

周五维护目前主要在 Cron 回调中检查；新的账号保留门禁放在统一
`executeTask` 入口，因此额外覆盖服务器兜底、失败重试和跨周恢复。两层时间不重叠，
日志类型分别为 `maintenanceDeferred` 和 `accountReservedDeferred`。

## 4. 代码位置

```text
render-backend/lib/accountReservedTime.js
render-backend/server.js
render-backend/lib/taskLogDescriptions.js
src/utils/serverTaskLog.js
```

## 5. 验证

```text
test/accountReservedTime.test.js
```

覆盖：

- 周六 19:59:59.999 不等待。
- 周六 20:00 等待 1 小时。
- 周六 20:59:59.999 等待 1 毫秒。
- 周六 21:00 不等待。
- 周日 20:00 等待 30 分钟。
- 周日 20:29:59.999 等待 1 毫秒。
- 周日 20:30 不等待。
- 其他日期和普通工作日不等待。
- 所有自动任务来源经过统一门禁，手动来源排除。

部署验证：

- 容器 `healthy`，重启次数 `0`。
- `/health` 返回 `activeCrons=14`、`storage=local`。
- Web/服务端全量测试 456 项、桌面端测试 18 项、ESLint 和生产构建通过。
