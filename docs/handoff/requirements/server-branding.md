# 迁移服务器后的界面文案统一

> 状态：已完成（2026-12-03）
> 目标：把前端页面中面向用户的“NAS”统一替换为“服务器”

## 1. 适用范围

需要替换的是用户可见文案，例如：

- “NAS 账号”
- “NAS 定时任务”
- “开始 NAS 推图”
- “NAS 后端连接失败”
- “同步到 NAS”
- “NAS 地址”
- “NAS 返回错误”

不修改内部标识，例如：

```text
nasTokenIdMap
NAS_TOKEN_ID_MAP_KEY
xyzw_nas_api_base
xyzw_nas_api_key
nas.cjs
/api/*
```

内部标识和存储键继续保留，避免配置丢失和迁移兼容问题。

## 2. 主要页面

首批检查：

```text
src/views/BatchDailyTasks.vue
src/views/PushingLevels.vue
src/components/Nightmare/NightmareConfigModal.vue
src/components/CloudBackendPanel.vue
src/components/TokenManager.vue
src/views/TokenImport.vue
src/views/Dashboard.vue
src/api/*.js
```

随后用以下搜索复查：

```bash
rg -n 'NAS|nas' src -g '*.vue' -g '*.js' -g '*.ts'
```

## 3. 特殊处理

- 产品名、历史迁移说明和内部协议名不盲目替换。
- “NAS + Supabase”这类已经过时的混合描述应改为符合服务器部署后的新架构。
- 报错文案中的“NAS 未开机”“NAS 休眠”“本地网络权限”是 NAS 专属诊断，应按服务器连接场景重写。
- “NAS API Key”改为“服务器 API Key”。
- “NAS BIN”改为“服务器 BIN”。
- “NAS 推图”改为“服务器推图”，但内部 `executionMode="nas"` 可暂时保留兼容。
- 桌面连接页、托盘状态和连接诊断已改为服务器文案；应用 ID、安装包名、数据目录
  和 `XYZW NAS Desktop` 产品标识暂时保留，避免破坏升级和用户配置。

## 4. 验证

- 所有主页面不再出现面向用户的裸“NAS”字样。
- 错误提示能正确描述服务器地址、端口、证书和防火墙问题。
- 旧本地存储键仍可读取。
- 旧 `executionMode=nas` 配置仍能恢复。
- 相关前端断言和桌面端测试同步更新。
