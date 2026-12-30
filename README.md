# TunFlare

现代自托管 **Cloudflare Tunnel**（`cloudflared`）Docker 管理面板，支持无损域名路由编辑、内联 DNS 自动配置、差异预览回滚与可选本机连接器运行。

[简体中文](README.md) | [English](README.en.md)

[![CI](https://github.com/Leonis-Q-F/tunflare/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Leonis-Q-F/tunflare/actions/workflows/ci.yml)
[![Docker Image](https://github.com/Leonis-Q-F/tunflare/actions/workflows/docker-publish.yml/badge.svg?branch=main)](https://github.com/Leonis-Q-F/tunflare/pkgs/container/tunflare)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue)](https://github.com/Leonis-Q-F/tunflare/blob/main/LICENSE)
[![Go 1.27](https://img.shields.io/badge/Go-1.27-00ADD8)](https://github.com/Leonis-Q-F/tunflare/blob/main/go.mod)
[![React 19](https://img.shields.io/badge/React-19-087EA4)](https://github.com/Leonis-Q-F/tunflare/blob/main/web/package.json)
[![Docker: amd64 / arm64](https://img.shields.io/badge/Docker-amd64%20%2F%20arm64-2496ED)](https://github.com/Leonis-Q-F/tunflare/blob/main/Makefile)
[![cloudflared 2026.12.0](https://img.shields.io/badge/cloudflared-2026.12.0-F38020)](https://github.com/Leonis-Q-F/tunflare/blob/main/Dockerfile)

## 概览与主要功能

选择凭据和账号后，即可查看隧道、连接和区域。默认的 `manage_only` 模式保留原主机上的连接器，不启动本机连接器。

- **域名路由与内联 DNS**。通过右侧抽屉逐字段编辑远程托管隧道路由，保留未知 JSON 字段、显式零值和末尾默认响应规则，仅在手动调整顺序时改变匹配顺序。本地配置隧道只读。每条路由直接展示 DNS 状态，保存时可按需自动创建启用代理的 CNAME，存在冲突记录时返回 `409 DNS_CONFLICT` 并列出冲突详情。
- **冲突检测与历史回滚**。写入前重新读取远端配置，核对版本号和规范化 JSON 的 SHA-256。任一项变化时返回 `409 CONFIG_CONFLICT`，展示远端变更以及待提交内容与远端的差异。重新加载后再应用修改。每次写入或回滚前，面板自动将原配置备份到 SQLite。
- **权限验证与 DNS 检查**。一次验证同时报告读写权限；可查看域名下的全部现有 DNS 记录，仅在无冲突时创建代理 CNAME。
- **本机连接器**。默认 `manage_only` 模式下隐藏本机进程控制与空白日志终端，仅展示远端活跃连接；切换至 `manage_and_run` 模式后展开进程控制、Tunnel Token 与脱敏 SSE 实时日志，启动前自动检查远端活跃连接并防止误启重复副本。
- **连通性探测**。支持逐条路由探测、批量探测与自定义内网地址探测（HTTP、HTTPS、TCP），通过解析结果校验降低 SSRF 风险。回环地址指向容器自身。
- **界面与部署**。前端基于 React 19、Tailwind CSS、shadcn/ui（Radix UI）、Motion 与 `cmdk` 构建，支持浅色 / 深色主题与 `⌘K` / `Ctrl+K` 全局命令面板。`linux/amd64` 和 `linux/arm64` 镜像均内嵌前端、服务端与连接器，单容器运行。

## 界面截图

以下简体中文界面截图均使用 `fakecloudflare` 生成的测试数据。

![浅色模式下的转发规则与探测结果](docs/screenshots/rules-light.png)

| 深色模式 | 权限验证 |
| --- | --- |
| ![转发规则](docs/screenshots/rules-dark.png) | ![读写权限](docs/screenshots/verify-permissions.png) |
| **变更预览** | **DNS 检查** |
| ![源站与超时变更](docs/screenshots/diff-preview.png) | ![冲突与缺失记录](docs/screenshots/dns-inspector.png) |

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

## 快速开始

预构建多架构镜像（`linux/amd64` 与 `linux/arm64`）已自动发布至 GitHub Container Registry（`ghcr.io/leonis-q-f/tunflare:latest`），无需下载源码或本地编译。以下两种方式均默认映射宿主机 `8080` 端口，方便局域网 NAS 与远程服务器直接访问。

### 方式一：Docker Compose（推荐）

新建 `docker-compose.yml` 并填入以下内容（也可直接粘贴至 Portainer、1Panel、Dockge 或 NAS 的 Compose 编排面板）：

```yaml
services:
  panel:
    image: ghcr.io/leonis-q-f/tunflare:latest
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      PANEL_TRUST_PROXY: "false"
      PANEL_REQUIRE_SETUP_TOKEN: "false"
      PANEL_ADMIN_USER: ${PANEL_ADMIN_USER:-}
      PANEL_ADMIN_PASSWORD: ${PANEL_ADMIN_PASSWORD:-}
      PANEL_MASTER_KEY: ${PANEL_MASTER_KEY:-}
    volumes:
      - panel-data:/data

volumes:
  panel-data:
```

也可以直接下载仓库中的完整 [docker-compose.yml](docker-compose.yml) 并启动：

```sh
curl -fsSLO https://raw.githubusercontent.com/Leonis-Q-F/tunflare/main/docker-compose.yml
docker compose up -d
```

若希望将数据保存在当前部署目录下，可将 `volumes` 替换为 `- ./data:/data`（在通用 Linux 宿主机上需先确保 UID/GID `1000:1000` 对该目录具备读写权限）。

### 方式二：单条 `docker run` 命令

```sh
docker volume create tunflare-data
docker run -d --name tunflare --restart unless-stopped \
  -p 8080:8080 \
  -v tunflare-data:/data \
  ghcr.io/leonis-q-f/tunflare:latest
```

若在 Linux 上绑定挂载宿主机目录，先运行 `sudo install -d -o 1000 -g 1000 -m 0700 /srv/tunflare`，将卷映射替换为 `-v /srv/tunflare:/data`。

### 首次登录与配置

启动后直接在浏览器打开 `http://<设备IP>:8080`（本机为 [http://127.0.0.1:8080](http://127.0.0.1:8080)），使用默认管理员账号 `admin`、密码 `admin` 登录。

登录成功后页面顶部会提示修改默认密码，请点击「立即修改密码」（或进入「设置 → 安全与系统」）设置至少 8 字节的新密码。随后在「设置 → API 凭据」中添加并启用 Cloudflare API Token，点击「验证权限」即可管理隧道。

**公网部署可选加固初始化**：
- **预设初始账密**：首次启动前在 `.env`（权限 `0600`）或 `environment` 中同时设置 `PANEL_ADMIN_USER` 与 `PANEL_ADMIN_PASSWORD`，跳过默认 `admin` 密码。初始化完成后清空这两项并重建容器。
- **启用一次性令牌文件**：设置 `PANEL_REQUIRE_SETUP_TOKEN=true`，容器将生成 `/data/setup.token`（权限 `0600`，不输出到日志），通过 `docker compose exec panel cat /data/setup.token` 读取后在初始化页面创建管理员。

如需从源码本地构建，可在克隆仓库后执行 `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`。

## 反向代理配置

在同一宿主机上使用受信任的 HTTPS 反向代理时，建议将 [docker-compose.yml](docker-compose.yml) 中的端口映射收紧为 `"127.0.0.1:8080:8080"`，并在 `services.panel.environment` 中设置 `PANEL_TRUST_PROXY: "true"`，再执行 `docker compose up -d`。代理需保留原始 Host，覆盖转发头，并关闭 SSE 响应缓冲。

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

## Cloudflare API Token 权限

将 **API Token** 的权限限定在需要管理的账号和区域。面板使用该令牌调用 API v4 执行管理操作。

| 权限 | 用途 |
| --- | --- |
| Account: Read（Account Settings） | 列出账号 |
| Zone: Read | 查找授权区域 |
| Cloudflare Tunnel: Read/Edit | Read 用于查看隧道、配置和连接。创建或删除隧道、修改配置、获取连接器令牌需要 Edit。 |
| DNS: Read/Edit（可选） | Read 用于读取记录并检查冲突。创建启用代理的 CNAME 需要 Edit。 |

支持用户级和账号级 API Token。使用账号级令牌时，请填写 32 位十六进制默认账号 ID。用户级验证被拒绝后，面板会转为验证该账号的令牌。

一次验证会读取账号和区域列表，抽查最多 5 个账号的隧道和 10 个区域的 DNS，并结合可读取的令牌策略判断写入权限。验证过程不执行试写，无需额外授予 `API Tokens:Read`。**可读 · 写入待确认**（Readable · Write unconfirmed）表示读取成功，现有策略信息无法确认写入权限。修改前请核对令牌授权范围。

**Tunnel Token** 用于运行单条隧道的 `cloudflared` 连接器。在「本机连接器」中输入或通过 API 获取。面板核对账号和隧道 ID，通过子进程的 `TUNNEL_TOKEN` 环境变量传入令牌，命令行参数中不含令牌。

## 安全模型

- 密码使用 Argon2id 哈希。默认首次启动创建 `admin` / `admin` 并在登录后持续提示修改默认密码（未登录请求不暴露该状态）；启用 `PANEL_REQUIRE_SETUP_TOKEN=true` 时改为以 `0600` 权限写入 `setup.token`，标准输出和日志均不打印令牌。
- 会话 Cookie 设置 `HttpOnly` 和 `SameSite=Lax`，HTTPS 下启用 `Secure`。每个 IP 每分钟最多尝试登录 8 次。
- 变更请求必须携带 `X-CF-Panel-Request: 1`。前端限制 API 请求和会话凭据仅发往同源地址。后端使用 Go 标准库的 `http.CrossOriginProtection` 校验来源，要求 `Sec-Fetch-Site` 的值为 `same-origin`。缺少该请求头时，按请求协议、主机和端口校验已有的 `Origin`。
- 令牌、配置快照和备份使用 AES-256-GCM 加密存储。脱敏范围包括当前请求使用的 API Token。连接器日志在推送前脱敏。
- 探测会检查全部解析结果并直接连接通过检查的 IP，阻止链路本地单播地址、未指定地址及 `100.100.100.200`、`fd00:ec2::254` 等元数据地址。HTTP 探测不跟随重定向。私有网络仍可访问。设置 `PANEL_ALLOW_LOOPBACK_PROBE=false` 可禁止探测回环地址。
- [Docker 镜像](Dockerfile) 从以 SHA-256 摘要固定的上游镜像复制 `cloudflared` 2026.12.0，以非 root 用户运行。

## 备份、恢复与无损升级

同时保留 `/data/panel.db` 和配套的 `/data/master.key`。若使用 `PANEL_MASTER_KEY`，请单独备份并在每次启动时提供原值。归档文件应按密钥的保密要求保存。面板内回滚仅恢复远程隧道配置。**需保留数据时，禁止执行 `docker compose down -v`。**

使用随附的 Compose 命名卷时，先正常停机，让 SQLite 在关闭时执行 WAL 检查点操作。以只读方式挂载并归档整个卷，包括可能残留的 WAL 文件。停机会同时停止本机连接器，请预留维护时间。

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

**升级**。确认归档含数据库和自动生成的密钥（如有）。沿用原 Compose 项目名、卷和主密钥，拉取最新镜像并验证健康状态。

```sh
docker compose pull
docker compose up -d --wait
docker compose exec panel tunflare -healthcheck
```

**恢复**。停止现有面板，使用新的 Compose 项目名、空卷和匹配的镜像标签。后续 Compose 命令沿用此项目名。将 `archive` 设为备份路径，启动前恢复外部主密钥（如有）。登录并确认凭据和配置可用后再处理旧卷。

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

[配置源码](internal/config/config.go) · [变量模板](.env.example)。随附的 Compose 文件只从 `.env` 引用两个管理员初始化变量和 `PANEL_MASTER_KEY`。其余变量请在 `services.panel.environment` 中设置。单独使用 Docker 时，在镜像名前添加 `--env-file .env`。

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
| `PANEL_ALLOW_LOOPBACK_PROBE` | `true` | 允许探测回环地址 |

## 本地开发、测试与多架构构建

使用 Go 1.27、Node.js 22、npm、golangci-lint v2、Make 和 Docker Buildx。在仓库根目录运行 [Makefile](Makefile) 中的目标。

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

### 浏览器测试

先停止本地开发服务。按照[隔离环境端到端验收](docs/E2E.md)验证 Docker、Chrome、冲突处理和持久化。运行 [Playwright 凭据测试](e2e/profiles.cjs)时，请安装 Chrome，完成验收文档第 3 节后，在同一 Bash 会话中启动独立面板，使用新的匿名卷并连接文档中的 `fake` 服务。以下测试账号仅限该临时容器使用。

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

## 贡献、安全与许可

提交拉取请求前请阅读 [AGENTS.md](AGENTS.md)，附上相关集成测试和端到端验收结果。请按照[安全政策](SECURITY.md)私下报告漏洞。项目采用 [MIT 许可证](LICENSE)。
