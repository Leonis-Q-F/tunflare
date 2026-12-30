# TunFlare

[简体中文](README.md) · [English](README.en.md)

[![CI](https://github.com/Leonis-Q-F/tunflare/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Leonis-Q-F/tunflare/actions/workflows/ci.yml)
[![Docker image](https://github.com/Leonis-Q-F/tunflare/actions/workflows/docker-publish.yml/badge.svg?branch=main)](https://github.com/Leonis-Q-F/tunflare/pkgs/container/tunflare)
[![MIT license](https://img.shields.io/badge/License-MIT-blue)](LICENSE)

TunFlare is a self-hosted dashboard for Cloudflare Tunnel. See which service each hostname points to, check DNS records and test whether the dashboard can reach your services. You can preview route changes before saving and restore an earlier configuration.

If you already run `cloudflared` on a NAS or server, leave it there. By default, TunFlare manages your tunnels without starting another connector. You can enable a local connector for each tunnel separately.

The interface is in Simplified Chinese.

![Routes with public hostnames, target services, DNS status and connectivity results](docs/screenshots/rules-light.png)

<details>
<summary>View dark mode, token permissions, change previews and DNS checks</summary>

| Dark mode | Token permissions |
| --- | --- |
| ![Routes in dark mode](docs/screenshots/rules-dark.png) | ![Read and write permissions](docs/screenshots/verify-permissions.png) |
| Change preview | DNS checks |
| ![Changes to an origin and its timeout](docs/screenshots/diff-preview.png) | ![Conflicting and missing DNS records](docs/screenshots/dns-inspector.png) |

</details>

## Quick start

The Docker image supports `linux/amd64` and `linux/arm64`. Create a file named `compose.yaml` in an empty directory.

```yaml
services:
  panel:
    image: ghcr.io/leonis-q-f/tunflare:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:8080:8080"
    volumes:
      - panel-data:/data

volumes:
  panel-data:
```

Start TunFlare in the same directory.

```sh
docker compose up -d
```

<details>
<summary>Start with docker run</summary>

```sh
docker run -d --name tunflare --restart unless-stopped \
  -p 127.0.0.1:8080:8080 \
  -v tunflare-data:/data \
  ghcr.io/leonis-q-f/tunflare:latest
```

</details>

Open [http://127.0.0.1:8080](http://127.0.0.1:8080). The initial username and password are both `admin`. Select 立即修改密码 to change the password immediately.

These examples only accept local connections. For a NAS or remote server, [configure administrator credentials and remote access](docs/guide.en.md#remote-access) before exposing the dashboard to the network.

## Connect to Cloudflare

Create a Cloudflare API token scoped to the accounts and zones you manage. Start with the first three read permissions. Add the others as needed to edit tunnels or manage DNS.

| Permission | What it allows |
| --- | --- |
| Account Settings · Read | List accounts |
| Zone · Read | Find the zone for a hostname |
| Cloudflare Tunnel · Read | View tunnels, connectors and routes |
| Cloudflare Tunnel · Edit | Create or delete tunnels, update routes and fetch tunnel tokens |
| DNS · Read | Inspect DNS records and check for conflicts |
| DNS · Edit | Create proxied CNAME records |

Open 设置, select API 凭据 and click 添加凭据. Enter a name and the API token. For an account token, also enter the 32-character hexadecimal account ID. Check 设为当前凭据, save and click 验证权限.

[Permission checks](docs/guide.en.md#credentials-and-security) only read data. If you see 可读 · 写入待确认, check the token's edit permissions in Cloudflare.

## Add a route

Suppose your photo library runs at `http://192.168.1.20:2283` and you want to reach it at `photos.example.com`. First check that your connector can reach that address. Set up access controls for private photos.

1. Open a remotely managed tunnel. Under 域名路由, click 新增路由. Tunnels that use a local `config.yml` are read-only.
2. Enter `photos.example.com` in 公网域名. Choose `HTTP` and enter `192.168.1.20:2283` in 目标服务.
3. Leave 自动配置 DNS on to create a CNAME. Turn it off if you manage DNS separately.
4. Click 预览变更 to review the hostname and target service, then 确认并保存 to save.

If someone changes the tunnel configuration while you edit, TunFlare blocks the update and shows the differences. Reload the latest configuration and reapply your changes.

With automatic DNS enabled, TunFlare saves the route before checking DNS. If there is a conflict, **the route is saved and the existing DNS records stay intact**. After resolving the conflict, click 刷新 DNS. If the record is still missing, click 未配置 · 点击创建.

TunFlare backs up the current configuration before each save or rollback. Open 历史版本 to compare and restore tunnel configurations. A rollback leaves DNS records unchanged.

## Run a local connector

To run `cloudflared` in the TunFlare container, open 本机连接器 and enable 在本机运行连接器. Click 自动拉取 Token or enter the tunnel token manually. Click 启动 to start the connector. By default, TunFlare asks for confirmation before starting another replica if a connector is already online.

Connectivity checks run inside the TunFlare container, where `127.0.0.1` refers to the container itself. If the connector runs on a different machine, check that it can reach the service from there too.

## Maintenance

Back up the entire `/data` directory before upgrading. If you set `PANEL_MASTER_KEY`, back it up separately. You need the original key to recover credentials and configuration history.

[Reverse proxy](docs/guide.en.md#reverse-proxy) · [Backup, upgrade and restore](docs/guide.en.md#backup-upgrade-and-restore) · [Environment variables](docs/guide.en.md#environment-variables) · [Development and testing](docs/guide.en.md#development-and-testing)

Read the [contribution guidelines](AGENTS.md) before submitting changes. Report vulnerabilities privately under the [security policy](SECURITY.md). TunFlare uses the [MIT license](LICENSE).
