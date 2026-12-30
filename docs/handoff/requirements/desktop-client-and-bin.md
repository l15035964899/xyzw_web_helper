# 桌面端、浏览器与 BIN 通道设计

> 状态：已实现
> 交接同步：2026-12-05 CST
> 当前版本：`2.1.3`
> 目标：桌面端和浏览器复用网页界面，同时按需临时读取服务器 BIN

## 1. 架构

Electron 应用：

- 渲染页运行在本地 `127.0.0.1`
- `/api/*` 由主进程转发到服务器
- API Key 由主进程持有
- 渲染页不接触 API Key
- 不通过渲染页本地代理读取游戏 BIN

## 2. 服务器配置

用户填写：

```text
服务器地址，例如 http://192.168.0.222:3002
服务器 API Key
```

API Key 使用 Electron `safeStorage` 加密保存。

连接验证：

1. 请求 `/api/tokens`
2. 检查 API Key
3. 检查账号数量
4. 成功后才保存配置

## 3. BIN 临时通道

接口：

```text
POST /api/tokens/:id/game-bin
```

两个调用方：

- Electron 主进程：使用 API Key，通过受限 IPC 读取单个账号 BIN。
- 浏览器：使用当前服务器 API 的已认证网页会话，直接读取原始字节。

安全约束：

- 接口受 `/api` 全局认证保护，只接受 API Key 或已认证网页会话。
- 只返回单个账号的临时 BIN 响应，不进入 `/api/tokens` 账号列表。
- 设置 `Cache-Control: no-store`，响应无缓存。
- 不把 BIN 写入用户持久文件。
- 浏览器请求使用 `POST`、`cache: no-store`，BIN 只保存在页面内存和游戏隔离作用域。

流程：

1. 浏览器先按 `serverAccountId` 或服务器 Token ID 映射确定账号。
2. 通过已认证接口读取单账号 BIN，服务器读取失败时才回退本机 IndexedDB。
3. Electron 继续通过主进程受限 IPC 获取单账号 BIN。
4. BIN 只在当前游戏隔离作用域写入。
5. 游戏 ready 后删除 `bin_data_*`。
6. 返回、关闭、启动失败时清空作用域和内存副本。
7. 刷新 iframe 时只从内存中临时重新注入。

桌面端本地代理仍禁止渲染页直接请求 `/api/tokens/:id/game-bin`，只能使用
受限 IPC。浏览器访问的是服务器服务端接口，不经过桌面本地代理。

## 4. 游戏作用域

单账号和多账号都复用隔离的 `multi-game` 启动机制。

关键键：

```text
multi-game_active_launch_v1
single-game_active_launch_v1
multi-game:<scope>:...
multi-game:<scope>:bin_data_<tokenId>
```

`scopeId` 必须随机生成，不能直接使用账号或角色 ID。

多窗口默认仍可横向浏览；有至少两个窗口时支持“自动排列”网格与单账号聚焦。切换布局通过 `v-show` 隐藏和显示现有面板，不重建 iframe，因此不会中断运行中的游戏页面或重置其内存状态。聚焦窗口关闭后自动回到原布局。

## 5. 代码位置

```text
desktop/main.cjs
desktop/server.cjs
desktop/nas.cjs
desktop/config.cjs
desktop/preload.cjs
desktop/setup.html
src/api/gameBin.js
src/utils/gameLauncher.js
src/views/Dashboard.vue
src/views/GamePlayer.vue
src/views/GameMultiPlayer.vue
src/views/TokenImport/TokenImport.vue
render-backend/server.js
```

测试：

```text
desktop/test/*.test.cjs
test/gameLauncher.test.js
test/gameBinWeb.test.js
test/apiKeyAuth.test.js
```

## 6. 构建

```bash
npm ci --prefix desktop
npm test --prefix desktop
node desktop/build.mjs mac
node desktop/build.mjs win
node desktop/build.mjs all
```

产物：

```text
desktop/release/
```

macOS 需要本地网络权限。正式版本应使用固定 UUID 和代码签名。
构建隔离测试忽略 macOS Finder 自动改写的 `.DS_Store`，避免系统元数据被误判为源码或 `dist` 发生变化。

## 7. 禁止事项

- 不让 API Key 进入渲染进程。
- 不把完整 BIN 写入日志、错误响应或持久缓存。
- 桌面本地代理不允许渲染页直接读取 BIN，仍必须使用受限 IPC。
- 浏览器服务器 BIN 接口必须保持全局认证、单账号响应、无缓存和大小上限。
- 不和网页端同时控制同一游戏账号。
- 不在构建测试并行时运行网页 build，避免 `dist` 快照竞争。
