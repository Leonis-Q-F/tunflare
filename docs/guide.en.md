# TunFlare deployment and maintenance

[Back to the README](../README.en.md) · [简体中文](guide.md)

## Remote access

The [quick start](../README.en.md#quick-start) binds to the local host. The full [docker-compose.yml](../docker-compose.yml) publishes port 8080 on all network interfaces by default. For a NAS or remote host, choose one of these methods before the first start.

- Set the initial credentials. With the full Compose file, set both `PANEL_ADMIN_USER` and `PANEL_ADMIN_PASSWORD` in a local `.env` file with mode `0600`. After the first login, clear both values and run `docker compose up -d`. Use the dashboard for later password changes.
- Use a one-time token. Set `PANEL_REQUIRE_SETUP_TOKEN: "true"` under `services.panel.environment` and leave both administrator variables empty. After startup, run `docker compose exec panel cat /data/setup.token`. Enter the token on the setup page to create the administrator. TunFlare deletes the token file after setup.

On a trusted LAN, replace `127.0.0.1` in the port mapping with the host's LAN address and open `http://<lan-ip>:8080`. For public access, use an [HTTPS reverse proxy](#reverse-proxy) and restrict access to the dashboard port to that proxy.

To store data on the host, replace `panel-data:/data` with `./data:/data`. On Linux, first run `sudo install -d -o 1000 -g 1000 -m 0700 ./data` to grant the container user access.

## Reverse proxy

When placing a trusted HTTPS reverse proxy on the same host, tighten the port mapping in [docker-compose.yml](../docker-compose.yml) to `"127.0.0.1:8080:8080"`, set `PANEL_TRUST_PROXY: "true"` under `services.panel.environment`, and run `docker compose up -d`. Preserve the original Host, overwrite forwarding headers and disable response buffering for SSE.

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

## Backup, upgrade and restore

Keep `/data/panel.db` and the matching `/data/master.key` together. If you supplied `PANEL_MASTER_KEY`, back it up separately and supply the same value on every start. Protect the archive as a secret. In-panel rollback restores remote tunnel configuration only. **Never run `docker compose down -v` on data you want to keep.**

### Backup

These commands stop the panel and local connectors, then mount the Compose volume read-only and archive its contents. If you only need a backup, run `docker compose start` after checking the archive.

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

### Upgrade

Check that the archive contains the database and any generated key. Keep the same Compose project name, volume and key, then pull the new image and verify health.

```sh
docker compose pull
docker compose up -d --wait
docker compose exec panel tunflare -healthcheck
```

### Restore

Stop the existing panel. Use a new Compose project name with an empty volume and the matching image tag. Keep this project name for subsequent Compose commands. Set `archive` to the backup path and restore any external key before startup. Verify login, credentials and configuration before retiring the old volume.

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

[Configuration source](../internal/config/config.go) · [Template](../.env.example). The full Compose file interpolates only the two bootstrap fields and `PANEL_MASTER_KEY` from `.env`. Set other overrides in `services.panel.environment`. For standalone Docker, add `--env-file .env` before the image name.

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
| `PANEL_LOG_RING_SIZE` | `500` | In-memory log lines per tunnel, 1 to 100000 |
| `PANEL_PROBE_TIMEOUT` | `5s` | Probe timeout ceiling, positive Go duration |
| `PANEL_READ_CACHE_TTL` | `30s` | Cache lifetime for read requests. Set to `0s` to disable caching. |
| `PANEL_ALLOW_LOOPBACK_PROBE` | `true` | Allow probes to loopback addresses |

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

## Credentials and security

TunFlare uses the Cloudflare API token to manage accounts, tunnels, routes and DNS. Permission checks sample up to five accounts and ten zones. TunFlare checks the token policies it can read without attempting a write. You can run the check without granting `API Tokens:Read`.

A tunnel token lets `cloudflared` connect to a single tunnel. TunFlare verifies the account and tunnel IDs and passes the token through the `TUNNEL_TOKEN` environment variable. The token stays out of command arguments.

### Security model

- Passwords use Argon2id. By default, first boot initializes `admin` / `admin` and displays a post-login warning banner until the password is changed (unauthenticated responses do not disclose default-password status). When `PANEL_REQUIRE_SETUP_TOKEN=true` is enabled, the server writes `setup.token` with mode `0600` and never prints the token to stdout or logs.
- Sessions use an `HttpOnly`, `SameSite=Lax` cookie with `Secure` over HTTPS. Login is limited to eight attempts per IP per minute.
- State-changing requests require `X-CF-Panel-Request: 1`. The browser client restricts API requests and session credentials to the page origin. The server uses Go’s `http.CrossOriginProtection` and requires `Sec-Fetch-Site` to be `same-origin` when present. Without that header, the server checks any supplied `Origin` against the scheme, host and port.
- AES-256-GCM protects stored tokens, configuration snapshots and backups. Redaction includes the current request's API token. Connector logs are filtered before streaming.
- Probes check every resolved IP and dial those addresses directly. They block link-local unicast, unspecified addresses and metadata endpoints including `100.100.100.200` and `fd00:ec2::254`. HTTP probes do not follow redirects. Private networks remain reachable. Set `PANEL_ALLOW_LOOPBACK_PROBE=false` to exclude loopback.
- The non-root [Docker image](../Dockerfile) copies `cloudflared` 2026.12.0 from an upstream image pinned by SHA-256 digest.

## Development and testing

Use Go 1.27, Node.js 22 with npm, golangci-lint v2, Make and Docker Buildx. Run the [Makefile](../Makefile) targets from the repository root.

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

Run `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build` from the repository root to build and start the panel from source.

### Browser tests

Stop the local development server first. Follow the [isolated E2E guide](E2E.md) for Docker, Chrome, conflict handling and persistence. To run the [Playwright credential tests](../e2e/profiles.cjs), use the same Bash session after section 3 with Chrome installed. Start a separate panel with a fresh anonymous volume and the guide's `fake` service. The test login below is for this disposable container only.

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
