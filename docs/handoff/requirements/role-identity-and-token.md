# 角色身份与 Token 设计

> 状态：已实现并在线上验证
> 交接同步：2026-12-19 CST
> 目标：防止 Token 串号后把任务执行到错误游戏角色

## 1. 身份来源

稳定角色身份优先级：

1. `expectedRoleId`
2. 账号名末尾的数字角色 ID
3. 不允许使用 Token payload 中的 `roleId` 作为最终身份

示例：

```text
AIRUI-0-82539560 → 期望角色 82539560
```

Token payload 的 `roleId` 可能对应平台账号或旧会话，不能作为游戏角色主键。

## 2. 执行前校验

任务拿完账号锁、刷新 Token、连接游戏后，必须调用：

```text
role_getroleinfo
```

实际返回：

```text
role.roleId
```

必须与稳定身份一致。不一致时：

1. 阻止本次任务写操作。
2. 记录角色身份错误。
3. 如果服务器保存了 BIN，尝试用 BIN 刷新 Token。
4. 刷新后的 Token 必须重新登录并再次读取真实角色。
5. 修复成功才继续任务。
6. 修复失败则停止该账号。

任务首次 WebSocket 连接失败，或首次读取角色前连接关闭时，也执行同样的 BIN 恢复：

1. 不重放任何游戏写操作。
2. 使用服务器已保存的 BIN 调 `login/authuser`。
3. 新 Token 必须通过 WebSocket 角色校验。
4. 更新原 Token ID，不创建或删除服务器账号记录。
5. 只重连并重试一次任务；仍失败则结束该账号。

## 3. BIN

BIN 定义：

```text
游戏 POST /login/authuser 的二进制请求体
```

它不是：

- 抖音 APK
- 普通网页缓存
- 未完成游戏授权的网页登录态
- 任意二进制文件

BIN 的敏感级别等同账号密码。

存储：

```text
token-refresh-credentials.json
权限：600
```

查询账号 API 不返回 BIN。

浏览器打开游戏时，可通过已认证的单账号临时接口把服务器 BIN 读入内存并注入
游戏隔离作用域；该操作不更新 Token、不写入本机持久 BIN，也不改变
`/api/tokens` 的返回范围。

同步提示规则：

- 浏览器 IndexedDB 没有 BIN，只表示本机没有可上传凭据，不能直接判定服务器缺少。
- 账号同步完成后查询 `/api/token-refresh/status`，以服务器实际状态为最终结果。
- 服务器已配置 BIN 时，本机缺少只显示普通信息提示。
- 只有服务器确实缺少 BIN、Token 同步失败或无法确认服务器状态时才显示警告。
- 从服务器恢复账号时不下载 BIN，因此普通服务器账号同步不应被当作错误。
- BIN 导入按账号名末尾的角色 ID 或 `expected_role_id` 识别同一角色，不能仅按 BIN
  文件字节哈希判断。
- 同一稳定角色只保留一个浏览器 Token；新 BIN 覆盖旧 Token 的凭据和登录态，
  旧重复记录、IndexedDB BIN 和 ID 映射会自动清理。
- 删除重复 Token 只要求 keeper 已同步到服务器且服务器已有可用 BIN，不再受其他
  账号缺少本地 BIN 影响。

单角色 BIN 页面支持一次选择或拖入多个 `.bin` / `.dmp` 文件：

- 文件按顺序逐个认证，文件之间保留短暂间隔；每个文件显示排队、认证、限速等待、成功、失败或取消状态。
- 可随时终止后续读取；认证失败保留服务器原始错误原因和错误码，不添加 Token。
- 只有点击“添加 Token”后才保存 BIN 和账号。保存失败的文件保留在列表中，可重试，不留下半写入账号。
- `bin-<区服>服-<索引>-<角色ID>-<名称>.bin` 会提取稳定 `expectedRoleId`。同一角色即使新 BIN 字节哈希不同，也按稳定角色合并。
- 更新已有角色时，IndexedDB 凭据使用原 keeper ID 保存；Token ID、分组、备注和创建时间保持不变，其他同角色重复记录及旧 BIN 映射清理。
- 同一批次同时按凭据哈希和稳定角色 ID 去重，重复文件不会再次进入认证。

## 4. Token 自动刷新

- 默认阈值：约 20 小时
- 使用 BIN 调官方 `login/authuser`
- 新 Token 覆盖前必须验证真实角色
- 同一时间只执行一个刷新流程
- 多账号刷新之间默认间隔 2.5 秒
- 刷新必须发生在账号锁获取之后
- 浏览器旧 Token 不能覆盖服务器新 Token
- Socket 打开只表示传输已连接，收到成功的 `role_getroleinforesp` 前仍为未认证；未认证期间保持登录超时计时。
- Token 失效、认证失败或登录响应错误时保留服务端 hint、原始错误和错误码，断开当前连接并释放连接锁。
- 已取消、已替换或旧批次的连接不能关闭或覆盖新连接；所有关闭和重连都核对连接所有权。
- 登录前普通业务错误不把有效凭据标成过期；登录后的游戏业务错误也不得误中断仍有效的连接。

接口：

```text
GET  /api/token-refresh/status
POST /api/token-refresh/run
PUT  /api/tokens/:id/refresh-credential
```

## 5. 重复角色

服务器收到两个具有相同预期角色的账号时仍必须整组阻止，不能猜测其中一个继续执行。

正常入口应在重复到达服务器前完成合并：

- 服务器 hydration 和批量页面同步按稳定角色 ID 自动保留最新 Token。
- 旧 Token 删除时同步清理 IndexedDB BIN 和 `xyzw_nas_token_id_map`。
- 服务器账号 ID 保持不变，任务、账号锁和商店配置引用不会断开。

这与十殿跨队伍业务重复不同：

- Token/账号身份重复：安全风险，必须阻止。
- 十殿配置跨队复用：业务规则，未来可能允许。

## 6. 持久化字段

```text
expected_role_id
last_verified_role_id
role_identity_verified_at
role_identity_error
```

前端 Token 模型对应：

```text
expectedRoleId
lastVerifiedRoleId
roleIdentityVerifiedAt
roleIdentityError
serverAccountId
nasSyncedAt
```

## 7. 代码位置

```text
render-backend/lib/roleIdentity.js
src/utils/roleIdentity.js
render-backend/lib/tokenRefresh.js
render-backend/lib/dailyTaskRunner.js
src/utils/dailyTaskRunner.js
render-backend/lib/localStore.js
render-backend/server.js
src/stores/tokenStore.ts
src/utils/binTokenImport.js
src/utils/tokenLogin.js
src/utils/serverTokenSync.js
src/utils/nasTokenBootstrap.js
src/views/TokenImport/SingleBinTokenForm.vue
src/views/TokenImport/BinTokenForm.vue
supabase/migrations/202611200001_role_identity_verification.sql
```

测试：

```text
test/roleIdentity.test.js
test/roleIdentityRepairWiring.test.js
test/tokenRefresh.test.js
test/serverTokenSync.test.js
test/nasTokenBootstrap.test.js
test/tokenBinDedupeUi.test.js
test/tokenLogin.test.js
```

## 8. 验收

- Token 登录到其他角色时必须停止。
- BIN 修复成功后只执行修复后的同一角色。
- 修复失败不能继续写操作。
- 重复预期角色整组停止。
- 同角色 BIN 重新导入会更新原本地 Token，不新增重复记录。
- 批量 BIN 认证失败、终止或存储失败不会留下新增 Token，失败原因可见且可重试。
- 新 BIN 字节发生变化时仍更新原稳定角色，旧重复记录被清理。
- 点击连接后认证成功前不会显示为已登录；失效凭据显示中文原因和实际错误码。取消或替换连接后，旧连接不能影响新连接。
- 页面恢复和批量同步会自动清理同角色旧本地 Token。
- 服务器首次连接失败可使用存量 BIN 原地恢复并仅重试一次。
- Token 刷新不能抢掉运行中的连接。
- Token、`roleToken`、BIN 不能出现在日志或 API 响应中。
