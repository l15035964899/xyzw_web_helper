# 服务器界面文案统一

> 状态：已完成（2026-12-03）
> 交接同步：2026-12-05 CST
> 目标：前端页面和交接文档中面向用户的旧设备名称统一使用“服务器”

## 1. 适用范围

用户可见文案统一为：

- “服务器账号”
- “服务器定时任务”
- “开始服务器推图”
- “服务器后端连接失败”
- “同步到服务器”
- “服务器地址”
- “服务器返回错误”

内部变量、存储键和兼容值继续使用原有小写标识，例如：

```text
nasTokenIdMap
xyzw_nas_api_base
xyzw_nas_api_key
nas.cjs
/api/*
```

这些标识不能随文案修改，否则会造成旧配置和升级兼容问题。

## 2. 主要页面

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

## 3. 特殊处理

- 历史迁移说明不再使用旧设备名作为当前运行环境名称。
- 报错文案统一描述服务器地址、端口、证书、防火墙和本地网络权限。
- “服务器 API Key”“服务器 BIN”“服务器推图”等组合统一使用服务器。
- 内部 `executionMode="nas"` 和旧存储键暂时保留兼容。
- 桌面连接页、托盘状态和连接诊断使用服务器文案；应用 ID、安装包名和数据目录
  保留兼容值。

## 4. 验证

- 主页面和交接文档不再出现面向用户的旧设备名称。
- 错误提示能正确描述服务器连接问题。
- 旧本地存储键仍可读取。
- 旧 `executionMode=nas` 配置仍能恢复。
- 相关前端和桌面端测试同步更新。
