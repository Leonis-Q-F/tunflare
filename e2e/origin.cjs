const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { once } = require('node:events')
const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const http = require('node:http')
const https = require('node:https')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { test } = require('node:test')
const { chromium } = require('playwright')

function certificate(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tunflare-tls-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const key = join(dir, 'key.pem')
  const cert = join(dir, 'cert.pem')
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=panel.test',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' },
  )
  return { key: readFileSync(key), cert: readFileSync(cert) }
}

async function gateway(t, port) {
  const server = https.createServer(certificate(t), (req, res) => {
    const host = '127.0.0.1'
    const headers = { ...req.headers, host: host + ':' + port }
    const upstream = http.request(
      { host, port, path: req.url, method: req.method, headers },
      (reply) => {
        res.writeHead(reply.statusCode, reply.headers)
        reply.pipe(res)
        res.on('close', () => reply.destroy())
      },
    )
    upstream.on('error', () => res.writeHead(502).end())
    req.pipe(upstream)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return server.address().port
}

test('代理改写 Host 后，切换 HTTPS 域名仍可建立和注销同源会话', async (t) => {
  const port = Number(process.env.PANEL_E2E_PORT)
  assert.ok(Number.isInteger(port) && port > 1024 && port <= 65535 && port !== 8080)
  const external = await gateway(t, port)
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--no-proxy-server', '--host-resolver-rules=MAP *.test 127.0.0.1'],
  })
  t.after(() => browser.close())
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  context.setDefaultTimeout(10000)
  const page = await context.newPage()
  const button = (name) => page.getByRole('button', { name, exact: true })
  for (const domain of ['first.panel.test', 'next.gateway.test']) {
    const origin = 'https://' + domain + ':' + external
    await page.goto(origin + '/login')
    await page.locator('[name=username]').fill('qa')
    await page.locator('[name=password]').fill('isolated-qa-only')
    const login = page.waitForResponse(origin + '/api/v1/auth/login')
    await button('登录').click()
    const response = await login
    assert.equal(response.status(), 200)
    const req = response.request()
    assert.equal(await req.headerValue('origin'), origin)
    assert.equal(await req.headerValue('sec-fetch-site'), 'same-origin')
    assert.equal(await req.headerValue('sec-fetch-mode'), 'same-origin')
    const cookie = (await context.cookies(origin)).find((c) => c.name === 'cf_panel_session')
    assert.ok(cookie.secure && cookie.httpOnly && cookie.sameSite === 'Lax')
    await button('操作员菜单').waitFor()
    await page.reload()
    await button('操作员菜单').click()
    await page.getByRole('menuitem', { name: '退出登录' }).click()
    await button('登录').waitFor()
    assert.ok(!(await context.cookies(origin)).some((c) => c.name === 'cf_panel_session'))
  }
})
