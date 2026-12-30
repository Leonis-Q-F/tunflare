# TunFlare 部署与维护

[返回 README](../README.md) · [English](guide.en.md)

## 远程访问

[快速开始](../README.md#快速开始)的示例只在本机监听。仓库提供的完整 [docker-compose.yml](../docker-compose.yml) 默认在所有网络接口上发布 8080 端口。使用 NAS 或远程主机时，先选择一种初始化方式，再启动容器。

- 预设管理员。使用完整的 Compose 文件时，在同目录的 `.env` 中同时设置 `PANEL_ADMIN_USER` 和 `PANEL_ADMIN_PASSWORD`。将文件权限设为 `0600`。首次登录后清空这两项，再执行 `docker compose up -d`。以后请在面板内修改密码。
- 使用一次性令牌。在 `services.panel.environment` 中设置 `PANEL_REQUIRE_SETUP_TOKEN: "true"`，将两个管理员变量留空。启动后运行 `docker compose exec panel cat /data/setup.token`，在初始化页面输入令牌并创建管理员。创建成功后，面板会删除令牌文件。

如需在受信任的局域网访问，将端口映射中的 `127.0.0.1` 换成宿主机的局域网 IP，打开 `http://<局域网 IP>:8080`。通过公网访问时，请使用 [HTTPS 反向代理](#反向代理)，只允许代理连接面板端口。

如需将数据保存到宿主机目录，将 `panel-data:/data` 换成 `./data:/data`。Linux 上请先运行 `sudo install -d -o 1000 -g 1000 -m 0700 ./data`，让容器用户能够读写该目录。

## 反向代理

在同一宿主机上使用受信任的 HTTPS 反向代理时，建议将 [docker-compose.yml](../docker-compose.yml) 中的端口映射收紧为 `"127.0.0.1:8080:8080"`，并在 `services.panel.environment` 中设置 `PANEL_TRUST_PROXY: "true"`，再执行 `docker compose up -d`。代理需保留原始 Host，覆盖转发头，并关闭 SSE 响应缓冲。

### 动态域名与 NAS 代理

面板通过当前页面的地址访问 API。通过绿联云等 HTTPS 入口打开面板时，浏览器会为同源的登录和其他变更请求发送 `Sec-Fetch-Site: same-origin`。代理应原样传递该请求头、`Origin` 和 `X-CF-Panel-Request`，不要手动写入固定的 `same-origin`。外部域名变化后，直接打开新地址并重新登录，无需配置域名或重建容器。可保持 `PANEL_TRUST_PROXY: "false"`。

如果代理移除了 `Sec-Fetch-Site`，面板会按请求协议、主机和端口检查 `Origin`。此时请按下方示例配置受信任的代理，保留原始 Host 并传递外部协议。

### Nginx

将以下配置放入 HTTPS 站点的 server 块。

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_buffering off;
}
```

### Caddy

```caddyfile
panel.example.com {
    reverse_proxy 127.0.0.1:8080 {
        header_up Host {http.request.hostport}
        header_up X-Forwarded-Proto {scheme}
        header_up X-Forwarded-For {remote_host}
        flush_interval -1
    }
}
```

## 备份、升级与恢复

同时保留 `/data/panel.db` 和配套的 `/data/master.key`。若使用 `PANEL_MASTER_KEY`，请单独备份并在每次启动时提供原值。归档文件应按密钥的保密要求保存。面板内回滚仅恢复远程隧道配置。**需保留数据时，禁止执行 `docker compose down -v`。**

### 备份

以下命令适用于 Compose 命名卷。先停止面板，再以只读方式挂载并归档整个卷。停机期间，本机连接器也会停止。只做备份时，请在核对归档后执行 `docker compose start`。

```sh
set -e
umask 077
docker compose stop
volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$(docker compose ps -aq panel)")
test -n "$volume"
archive="$HOME/tunflare-$(date +%Y%m%d-%H%M%S).tgz"
docker run --rm -v "$volume:/data:ro" --entrypoint tar ghcr.io/leonis-q-f/tunflare:latest \
  -C /data -czf - . > "$archive"
tar -tzf "$archive"
```

### 升级

确认归档含数据库和自动生成的密钥（如有）。沿用原 Compose 项目名、卷和主密钥，拉取最新镜像并验证健康状态。

```sh
docker compose pull
docker compose up -d --wait
docker compose exec panel tunflare -healthcheck
```

### 恢复

停止现有面板，使用新的 Compose 项目名、空卷和匹配的镜像标签。后续 Compose 命令沿用此项目名。将 `archive` 设为备份路径，启动前恢复外部主密钥（如有）。登录并确认凭据和配置可用后再处理旧卷。

```sh
set -e
test -s "$archive"
export COMPOSE_PROJECT_NAME="tunflare-restore-$(date +%s)"
docker compose create panel
volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$(docker compose ps -aq panel)")
test -n "$volume"
docker run --rm -i -v "$volume:/data" --entrypoint tar ghcr.io/leonis-q-f/tunflare:latest \
  -C /data -xzf - < "$archive"
docker compose up -d --wait
docker compose exec panel tunflare -healthcheck
```

## 环境变量

[配置源码](../internal/config/config.go) · [变量模板](../.env.example)。仓库中的完整 Compose 文件只从 `.env` 引用两个管理员初始化变量和 `PANEL_MASTER_KEY`。其余变量请在 `services.panel.environment` 中设置。单独使用 Docker 时，在镜像名前添加 `--env-file .env`。

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `PANEL_LISTEN_ADDR` | `:8080` | HTTP 监听地址，需与容器端口映射一致 |
| `PANEL_DATA_DIR` | `/data` | 数据目录。未设置或为空时先读取 `DATA_DIR`，再回退至 `/data`。镜像已显式设置此变量。 |
| `PANEL_CF_API_BASE_URL` | `https://api.cloudflare.com/client/v4` | API 基础地址。面板向此地址发送令牌，仅在受信任的隔离测试中修改。 |
| `PANEL_CLOUDFLARED_BINARY` | `cloudflared` | 连接器命令名或可执行文件路径 |
| `PANEL_CA_CERT_DIR` | 空 | 探测可读取的 CA 文件根目录，留空禁用自定义 CA 文件 |
| `PANEL_MASTER_KEY` | 空 | 32 字节原值、对应的标准 Base64 或 64 位十六进制编码。留空使用 `master.key`（权限 `0600`）。 |
| `PANEL_ADMIN_USER` | 空 | 初始管理员用户名，需与密码同时设置 |
| `PANEL_ADMIN_PASSWORD` | 空 | 初始密码，仅在尚未创建管理员时生效 |
| `PANEL_REQUIRE_SETUP_TOKEN` | `false` | 设为 `true` 时禁用默认 `admin` 账号，首次启动强制校验 `/data/setup.token` |
| `PANEL_TRUST_PROXY` | `false` | 信任代理设置的 `X-Forwarded-Proto` 和 `X-Forwarded-For` |
| `PANEL_SESSION_TTL` | `24h` | 会话有效期，使用正值 Go 时长 |
| `PANEL_LOG_RING_SIZE` | `500` | 每条隧道在内存中保留的日志行数，范围为 1 至 100000 |
| `PANEL_PROBE_TIMEOUT` | `5s` | 单次探测超时上限，使用正值 Go 时长 |
| `PANEL_READ_CACHE_TTL` | `30s` | 读取请求的缓存有效期，设为 `0s` 可关闭缓存 |
| `PANEL_ALLOW_LOOPBACK_PROBE` | `true` | 允许探测回环地址 |

## 架构

```mermaid
flowchart LR
    Browser["浏览器"] -->|HTTP 与 SSE| Panel
    subgraph Docker["Docker"]
        Panel["Go 服务与内嵌 React 前端"] --> DB["/data 中的 SQLite"]
        Panel -->|可选子进程| Connector["cloudflared"]
    end
    Panel -->|API Token| API["Cloudflare API v4"]
    Connector -->|Tunnel Token| Edge["Cloudflare 网络"]
    Connector --> Origin["源站"]
    Panel -->|探测| Origin
```

Go `net/http` 提供 Vite 构建的前端、`/api/v1` 和 `/healthz`。纯 Go SQLite 以 WAL 模式读写 `/data/panel.db`。请持久化挂载 `/data`。容器以 UID/GID `1000:1000` 运行，并设置 `NO_AUTOUPDATE=true`。

## 凭据与安全

TunFlare 使用 Cloudflare API Token 管理账号、隧道、路由和 DNS。验证权限时，面板最多抽查 5 个账号的隧道和 10 个区域的 DNS，根据可读取的令牌策略判断写入权限。验证过程不执行试写，也无需额外授予 `API Tokens:Read`。

Tunnel Token 供 `cloudflared` 连接单条隧道。面板会核对账号和隧道 ID，通过环境变量 `TUNNEL_TOKEN` 传入令牌，避免在命令行参数中暴露令牌。

### 安全模型

- 密码使用 Argon2id 哈希。默认首次启动创建 `admin` / `admin` 并在登录后持续提示修改默认密码（未登录请求不暴露该状态）；启用 `PANEL_REQUIRE_SETUP_TOKEN=true` 时改为以 `0600` 权限写入 `setup.token`，标准输出和日志均不打印令牌。
- 会话 Cookie 设置 `HttpOnly` 和 `SameSite=Lax`，HTTPS 下启用 `Secure`。每个 IP 每分钟最多尝试登录 8 次。
- 变更请求必须携带 `X-CF-Panel-Request: 1`。前端限制 API 请求和会话凭据仅发往同源地址。后端使用 Go 标准库的 `http.CrossOriginProtection` 校验来源，要求 `Sec-Fetch-Site` 的值为 `same-origin`。缺少该请求头时，按请求协议、主机和端口校验已有的 `Origin`。
- 令牌、配置快照和备份使用 AES-256-GCM 加密存储。脱敏范围包括当前请求使用的 API Token。连接器日志在推送前脱敏。
- 探测会检查全部解析结果并直接连接通过检查的 IP，阻止链路本地单播地址、未指定地址及 `100.100.100.200`、`fd00:ec2::254` 等元数据地址。HTTP 探测不跟随重定向。私有网络仍可访问。设置 `PANEL_ALLOW_LOOPBACK_PROBE=false` 可禁止探测回环地址。
- [Docker 镜像](../Dockerfile) 从以 SHA-256 摘要固定的上游镜像复制 `cloudflared` 2026.12.0，以非 root 用户运行。

## 开发与测试

使用 Go 1.27、Node.js 22、npm、golangci-lint v2、Make 和 Docker Buildx。在仓库根目录运行 [Makefile](../Makefile) 中的目标。

```sh
make lint
make test
make build
go test -tags embedweb ./...
PANEL_DATA_DIR="$PWD/data" PANEL_LISTEN_ADDR=127.0.0.1:18080 ./bin/tunflare
```

- `make lint` 检查 Go 格式并运行 go vet、golangci-lint、ESLint 和 TypeScript 检查。`make test` 执行 `go test -race -count=1 ./...`。集成测试使用临时 SQLite 数据库、本地 `fakecloudflare` HTTP 服务、实际监听的源站和子进程，不使用 Mock。
- `make build-web` 生成 `web/dist`。`make build` 先构建前端，再以 `CGO_ENABLED=0` 和 `-tags embedweb` 编译 `bin/tunflare`。默认 Go 构建提供占位首页。
- `make docker-build` 将当前架构镜像载入本机。`make docker-build-multiarch` 使用支持 OCI 导出的 Buildx 构建器，将两种 Linux 架构导出到 `dist/tunflare.oci.tar`。可按需覆盖 `IMAGE`、`PLATFORMS` 和 `OCI_ARCHIVE`。

在仓库根目录运行 `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build` 可从源码构建并启动面板。

### 浏览器测试

先停止本地开发服务。按照[隔离环境端到端验收](E2E.md)验证 Docker、Chrome、冲突处理和持久化。运行 [Playwright 凭据测试](../e2e/profiles.cjs)时，请安装 Chrome，完成验收文档第 3 节后，在同一 Bash 会话中启动独立面板，使用新的匿名卷并连接文档中的 `fake` 服务。以下测试账号仅限该临时容器使用。

```bash
(
  set -e
  tools=$(mktemp -d)
  trap 'rm -rf "$tools"' EXIT
  npm install --prefix "$tools" playwright
  id=$(docker run --rm -d --network "$run" -p 127.0.0.1:18467:18467 \
    -e PANEL_LISTEN_ADDR=:18467 -e PANEL_CF_API_BASE_URL=http://fake:8787/client/v4 \
    -e PANEL_ADMIN_USER=qa -e PANEL_ADMIN_PASSWORD=isolated-qa-only "$img")
  trap 'docker stop "$id" >/dev/null; rm -rf "$tools"' EXIT
  curl -fsS --retry 8 --retry-all-errors http://127.0.0.1:18467/healthz
  NODE_PATH="$tools/node_modules" PANEL_E2E_PORT=18467 node --test e2e/profiles.cjs
)
```
