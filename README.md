# TunFlare

[简体中文](README.md) · [English](README.en.md)

[![CI](https://github.com/Leonis-Q-F/tunflare/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Leonis-Q-F/tunflare/actions/workflows/ci.yml)
[![Docker 镜像](https://github.com/Leonis-Q-F/tunflare/actions/workflows/docker-publish.yml/badge.svg?branch=main)](https://github.com/Leonis-Q-F/tunflare/pkgs/container/tunflare)
[![MIT 许可证](https://img.shields.io/badge/License-MIT-blue)](LICENSE)

TunFlare 是一个自托管的 Cloudflare Tunnel 管理面板。你可以在浏览器中查看每个域名指向的服务，检查 DNS 和源站连通性。修改路由时可以先预览差异，保存后也可以恢复到历史版本。

已有的 `cloudflared` 可以继续在原来的 NAS 或服务器上运行。TunFlare 默认只管理隧道，也支持在容器内运行连接器。

![TunFlare 域名路由列表，展示公网域名、目标服务、DNS 状态和探测结果](docs/screenshots/rules-light.png)

<details>
<summary>查看深色模式、权限验证、变更预览和 DNS 检查截图</summary>

| 深色模式 | 权限验证 |
| --- | --- |
| ![深色模式下的域名路由](docs/screenshots/rules-dark.png) | ![API Token 读写权限](docs/screenshots/verify-permissions.png) |
| 变更预览 | DNS 检查 |
| ![源站地址和超时设置的变更](docs/screenshots/diff-preview.png) | ![冲突和缺失的 DNS 记录](docs/screenshots/dns-inspector.png) |

</details>

## 快速开始

Docker 镜像支持 `linux/amd64` 和 `linux/arm64`。在空目录中创建 `compose.yaml`，写入以下内容。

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

在同一目录启动面板。

```sh
docker compose up -d
```

<details>
<summary>使用 docker run 启动</summary>

```sh
docker run -d --name tunflare --restart unless-stopped \
  -p 127.0.0.1:8080:8080 \
  -v tunflare-data:/data \
  ghcr.io/leonis-q-f/tunflare:latest
```

</details>

打开 [http://127.0.0.1:8080](http://127.0.0.1:8080)。首次登录的用户名和密码均为 `admin`。登录后点击「立即修改密码」。

示例仅允许本机访问。在 NAS 或远程服务器上部署时，请先[设置管理员账号和访问方式](docs/guide.md#远程访问)，避免将默认密码暴露在网络上。

## 连接 Cloudflare

在 Cloudflare 创建 API Token，只授权需要管理的账号和域名。建议先授予前三项读取权限，修改路由或管理 DNS 时再添加相应权限。

| 权限 | 用途 |
| --- | --- |
| Account Settings · Read | 列出账号 |
| Zone · Read | 查找域名所属的区域 |
| Cloudflare Tunnel · Read | 查看隧道、连接器和路由 |
| Cloudflare Tunnel · Edit | 创建或删除隧道、修改路由、获取 Tunnel Token |
| DNS · Read | 查看 DNS 记录和冲突 |
| DNS · Edit | 创建启用代理的 CNAME 记录 |

在「设置」的「API 凭据」页点击「添加凭据」，填写凭据名称和 API Token。使用账号级令牌时，还要填写 32 位十六进制的默认账号 ID。勾选「设为当前凭据」，保存后点击「验证权限」。

[验证权限](docs/guide.md#凭据与安全)时，面板只读取数据。如果结果显示「可读 · 写入待确认」，请到 Cloudflare 核对令牌的编辑权限。

## 添加域名路由

下面以相册服务为例，将 `photos.example.com` 指向内网的 `http://192.168.1.20:2283`。请先确认连接器能访问这个地址，并为私人相册设置访问权限。

1. 选择一条由 Cloudflare 远程托管的隧道，在「域名路由」中点击「新增路由」。使用本地 `config.yml` 的隧道只能查看。
2. 在「公网域名」填入 `photos.example.com`，协议选择 `HTTP`，目标服务填 `192.168.1.20:2283`。
3. 需要创建 CNAME 时保留「自动配置 DNS」。如果你自行管理 DNS，请关闭这个选项。
4. 点击「预览变更」，核对域名和目标服务后点击「确认并保存」。

如果其他人在你编辑期间修改了隧道配置，TunFlare 会停止保存并显示差异。重新加载最新配置后，再应用你的改动。

开启「自动配置 DNS」后，TunFlare 先保存路由，再检查 DNS。遇到冲突时，**路由已经保存，原有 DNS 记录保持不变**。解决冲突后点击「刷新 DNS」。如果仍缺少记录，点击「未配置 · 点击创建」。

TunFlare 在每次保存或回滚前自动备份隧道配置。你可以在「历史版本」中对比差异并恢复配置。DNS 记录需单独处理。

## 在本机运行连接器

要让 TunFlare 运行 `cloudflared`，请在「本机连接器」中开启「在本机运行连接器」。点击「自动拉取 Token」或手动填入该隧道的 Tunnel Token，再点击「启动」。如果已有连接器在线，面板默认会要求你确认是否启动额外的副本。

连通性探测始终由 TunFlare 容器发起，`127.0.0.1` 指向容器自身。如果连接器在另一台机器上，请同时检查那台机器能否访问目标服务。

## 部署与维护

升级前请备份整个 `/data` 目录。使用 `PANEL_MASTER_KEY` 时，请单独保存原密钥。恢复凭据和历史版本时需要同一把密钥。

[反向代理](docs/guide.md#反向代理) · [备份、升级与恢复](docs/guide.md#备份升级与恢复) · [环境变量](docs/guide.md#环境变量) · [开发与测试](docs/guide.md#开发与测试)

提交改动前请阅读[贡献说明](AGENTS.md)。如发现安全漏洞，请按[安全政策](SECURITY.md)私下报告。项目采用 [MIT 许可证](LICENSE)。
