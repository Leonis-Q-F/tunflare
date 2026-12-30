# TunFlare

A modern self-hosted Docker Web UI for **Cloudflare Tunnel** (`cloudflared`) — lossless ingress routing, inline DNS CNAME automation, diff rollback and optional local connectors.

[简体中文](README.md) | [English](README.en.md)

[![CI](https://github.com/Leonis-Q-F/tunflare/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Leonis-Q-F/tunflare/actions/workflows/ci.yml)
[![Docker Image](https://github.com/Leonis-Q-F/tunflare/actions/workflows/docker-publish.yml/badge.svg?branch=main)](https://github.com/Leonis-Q-F/tunflare/pkgs/container/tunflare)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue)](https://github.com/Leonis-Q-F/tunflare/blob/main/LICENSE)
[![Go 1.27](https://img.shields.io/badge/Go-1.27-00ADD8)](https://github.com/Leonis-Q-F/tunflare/blob/main/go.mod)
[![React 19](https://img.shields.io/badge/React-19-087EA4)](https://github.com/Leonis-Q-F/tunflare/blob/main/web/package.json)
[![Docker: amd64 / arm64](https://img.shields.io/badge/Docker-amd64%20%2F%20arm64-2496ED)](https://github.com/Leonis-Q-F/tunflare/blob/main/Makefile)
[![cloudflared 2026.12.0](https://img.shields.io/badge/cloudflared-2026.12.0-F38020)](https://github.com/Leonis-Q-F/tunflare/blob/main/Dockerfile)

## Overview and key features

Select a credential and account to inspect tunnels, connections and zones. The default `manage_only` mode leaves existing connectors on their hosts and never starts a local connector.

- **Ingress rules & inline DNS.** Edit individual fields on remote tunnels in a floating slide-over sheet. The panel preserves unknown JSON fields, explicit zero values and the final catch-all. Rule order changes only when you move a rule. Locally managed tunnels are read-only. Each route displays live DNS status and can automatically create a proxied CNAME on save, blocking with `409 DNS_CONFLICT` if conflicting records exist.
- **Conflict detection and rollback.** Before writing, the panel refetches the configuration and compares its version and canonical JSON SHA-256 hash with the editing baseline. A mismatch returns `409 CONFIG_CONFLICT` with the remote changes and a comparison against your proposal. Reload and reapply your changes. Each write or rollback first saves the previous configuration in SQLite.
- **Permissions and DNS inspection.** Check read and write access in one pass. Inspect all DNS records for any hostname and create a proxied CNAME only when no conflict exists.
- **Local connectors.** In `manage_only` mode, local process controls and log terminals remain hidden while remote active connections stay visible. Enabling `manage_and_run` checks active remote connections before launch, blocks startup when status is unknown, and requires explicit confirmation or high-availability replica mode when remote connectors are active. Follow redacted logs over Server-Sent Events (SSE).
- **Origin probes.** Run per-route, batch or custom-target HTTP, HTTPS and TCP connectivity checks from the panel container with address checks to mitigate SSRF. Loopback refers to the container itself.
- **Interface & deployment.** Built with React 19, Tailwind CSS, shadcn/ui (Radix UI), Motion and `cmdk`, featuring light/dark themes and a global `⌘K` / `Ctrl+K` command palette. A single Docker image per platform includes the UI, server and connector for `linux/amd64` or `linux/arm64`.

## Screenshots

All examples use synthetic data from `fakecloudflare`. The interface is in Simplified Chinese.

![Ingress rules and probe results in light mode](docs/screenshots/rules-light.png)

| Dark mode | Permission verification |
| --- | --- |
| ![Ingress rules](docs/screenshots/rules-dark.png) | ![Read and write access](docs/screenshots/verify-permissions.png) |
| **Change preview** | **DNS inspection** |
| ![Origin and timeout changes](docs/screenshots/diff-preview.png) | ![Conflicting and missing records](docs/screenshots/dns-inspector.png) |

## Architecture

```mermaid
flowchart LR
    Browser["Browser"] -->|HTTP and SSE| Panel
    subgraph Docker["Docker"]
        Panel["Go server + embedded React UI"] --> DB["SQLite in /data"]
        Panel -->|Optional process| Connector["cloudflared"]
    end
    Panel -->|API Token| API["Cloudflare API v4"]
    Connector -->|Tunnel Token| Edge["Cloudflare network"]
    Connector --> Origin["Origin services"]
    Panel -->|Probes| Origin
```

Go `net/http` serves the Vite build, `/api/v1` and `/healthz`. Pure-Go SQLite uses WAL mode in `/data/panel.db`. Mount `/data` persistently. The container runs as UID/GID `1000:1000` with `NO_AUTOUPDATE=true`.

## Quick start

Pre-built multi-architecture images (`linux/amd64` and `linux/arm64`) are published automatically to GitHub Container Registry (`ghcr.io/leonis-q-f/tunflare:latest`). No source clone or local build is required. Both methods below publish port `8080` so NAS devices and remote servers are reachable directly over the network.

### Option 1: Docker Compose (Recommended)

Create a `docker-compose.yml` with the following contents (or paste directly into Portainer, 1Panel, Dockge or a NAS Compose stack):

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

Alternatively, download the full [docker-compose.yml](docker-compose.yml) and start it:

```sh
curl -fsSLO https://raw.githubusercontent.com/Leonis-Q-F/tunflare/main/docker-compose.yml
docker compose up -d
```

To store data inside the deployment directory instead of a named volume, replace the volume entry with `- ./data:/data` (on Linux hosts, grant read/write access to UID/GID `1000:1000` first).

### Option 2: Single `docker run` command

```sh
docker volume create tunflare-data
docker run -d --name tunflare --restart unless-stopped \
  -p 8080:8080 \
  -v tunflare-data:/data \
  ghcr.io/leonis-q-f/tunflare:latest
```

For a Linux bind mount, first run `sudo install -d -o 1000 -g 1000 -m 0700 /srv/tunflare` and replace the volume mapping with `-v /srv/tunflare:/data`.

### First-time setup

Open `http://<host-ip>:8080` (or [http://127.0.0.1:8080](http://127.0.0.1:8080) locally) and sign in with the default administrator username `admin` and password `admin`.

After signing in, a top banner prompts you to change the default password. Select **立即修改密码** (or open **设置 → 安全与系统**) to set a new password of at least eight bytes. Then add a Cloudflare API Token under **设置 → API 凭据**, activate it and select **验证权限**.

**Optional hardened bootstrap for public servers**:
- **Preset initial credentials**: Before the first start, set both `PANEL_ADMIN_USER` and `PANEL_ADMIN_PASSWORD` in `.env` (mode `0600`) or `environment` to skip the default `admin` password. Remove both values and recreate the container after bootstrap.
- **One-time setup token file**: Set `PANEL_REQUIRE_SETUP_TOKEN=true` to generate `/data/setup.token` (mode `0600`, never printed to logs). Read it via `docker compose exec panel cat /data/setup.token` to create the administrator from the setup screen.

To build from source locally instead of pulling the pre-built image, run `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build` from a cloned checkout.

## Reverse proxy configuration

When placing a trusted HTTPS reverse proxy on the same host, tighten the port mapping in [docker-compose.yml](docker-compose.yml) to `"127.0.0.1:8080:8080"`, set `PANEL_TRUST_PROXY: "true"` under `services.panel.environment`, and run `docker compose up -d`. Preserve the original Host, overwrite forwarding headers and disable response buffering for SSE.

### Dynamic domains and NAS gateways

The panel uses the current page origin for API calls through gateways such as UGREEN Cloud. Browsers send `Sec-Fetch-Site: same-origin` for logins and other same-origin changes over HTTPS. Pass this header, `Origin` and `X-CF-Panel-Request` through unchanged. Never hardcode `same-origin` at the proxy. If the gateway changes the domain, open the new address and sign in again. No domain configuration or container restart is needed. You can leave `PANEL_TRUST_PROXY: "false"`.

If the proxy strips `Sec-Fetch-Site`, the panel checks `Origin` against the request scheme, host and port. In this case, configure a trusted proxy to preserve the original Host and forward the external scheme as shown below.

### Nginx

Place this location inside the HTTPS server block.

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

## Cloudflare API Token permissions

Scope the **API Token** to the accounts and zones you manage. The panel uses it for management requests to API v4.

| Permission | Purpose |
| --- | --- |
| Account: Read (Account Settings) | List accounts |
| Zone: Read | Discover authorized zones |
| Cloudflare Tunnel: Read/Edit | Read tunnels, configurations and connections. Add Edit to create or delete tunnels, update configuration or fetch a connector token. |
| DNS: Read/Edit (optional) | Read records to check conflicts. Add Edit to create a proxied CNAME. |

Verification supports User and Account API Tokens. For an Account API Token, supply the 32-digit hexadecimal default account ID. If user verification is denied, the panel retries against that account.

A single verification run discovers accounts and zones, samples tunnel access in up to five accounts and DNS access in up to ten zones, and checks available token policies for write access. It performs no trial writes and requires no additional `API Tokens:Read` grant. **Readable · Write unconfirmed** (`可读 · 写入待确认`) means reads succeeded and the available policy data leaves write access unresolved. Review the token scope before making changes.

A **Tunnel Token** runs `cloudflared` for one tunnel. Enter it under **本机连接器** or retrieve it via the API. The panel checks the account and tunnel IDs and passes the token in the child process's `TUNNEL_TOKEN` environment variable, keeping it out of command arguments.

## Security model

- Passwords use Argon2id. By default, first boot initializes `admin` / `admin` and displays a post-login warning banner until the password is changed (unauthenticated responses do not disclose default-password status). When `PANEL_REQUIRE_SETUP_TOKEN=true` is enabled, the server writes `setup.token` with mode `0600` and never prints the token to stdout or logs.
- Sessions use an `HttpOnly`, `SameSite=Lax` cookie with `Secure` over HTTPS. Login is limited to eight attempts per IP per minute.
- State-changing requests require `X-CF-Panel-Request: 1`. The browser client restricts API requests and session credentials to the page origin. The server uses Go’s `http.CrossOriginProtection` and requires `Sec-Fetch-Site` to be `same-origin` when present. Without that header, the server checks any supplied `Origin` against the scheme, host and port.
- AES-256-GCM protects stored tokens, configuration snapshots and backups. Redaction includes the current request's API token. Connector logs are filtered before streaming.
- Probes check every resolved IP and dial those addresses directly. They block link-local unicast, unspecified addresses and metadata endpoints including `100.100.100.200` and `fd00:ec2::254`. HTTP probes do not follow redirects. Private networks remain reachable. Set `PANEL_ALLOW_LOOPBACK_PROBE=false` to exclude loopback.
- The non-root [Docker image](Dockerfile) copies `cloudflared` 2026.12.0 from an upstream image pinned by SHA-256 digest.

## Backup, restore and zero-data-loss upgrade

Keep `/data/panel.db` and the matching `/data/master.key` together. If you supplied `PANEL_MASTER_KEY`, back it up separately and supply the same value on every start. Protect the archive as a secret. In-panel rollback restores remote tunnel configuration only. **Never run `docker compose down -v` on data you want to keep.**

For the supplied Compose volume, stop the panel gracefully so SQLite can checkpoint its WAL. Archive the entire volume read-only, including any remaining WAL files. This also stops local connectors, so plan for downtime.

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

**Upgrade.** Check that the archive contains the database and any generated key. Keep the same Compose project name, volume and key, then pull the new image and verify health.

```sh
docker compose pull
docker compose up -d --wait
docker compose exec panel tunflare -healthcheck
```

**Restore.** Stop the existing panel. Use a new Compose project name with an empty volume and the matching image tag. Keep this project name for subsequent Compose commands. Set `archive` to the backup path and restore any external key before startup. Verify login, credentials and configuration before retiring the old volume.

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

## Environment variables

[Configuration source](internal/config/config.go) · [Template](.env.example). Compose interpolates only the two bootstrap fields and `PANEL_MASTER_KEY` from `.env`. Set other overrides in `services.panel.environment`. For standalone Docker, add `--env-file .env` before the image name.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PANEL_LISTEN_ADDR` | `:8080` | HTTP listen address. Match the container port mapping. |
| `PANEL_DATA_DIR` | `/data` | Data directory. Falls back to `DATA_DIR` when unset or empty, then `/data`. The image explicitly sets this variable. |
| `PANEL_CF_API_BASE_URL` | `https://api.cloudflare.com/client/v4` | API base URL. Tokens go to this endpoint. Override only for trusted isolated tests. |
| `PANEL_CLOUDFLARED_BINARY` | `cloudflared` | Connector command or executable path |
| `PANEL_CA_CERT_DIR` | Empty | Allowed CA file root for probes. Empty disables custom CA files. |
| `PANEL_MASTER_KEY` | Empty | 32 raw bytes, standard Base64 of 32 bytes or 64 hex digits. Empty uses `master.key` (mode `0600`). |
| `PANEL_ADMIN_USER` | Empty | Initial username. Set together with the password. |
| `PANEL_ADMIN_PASSWORD` | Empty | Initial password. Applies only before an administrator exists. |
| `PANEL_REQUIRE_SETUP_TOKEN` | `false` | When `true`, disables default `admin` bootstrap and requires `/data/setup.token` |
| `PANEL_TRUST_PROXY` | `false` | Trust `X-Forwarded-Proto` and `X-Forwarded-For` from the proxy |
| `PANEL_SESSION_TTL` | `24h` | Session lifetime, positive Go duration |
| `PANEL_LOG_RING_SIZE` | `500` | In-memory log lines per tunnel, 1–100000 |
| `PANEL_PROBE_TIMEOUT` | `5s` | Probe timeout ceiling, positive Go duration |
| `PANEL_ALLOW_LOOPBACK_PROBE` | `true` | Allow probes to loopback addresses |

## Local development, testing and multi-architecture builds

Use Go 1.27, Node.js 22 with npm, golangci-lint v2, Make and Docker Buildx. Run the [Makefile](Makefile) targets from the repository root.

```sh
make lint
make test
make build
go test -tags embedweb ./...
PANEL_DATA_DIR="$PWD/data" PANEL_LISTEN_ADDR=127.0.0.1:18080 ./bin/tunflare
```

- `make lint` checks Go formatting, vet, golangci-lint, ESLint and TypeScript. `make test` runs `go test -race -count=1 ./...`. Integration tests use temporary SQLite databases, a local `fakecloudflare` HTTP service, live origin listeners and child processes without mocks.
- `make build-web` generates `web/dist`. `make build` runs it and builds `bin/tunflare` with `CGO_ENABLED=0` and `-tags embedweb`. The default Go build serves a placeholder page.
- `make docker-build` loads a native image. `make docker-build-multiarch` exports both Linux architectures to `dist/tunflare.oci.tar` using a Buildx builder with OCI export. Override `IMAGE`, `PLATFORMS` or `OCI_ARCHIVE` as needed.

### Browser tests

Stop the local development server first. Follow the [isolated E2E guide](docs/E2E.md) for Docker, Chrome, conflict handling and persistence. To run the [Playwright credential tests](e2e/profiles.cjs), use the same Bash session after section 3 with Chrome installed. Start a separate panel with a fresh anonymous volume and the guide's `fake` service. The test login below is for this disposable container only.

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

## Contributing, security and license

Read [AGENTS.md](AGENTS.md) before submitting a pull request. Include the relevant integration tests and E2E results. Report vulnerabilities privately under the [security policy](SECURITY.md). Distributed under the [MIT License](LICENSE).
