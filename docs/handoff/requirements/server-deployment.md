# 从服务器迁移到通用服务器

> 状态：已完成可行性评估，待确定服务器环境后执行迁移
> 交接同步：2026-12-05 CST
> 目标：把当前单容器应用从服务器迁移到用户自己的服务器
> 结论：可行，属于中等复杂度迁移，不需要重写主业务

## 1. 当前部署形态

当前应用已经是一个自包含服务：

- `Dockerfile.nas-all` 构建 Vue 前端和 Node 后端。
- Express 同时提供静态页面、`/api`、WebSocket、Cron 和任务日志。
- `STORE_MODE=local`，权威数据位于 `/data`。
- 健康接口为 `/health`。
- 业务时区固定为 `Asia/Shanghai`。

主要持久文件：

```text
tokens.json
cron-tasks.json
batch-settings.json
task-logs.jsonl
token-refresh-credentials.json
nightmare-runs.json
pushing-runs.json
```

因此不需要把应用改成多服务架构，也不需要依赖服务器专有 API。

## 2. 可行性判断

| 项目 | 评估 | 说明 |
| --- | --- | --- |
| 应用可移植性 | 高 | 单 Docker 镜像，不依赖服务器系统命令 |
| 前端迁移 | 高 | 构建产物已打包进镜像 |
| 后端迁移 | 高 | Node 24 + 本地目录即可运行 |
| 游戏 WebSocket | 中 | 服务器必须允许稳定出站 HTTPS/WSS |
| 数据迁移 | 中 | 需要完整复制 `data/` 并保持权限 |
| 账号互斥 | 中 | 切换期间必须停止服务器实例，避免双登录 |
| 公网访问 | 中 | 建议独立域名、HTTPS 和认证 |
| 定时任务 | 高 | 容器启动后由 `node-cron` 自动注册 |
| 桌面端接入 | 高 | 只需改服务器 URL 和 API Key |
| 回滚 | 中 | 必须保留旧容器、旧镜像和数据快照 |

## 3. 服务器最低建议

- Linux x86_64 或 ARM64。
- Docker 24+ 和 Compose v2。
- 2 核 CPU、2 GB 内存可运行主服务；如果部署蟠桃 Chromium 执行器，建议至少
  4 核、4 GB 运行单账号，8 GB 以上再评估多账号。
- 至少 10 GB 可用磁盘，日志保留和镜像历史另计。
- 磁盘不能使用会在长时间无访问后卸载的网络盘。
- 服务器时钟开启 NTP，容器设置 `TZ=Asia/Shanghai`。
- 允许访问游戏 HTTPS/WSS 域名。
- 有稳定公网入口时建议使用 Nginx/Caddy 反向代理并启用 HTTPS。

以上是部署建议，不代表当前服务器已经满足。实际执行前需要核对操作系统、CPU 架构、
Docker 版本、磁盘和网络。

## 4. 必须准备的环境变量

服务器 `.env` 至少需要：

```text
PORT=3000
TZ=Asia/Shanghai
NODE_ENV=production
STORE_MODE=local
DATA_DIR=/data
FRONTEND_DIR=/app/public
API_KEY=<private-api-key>
APP_AUTH_USER=<web-login-user>
APP_AUTH_PASSWORD=<web-login-password>
```

如前后端分域部署，再配置：

```text
CORS_ORIGIN=https://<frontend-domain>
```

不要把真实 `.env`、Token、BIN 或密钥提交到 Git。

## 5. 推荐部署结构

```text
/opt/xyzw/
├── compose.yaml
├── .env
├── data/
│   ├── tokens.json
│   ├── cron-tasks.json
│   ├── batch-settings.json
│   ├── task-logs.jsonl
│   ├── token-refresh-credentials.json
│   ├── nightmare-runs.json
│   └── pushing-runs.json
└── backups/
```

容器建议：

- 镜像使用固定 tag 或 digest，不使用 `latest`。
- `restart: unless-stopped`
- `init: true`
- `./data:/data`
- 健康检查 `/health`
- 日志轮转
- 只绑定反向代理需要的本地端口，不直接暴露数据库或管理接口

## 6. 迁移步骤

1. 在服务器上停止所有手动任务和服务器推图会话。
2. 停止旧容器，确保没有账号仍保持游戏连接。
3. 对 `data/` 做一致性快照并备份。
4. 把数据复制到服务器的 `/opt/xyzw/data`。
5. 校验文件数量、大小、JSON 可解析性和权限。
6. 启动服务器容器并检查 `/health`。
7. 核对账号数、启用任务数、`storage=local` 和 `activeCrons`。
8. 用单账号只读接口验证 Token 与角色身份。
9. 验证一个不会消耗资源的定时任务。
10. 更新网页入口、桌面端服务器地址和 API Key。
11. 保持服务器停止至少一个完整任务周期后再归档。

## 7. 切换风险

- 服务器和服务器同时运行会导致同一账号被双端登录或重复执行任务。
- 直接复制正在写入的 `task-logs.jsonl` 可能得到不完整尾部记录。
- `token-refresh-credentials.json`、Token 和 BIN 具有敏感性，必须加密传输和限制权限。
- 服务器若无法稳定访问游戏 WebSocket，定时任务会大量进入恢复等待。
- 反向代理若未正确转发 WebSocket/长请求，会出现界面可用但任务失败。
- 服务器时区错误会导致月度、周常和维护窗口判断偏移。
- 公网暴露且未设置认证会产生账号和 Token 风险。

## 8. 验收与回滚

上线验收：

- 健康状态正常，容器无异常重启。
- 12 个账号和 13 个启用任务的数量与迁移前一致。
- 本地数据文件权限受限且可持久化。
- 浏览器登录、API Key 和桌面端代理可用。
- 单账号日常查询、一个安全任务和一次账号锁获取通过。
- 十殿、推图和月度任务在首个窗口前检查无重复调度。

回滚条件：

- 账号数量、任务数量或数据文件不一致。
- 游戏连接持续失败。
- 出现双登录、重复购买或重复任务。
- 定时任务集中堆积或旧状态无法恢复。

回滚时必须先停止服务器容器，再恢复服务器原镜像和迁移前数据快照。不能让两个实例同时运行。

## 9. 尚缺信息

执行真实迁移前还需要用户提供或确认：

- 服务器操作系统和 CPU 架构。
- Docker/Compose 版本。
- 公网访问方式、域名和 HTTPS 终止位置。
- 是否允许把 `data/` 完整迁移。
- 服务器可用磁盘和备份位置。
- 目标端口和防火墙策略。
- 是否需要保留现有桌面端连接方式。
