# 基于游戏页面托管的自动蟠桃设计

> 状态：设计稿，待可行性验证
> 目标：复用服务器现有的游戏启动和 BIN 注入能力，在无头 Chromium 中运行蟠桃自动脚本
> 原则：优先复用游戏自身的 Cocos/模块方法，不把推断 WebSocket 协议作为第一阶段主路线

> 环境更正：用户现有 NAS 内存为 **16 GB**。此前 SSH 检查到的约 1 GB 内存属于另一台
> Bandwagon 服务器，不是当前 NAS。两种服务器不能混用资源结论。

## 1. 结论

服务器目前确实有“打开游戏”的能力，但要准确区分：

- 服务器后端保存 BIN，并通过受认证接口临时返回单账号 BIN。
- 服务器托管 `public/game` 下的 Cocos 游戏页面。
- 浏览器读取 BIN、建立账号隔离存储，并在 iframe 中启动游戏。
- 游戏实际运行在浏览器，不在 Express/Node 后端。

因此不能直接调用一个现有后端函数“打开游戏并自动蟠桃”。但可以完整复用以下基础设施：

- 服务器 BIN 存储和单账号读取接口。
- BIN 格式转换。
- 游戏静态资源。
- 多账号 localStorage 隔离桥。
- 账号锁、Token 刷新、角色身份校验。
- 调度、日志、持久化和前端控制。

推荐新增一个由服务器控制的**无头 Chromium 蟠桃执行器**：

```text
主服务器：
调度、账号锁、BIN、状态、日志、API、前端

蟠桃执行器：
Chromium、游戏页面、蟠桃自动化脚本、页面告警
```

这样继续使用游戏自己的战斗、部署、车辆和拾取逻辑，不需要通过协议猜测来实现每个战场动作。

## 2. 现有打开游戏流程

### 2.1 前端单账号启动

当前主要文件：

```text
src/views/TokenImport/TokenImport.vue
src/views/Dashboard.vue
src/utils/gameLauncher.js
src/api/gameBin.js
src/views/GamePlayer.vue
public/game/multi-game.html
public/game/multi-game-storage-bridge.js
```

流程：

1. 前端调用 `/api/tokens/:id/game-bin`。
2. 服务器读取该账号 BIN，设置 `no-store` 后返回。
3. `resolveGameBinBuffer` 取得 BIN。
4. `convertBinToLx` 把 `px` BIN 转换为游戏可读取的 `pl` 格式。
5. `prepareSingleGameLaunch` 生成随机 `scopeId`。
6. BIN、`current_bin_id` 和文件列表写入 scoped localStorage。
7. 页面打开 `/game/multi-game.html?scope=...&bin_id=...`。
8. `multi-game-storage-bridge` 把该 iframe 的 localStorage 隔离到独立命名空间。
9. 游戏脚本启动 Cocos，加载完成后发送 `ready`。

### 2.2 多账号启动

`GameMultiPlayer.vue` 为每个账号创建一个 iframe。多个 iframe 使用各自 `scopeId`，
因此同名游戏存储键不会互相覆盖。

注意：多开的主要瓶颈是浏览器渲染和内存，不是服务器 API。

### 2.3 当前后端边界

后端负责：

- BIN 安全读取。
- 静态页面。
- API 鉴权。
- 账号、任务和 Token 数据。

后端不负责：

- 执行 `iframe`。
- 加载 Cocos。
- 直接操作游戏按钮。
- 维护游戏内角色、车辆、敌人或道具对象。

## 3. 复用方案比较

| 方案 | 协议风险 | 页面兼容风险 | 服务器资源 | 适合程度 |
| --- | ---: | ---: | ---: | --- |
| 纯 WebSocket 状态机 | 高 | 低 | 低 | 不作为第一阶段 |
| 现有浏览器手动多开 | 低 | 低 | 用户电脑承担 | 不能无人值守 |
| 服务器无头 Chromium + 游戏内脚本 | 低 | 中 | 高 | 推荐 |
| 服务器 Chromium + Xvfb | 低 | 中低 | 更高 | 无头 WebGL 失败时回退 |
| 服务器直接执行 Windows EVBC 脚本 | 极高 | 极高 | 中 | 不可行 |

“我爱打蟠桃”是 Windows Electron 的 V8 cached bytecode，不能直接拿到 Linux 浏览器执行。
可以复用的是它已经还原出的业务行为和游戏方法调用方式，而不是原始缓存文件。

浏览器托管方案仍需关注游戏更新，但风险从“猜网络协议”变成“页面对象或模块名称变化”，
更容易通过页面诊断和截图定位。

### 3.1 方案 A：无头 Chromium + 游戏内脚本

#### 定位

推荐作为第一优先验证和正式主路径。

“无头”表示没有真实桌面窗口，但 Chromium 仍然会创建完整的页面、Canvas、WebGL、
定时器和游戏运行环境。它不是“不渲染”，只是不把窗口显示到物理屏幕。

#### 具体流程

1. 主服务获取账号锁，刷新 Token，校验角色身份并读取 BIN。
2. 主服务创建 `peachRunId`、临时 `scopeId` 和一次性内部会话令牌。
3. 执行器通过 Playwright/Puppeteer 启动 Chromium：

   ```text
   headless=true
   viewport=720x1280
   deviceScaleFactor=1
   muted=true
   ```

4. 为账号创建独立 BrowserContext，禁止 Cookie、Cache 和 localStorage 跨账号共享。
5. 在首次导航前注册初始化脚本，将 BIN 注入 scoped localStorage：

   ```text
   multi-game:<scopeId>:current_bin_id
   multi-game:<scopeId>:bin_data_<tokenId>
   multi-game:<scopeId>:bin_file_list
   ```

6. 打开：

   ```text
   /game/multi-game.html?scope=<scopeId>&bin_id=<tokenId>
   ```

7. 等待页面 `ready`，确认 Cocos、Canvas 和基础游戏全局对象存在。
8. 页面 ready 后清理 BIN 对应的 localStorage 键。
9. 通过 `page.addScriptTag` 或同源注入加载版本化的 `peach-automation.js`。
10. 使用 `exposeBinding` 建立页面到执行器的状态和日志通道。
11. 通过 `page.evaluate` 调用自动化脚本的 `start(config)`。
12. 页面每 1～3 秒发送心跳、当前阶段和战斗状态。
13. 执行器收到停止请求后调用 `stop()`，等待安全退出，再关闭 Context。
14. 释放账号锁，删除临时 profile 和浏览器缓存。

#### Chromium 关键参数

建议从以下参数开始验证，不要一次加入全部参数：

```text
--disable-background-timer-throttling
--disable-backgrounding-occluded-windows
--disable-renderer-backgrounding
--mute-audio
--no-first-run
```

WebGL 首轮分别测试：

```text
默认 ANGLE
--use-angle=swiftshader
```

不要默认添加 `--disable-gpu`。Cocos 可能依赖 WebGL，强制关闭 GPU 后即使页面加载，
也可能出现黑屏、纹理丢失或战斗渲染失败。

#### 优点

- 不需要 X Server 和桌面窗口管理器。
- 镜像和进程结构相对简单。
- 启动快，适合并发创建独立 BrowserContext。
- 内存和 CPU 通常低于完整 Xvfb 桌面。
- Playwright 自带截图、Trace、网络和页面异常诊断。
- 更适合长期无人值守。

#### 限制与风险

- 不同 Chromium 版本对 headless WebGL 的行为可能不同。
- 页面可能感知不到真实窗口焦点，需关闭后台节流。
- Canvas 黑屏不一定产生页面异常，必须增加实际游戏状态探针。
- 截图和输入调试比有窗口模式更抽象。
- 某些游戏平台功能可能依赖可见窗口、剪贴板或系统事件，需要在阶段 0 验证。

#### 阶段 0 通过标准

- 页面能发送 `ready`。
- Canvas 实际绘制，不只看 `document.readyState`。
- 能读取真实角色 ID 和角色名。
- 能找到蟠桃相关 `ModuleManager` 或等价游戏模块。
- 连续运行 10 分钟，心跳不中断。
- 页面截图不是黑屏或纯 Loading。
- 关闭后 Chromium 子进程全部退出。

### 3.2 方案 B：Chromium + Xvfb

#### 定位

作为兼容性回退、对照验证和排障路径。若游戏在纯 headless 下无法稳定运行，可切换到
该模式，而不改变主服务 API、队列、状态机或页面内蟠桃脚本。

#### 具体流程

1. 执行器容器启动 Xvfb：

   ```text
   Xvfb :99 -screen 0 720x1280x24 -ac -nolisten tcp
   ```

2. 使用 `xdpyinfo -display :99` 验证虚拟显示可用。
3. 可选启动轻量窗口管理器，例如 `openbox`，用于稳定窗口大小、焦点和位置。
4. 浏览器进程设置：

   ```text
   DISPLAY=:99
   headless=false
   window-size=720,1280
   ```

5. 创建独立 BrowserContext，并按照方案 A 的方式注入 BIN。
6. 导航到 `/game/multi-game.html`。
7. 等待 `ready`，清理 BIN localStorage。
8. 注入同一份 `peach-automation.js`。
9. 通过 Playwright `exposeBinding` 和 `page.evaluate` 执行相同的 start/stop/config。
10. 使用 Playwright 截图；必要时额外使用 `xwd` 或 `import` 抓取整个虚拟屏幕。
11. 停止时先调用页面 `stop()`，再关闭 Chromium。
12. Xvfb 可以作为执行器级共享服务保留；每个账号仍使用独立浏览器进程或 Context。
13. 容器退出时先关闭全部 Chromium，再关闭 Xvfb。

#### 共享还是独立 Xvfb

推荐：

- 每个执行器容器运行一个共享 Xvfb。
- 每个账号启动独立 Chromium 进程。
- 每账号使用独立 BrowserContext 和临时 profile。

不推荐多个账号共用同一个 Chromium 页面或同一个 profile。窗口共享只解决显示问题，
不能解决 Cookie、localStorage、崩溃和账号隔离。

#### 优点

- 更接近真实桌面浏览器运行条件。
- WebGL、Canvas、窗口焦点、可见性和动画通常更接近手动游戏。
- 更容易通过 VNC、noVNC 或虚拟屏幕截图查看现场。
- 对 headless 特有问题有较高兼容性。
- 游戏页面升级后，若只是 headless 差异，通常无需修改自动化脚本。

#### 限制与风险

- 多出 Xvfb、窗口管理器和图形库依赖。
- 容器镜像更大，进程和启动日志更多。
- CPU 和内存占用通常高于 headless。
- 仍然不一定获得真实 GPU 加速，多数服务器仍使用软件渲染。
- 窗口焦点、分辨率和缩放需要固定，否则页面元素命中可能变化。
- Xvfb 崩溃会导致同容器全部账号页面失效。
- 远程查看调试需要额外的 VNC/noVNC 安全设计，不能直接暴露公网。

#### 阶段 0 通过标准

- Xvfb 持续运行无异常。
- Chromium 窗口尺寸固定为预期竖屏分辨率。
- 游戏画面、动画和战斗 Canvas 正常。
- 页面 ready 和角色探针与 headless 模式结果一致。
- 能抓取浏览器截图和虚拟屏截图。
- 关闭账号时只关闭目标 Chromium，不影响其他账号。

### 3.3 两种方案共用的启动链路

为了便于切换，两种模式必须共用以下代码：

```text
PeachRunManager
PeachRunnerClient
BIN 获取和转换
BrowserContext 创建
localStorage scope 初始化
/game/multi-game.html 启动
peach-automation.js 注入
宿主消息协议
账号锁和日志
停止、超时和恢复策略
```

差异只放在浏览器适配器：

```text
HeadlessBrowserAdapter
  -> chromium.launch({ headless: true })

XvfbBrowserAdapter
  -> 确保 :99 可用
  -> chromium.launch({ headless: false, env: { DISPLAY: ":99" } })
```

配置建议：

```json
{
  "browserMode": "headless",
  "fallbackToXvfb": true,
  "viewport": { "width": 720, "height": 1280 },
  "maxReloads": 2,
  "heartbeatTimeoutMs": 15000
}
```

阶段 0 对同一账号分别运行一次两种模式，记录：

```text
页面 ready 时间
角色读取结果
Canvas 是否黑屏
10 分钟内存曲线
CPU 使用率
页面错误数
截图
停止后残留进程
```

### 3.4 选择建议

默认选择：

1. 先用无头 Chromium。
2. 如果游戏可以通过 ready、Canvas 和角色探针，则继续正式开发。
3. 如果 headless 出现黑屏、WebGL 异常、页面失焦或无法稳定战斗，再切换 Xvfb。
4. 不在阶段 0 通过前决定最终生产模式。

由于两种方案共用页面自动化和控制面，后续切换成本主要在执行器镜像和浏览器适配器，
不会推翻整个自动蟠桃设计。

## 4. 总体架构

```text
Vue 蟠桃页面
    |
    v
主服务器 PeachRunManager
    |-- 账号锁
    |-- Token 刷新
    |-- 角色身份校验
    |-- BIN 读取
    |-- peach-runs.json
    |-- 任务日志
    |
    v 内部认证
Peach Browser Runner
    |-- Playwright/Puppeteer
    |-- 独立 Chromium context
    |-- NAS /game 静态资源
    |-- 蟠桃自动化注入脚本
    |-- 页面心跳和告警
```

### 4.1 为什么建议拆成独立执行器

- Chromium 内存和崩溃不能拖垮主 API、Cron 和十殿任务。
- 可以单独设置 `shm-size`、内存上限和重启策略。
- 浏览器版本升级不影响主服务。
- 任务高峰时可以单独限制并发。
- 未来迁移到独立服务器时只迁移执行器。

### 4.2 单容器临时方案

如果先在现有 NAS 验证，可以在同一镜像内安装 Chromium，但必须：

- 默认并发 1。
- 给容器设置内存上限和至少 1 GB `/dev/shm`。
- 浏览器异常时只停止蟠桃会话，不能导致主进程退出。
- 仅用于可行性验证，不建议作为长期架构。

当前 NAS 是 16 GB 内存，具备承载独立 Chromium 执行器的条件。最终并发仍要结合 CPU、
现有容器占用、NAS 其他服务和实际单账号浏览器占用进行压测。

## 5. 主服务与执行器接口

### 5.1 用户 API

建议：

```text
POST   /api/peach/runs
GET    /api/peach/status
GET    /api/peach/runs/:id
POST   /api/peach/runs/:id/stop
POST   /api/peach/runs/:id/retry
PATCH  /api/peach/settings
```

启动参数示例：

```json
{
  "tokenIds": ["account-id"],
  "options": {
    "autoSignup": true,
    "autoEnterMap": true,
    "autoDeploy": true,
    "autoFight": true,
    "autoRevive": true,
    "autoGroundFight": false,
    "autoGetOnCar": false,
    "autoPickItem": false,
    "autoUseCarItem": false,
    "autoDisembark": false,
    "fightStrategy": "balanced",
    "maxReloads": 2
  }
}
```

### 5.2 执行器内部 API

只监听 Compose 内网，不映射公网端口：

```text
GET    /internal/health
POST   /internal/sessions
GET    /internal/sessions/:id
DELETE /internal/sessions/:id
```

主服务和执行器使用独立内部密钥，不复用网页 API Key。

## 6. 单账号启动设计

### 6.1 前置检查

启动前依次完成：

1. 获取账号 FIFO 锁，持锁者为 `peach:<runId>`。
2. 停止请求和账号保留时段检查。
3. 刷新即将过期的 Token。
4. 获取 BIN。
5. 验证 BIN 大小和格式。
6. 检查当前账号没有浏览器、自动任务、推图或十殿会话。

任何一步失败都不启动 Chromium。

### 6.2 BIN 注入

不要将 BIN 放入 URL、日志或执行器普通配置文件。

主服务通过内部接口把 BIN 传给执行器，执行器使用 Playwright 的 `addInitScript`
或 context 初始化脚本写入：

```text
multi-game:<scopeId>:current_bin_id
multi-game:<scopeId>:bin_data_<tokenId>
multi-game:<scopeId>:bin_file_list
```

然后打开：

```text
/game/multi-game.html?scope=<scopeId>&bin_id=<tokenId>
```

页面准备完成后立即删除 BIN 对应的 localStorage 键，沿用当前前端启动行为。

### 6.3 浏览器 context

- 每个账号独立 BrowserContext。
- 关闭跨账号 Cookie、Cache 和 localStorage 共享。
- 临时用户目录每次创建、退出时删除。
- 禁止下载、弹窗、外链导航和权限请求。
- 页面视口使用竖屏尺寸，例如 `720x1280`。

## 7. 游戏内自动化注入

### 7.1 不直接执行原缓存

原脚本是 Windows Electron/V8 cached bytecode，不能直接在 Linux Chromium 中执行。

建议把“我爱打蟠桃”的功能拆成新的 `peach-automation.js`，由服务器随前端版本一起发布。

### 7.2 自动化脚本职责

页面内脚本只负责：

- 等待 Cocos 和游戏模块可用。
- 获取角色和战场状态。
- 报名、进入地图、部署、战斗和复活。
- 可选执行车辆、拾取、道具和下车。
- 向宿主发送状态、日志和异常。
- 接收开始、停止和配置热更新命令。

页面内脚本不负责：

- 保存 Token/BIN。
- 决定账号锁。
- 写任务日志文件。
- 启动或停止其他账号。
- 获取或刷新 Token。

### 7.3 宿主通信

推荐两种通信并用：

- Playwright `exposeBinding`：页面脚本向宿主发送结构化状态和日志。
- `page.evaluate`：宿主向页面发送 start/stop/config/health 命令。

消息最小字段：

```json
{
  "channel": "peach-automation",
  "version": 1,
  "runId": "peach-run-id",
  "tokenId": "server-account-id",
  "type": "status",
  "phase": "fighting",
  "message": "已进入战场并完成部署",
  "timestamp": 1790000000000
}
```

不允许回传 Token、BIN、`roleToken`、`sessId`、`connId` 或完整网络载荷。

## 8. 页面自动化状态机

页面内阶段：

```text
booting
login-wait
role-check
game-ready
signup-wait
event-wait
enter-map
deploy-wait
deploying
fighting
revive-wait
car-mode
cleanup
completed
stopped
failed
```

状态转换原则：

- 每个阶段必须有超时。
- 每次重试前重新读取游戏当前状态。
- 战斗中没有明确失败原因时不刷新页面。
- 页面刷新后必须重新校验角色身份。
- 停止请求优先级最高，不等待下一场战斗。

## 9. 主服务运行状态

`PeachRunManager` 维护：

```text
queued
preparing
launching
waiting-page
waiting-signup
waiting-event
running
stopping
completed
failed
```

单账号字段：

```text
tokenId
tokenName
status
phase
scopeId
startedAt
pageReadyAt
lastHeartbeatAt
eventStartedAt
reloadCount
battleCount
lastError
stopRequested
```

持久化到：

```text
data/peach-runs.json
```

不得保存 BIN、Token、Cookie 或浏览器临时目录路径。

## 10. 调度与账号锁

- 自动蟠桃使用独立任务，例如 `batchAutoPeach`。
- 同一账号同一时间只允许一个游戏会话。
- 手动任务、推图、十殿和蟠桃必须共用现有 `tokenLockQueue`。
- 浏览器会话存活期间持续续持账号锁。
- 浏览器退出、心跳丢失或主服务主动停止后释放锁。
- 容器重启时主服务读取 `peach-runs.json`，向执行器核对实际会话。
- 执行器存在孤儿浏览器时，优先停止孤儿会话，再由主服务决定是否恢复。

当前账号保留时段只解决了“避免其他任务占用”，不能单独作为活动开始依据。
现有代码中“周日蟠桃”保留时段与战绩页面曾使用的活动时间存在差异，实施前必须用游戏实时状态校准。

## 11. 自动报名与进场

建议按游戏状态驱动，不写死单一时间：

1. 活动前预热，打开游戏并完成角色校验。
2. 检查是否已报名。
3. 报名开放后执行一次报名，重复响应按幂等成功处理。
4. 等待战场开放。
5. 读取战场 ID，确认没有进入其他战场或旧战场。
6. 进场后读取队伍、车辆、敌人和复活状态。
7. 活动结束后退出页面。

配置仍可提供时间窗口，但只用于提前启动和设置超时，不作为唯一开放判断。

## 12. 自动部署与战斗

第一阶段建议：

- 自动选择配置的预设队伍。
- 读取主力是否已上阵。
- 等待部署按钮可用。
- 部署完成后确认角色位置和战斗状态。
- 优先攻击最近敌人。
- 死亡后读取复活倒计时。
- 复活后重新部署。

暂不把动态选车、复杂路线和道具策略作为首个交付项。

## 13. 车辆、拾取与道具

第二阶段增加：

- 自动上车。
- 当前车辆和控制权。
- 车辆距离。
- 保护车辆。
- 自动下车。
- 最近道具位置和拾取冷却。
- 车辆道具持有量和安全使用条件。

这些动作必须使用游戏当前对象，不允许通过固定屏幕坐标操作。

## 14. 失败与恢复

### 14.1 页面失败

- 游戏资源加载超时：重启浏览器，最多 2 次。
- WebGL/Canvas 初始化失败：记录诊断并回退 Chromium+Xvfb 验证。
- 页面崩溃：释放锁，重新获取 BIN 后重启。
- 游戏账号被顶：停止当前会话，刷新 Token/BIN 后按配置重试。

### 14.2 自动化失败

- 模块或组件缺失：停止并保存页面阶段，不反复刷新。
- 角色身份不一致：立即停止，禁止继续操作。
- 状态心跳超过 15 秒：标记异常。
- 连续异常达到 3 次：停止账号，等待人工处理。
- 活动已结束：正常完成并关闭浏览器。

### 14.3 容器重启

- 主服务恢复运行记录。
- 执行器自动清理旧 Chromium 进程。
- `running` 会话不直接假定仍存活，必须核对执行器心跳。
- 没有有效心跳时重新预检并重新启动。

## 15. 资源与并发

Chromium 远高于纯 WebSocket：

- 每个游戏页面包含 Cocos、WebGL、纹理和游戏脚本。
- 单账号可能占用数百 MB 到 1 GB 以上内存。
- CPU 受画面帧率、WebGL 软件渲染和战斗特效影响。
- Xvfb 模式还要增加虚拟显示和窗口管理器开销。
- WebGL 若退化到软件渲染，CPU 占用会明显增加。

建议：

- 当前 16 GB NAS：可先默认并发 1，稳定后压测 2～3 个账号。
- Bandwagon 1 GB 服务器：不适合长期运行 Chromium，只可做最低限度 smoke test。
- 4 GB 通用服务器：建议只运行 1 个浏览器账号。
- 8 GB 通用服务器：可评估 2 个账号。
- 16 GB 及以上：根据 CPU、GPU/软件渲染和内存曲线评估 3～4 个或更多账号。

资源安全线：

- NAS 主服务、其他容器和系统至少保留 6～8 GB 空闲内存。
- Chromium 执行器单独设置内存上限，不能无限挤占 NAS。
- 单个账号连续运行至少 30 分钟，记录峰值内存，不只观察启动时占用。
- 多账号压测按 1 → 2 → 3 逐级增加，任何一次明显触发 swap 就停止扩容。

执行器容器建议：

```text
memory: 4g
shm_size: 1gb
cpus: 2.0
restart: unless-stopped
```

具体数值需以实际 Chromium 占用验证后调整。

## 16. 安全设计

- 浏览器只能访问服务器自身的游戏静态资源和游戏需要的网络域名。
- 禁止执行用户上传的任意 JavaScript。
- `peach-automation.js` 必须随应用构建、版本化并校验。
- BIN 只存在内存和临时 localStorage，页面 ready 后清理。
- 浏览器 context 退出后删除临时 profile。
- 日志脱敏复用 `logSanitizer`。
- 内部执行器只能监听 Compose 网络。
- 不把 `--no-sandbox` 当作默认配置；如容器必须使用，需要单独评估安全风险。
- 默认禁止自动购买、消费或非蟠桃流程操作。

## 17. 前端页面设计

新增“蟠桃自动运行”页面或批量日常独立面板：

- 账号选择。
- 自动报名、进场、部署、战斗、复活。
- 高级车辆与拾取开关，默认关闭。
- 战斗策略和目标偏好。
- 最大重载次数、异常停止阈值。
- 当前阶段、页面心跳、战场和复活倒计时。
- 开始、立即进场、强制停止、重新加载。
- 独立任务日志。

不要继续在游戏 iframe 内嵌悬浮面板，NAS 页面本身就是控制面。

## 18. 代码落点

建议新增：

```text
render-backend/lib/peachRunManager.js
render-backend/lib/peachState.js
render-backend/lib/peachRunnerClient.js
peach-runner/server.js
peach-runner/browserManager.js
peach-runner/Dockerfile
public/game/peach-automation.js
src/api/peach.js
src/views/PeachAutomation.vue
test/peachState.test.js
test/peachRunManager.test.js
test/peachRunnerClient.test.js
```

复用：

```text
render-backend/lib/tokenLockQueue.js
render-backend/lib/tokenRefresh.js
render-backend/lib/roleIdentity.js
render-backend/lib/localStore.js
render-backend/lib/logSanitizer.js
src/utils/gameLauncher.js
public/game/multi-game-storage-bridge.js
```

## 19. 分阶段实施

### 阶段 0：浏览器可行性验证

- 在 NAS 分别启动一次无头 Chromium 和一次 Chromium + Xvfb。
- 注入一个测试账号 BIN。
- 打开 `/game/multi-game.html`。
- 等待 `ready`。
- 执行只读诊断，确认角色和 Cocos 模块。
- 对两种模式分别记录 CPU、内存、截图和 10 分钟稳定性。
- 清理浏览器和 BIN。

通过标准：至少一种模式可稳定进入游戏；若两种都通过，默认选择无头模式。

### 阶段 1：单账号手动托管

- 前端手动启动一个账号。
- 自动报名、等待、进场、部署和战斗。
- 支持强制停止和异常日志。
- 不自动消耗付费资源。

### 阶段 2：定时与恢复

- 独立 Cron。
- `peach-runs.json`。
- 容器重启恢复。
- 账号锁和任务让锁。

### 阶段 3：高级战场

- 车辆、拾取、道具、下车和策略。
- 多账号并发压测。

## 20. 验收条件

- 至少一种浏览器模式可以进入游戏并完成角色身份校验。
- 无头模式和 Xvfb 模式共用相同的启动、注入、停止和状态协议。
- NAS 16 GB 内存下可明确给出安全并发数，并保留主服务和系统余量。
- 同一账号不会与 NAS 其他任务并发。
- BIN、Token 和 Cookie 不进入日志和持久化状态。
- 页面 ready 后 BIN 临时存储被清理。
- 活动未开放、已报名和重复进场具有幂等处理。
- 战斗异常不会导致无限刷新或重复操作。
- 停止请求能在安全边界内关闭浏览器。
- 主容器崩溃不会留下无法清理的孤儿浏览器。
- 服务器重启后能核对并恢复或安全停止会话。
- 先完成单账号真实测试，再考虑多账号。

## 21. 仍需用户确认

- 是否接受为 Chromium 执行器单独增加容器和内存。
- 是否先只做报名、进场、部署、战斗和复活。
- 车辆、拾取和道具是否放在第二阶段。
- 自动蟠桃是手动启动还是固定定时启动。
- 测试账号和允许进行真实验证的时间窗口。

