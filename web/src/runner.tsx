import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, m } from 'motion/react'
import { Play, RotateCw, Search, Square, Terminal } from 'lucide-react'
import { toast } from 'sonner'
import { Card } from '@/components/ui/card'
import { easeExpo } from '@/components/ui/motion'
import { SwitchControl } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ApiError, api, prefix, refresh, useAction, useProfileApi } from './api'
import {
  Blank,
  Btn,
  Input,
  Modal,
  Notice,
  Panel,
  RunnerTag,
  SelectField,
  Switch,
  Tag,
  TextField,
  date,
  value,
} from './shared'
import type { Connections, Items, LogEntry, Runner } from './types'

export function Remote({ data }: { data: Connections }) {
  if (data.connections_unknown) return <Notice error>{data.connections_warning}</Notice>
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-4">
        <h2 className="text-[15px] font-semibold">远端活跃连接</h2>
        <Tag tone={data.active_connection_count > 0 ? 'good' : 'neutral'} dot={false}>
          {data.active_connection_count} 条
        </Tag>
      </div>
      {data.connectors?.length ? (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {['节点', '源 IP', '版本', '建立时间', '客户端 ID'].map((k) => (
                <TableHead key={k}>{k}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.connectors.map((c, i) => (
              <TableRow key={c.id || i}>
                <TableCell className="font-medium">
                  {c.colo_name}
                  {c.is_pending_reconnect && (
                    <Tag tone="warn" className="ml-2">
                      重连中
                    </Tag>
                  )}
                </TableCell>
                <TableCell>
                  <code className="font-mono text-[12.5px]">{c.origin_ip}</code>
                </TableCell>
                <TableCell className="text-[var(--ink-2)]">{c.client_version}</TableCell>
                <TableCell className="text-muted-foreground">{date(c.opened_at)}</TableCell>
                <TableCell>
                  <code className="font-mono text-[12px] text-muted-foreground">{c.client_id}</code>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <Blank>当前无活跃远端连接</Blank>
      )}
    </Card>
  )
}

export function Process({ runner: r }: { runner: Runner }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <RunnerTag runner={r} />
        <p className="text-[12.5px] text-muted-foreground">
          PID <code className="font-mono text-foreground">{r.pid || '—'}</code> · 重启{' '}
          <strong className="text-foreground">{r.restart_count}</strong> 次 · 启动于{' '}
          {date(r.started_at)}
        </p>
      </div>
      <Notice error>{r.last_error}</Notice>
    </div>
  )
}

function Logs({ path, onStatus }: { path: string; onStatus: (r: Runner) => void }) {
  const [entries, set] = useState<LogEntry[]>([])
  const [state, connect] = useState('连接中')
  const [level, filter] = useState('')
  const [text, search] = useState('')
  const [live, scroll] = useState(true)
  const view = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    let generation = 0
    let boot = ''
    const merge = (id: string, items: LogEntry[]) => {
      set((log) => {
        const known = log[0]?.boot_id === id ? log : []
        return Array.from(new Map([...known, ...items].map((l) => [l.seq, l])).values())
          .sort((a, b) => a.seq - b.seq)
          .slice(-1000)
      })
    }
    const history = () => {
      const current = ++generation
      void api<Items<LogEntry> & { boot_id: string }>(path + '?limit=1000', 'GET')
        .then((data) => {
          if (active && current === generation && (!boot || data.boot_id === boot))
            merge(data.boot_id, data.items)
        })
        .catch(() => {
          if (active && current === generation) toast.error('无法读取历史日志')
        })
    }
    history()
    const source = new EventSource(prefix + path + '/stream', { withCredentials: true })
    source.onopen = () => {
      connect('已连接')
      boot = ''
      history()
    }
    source.onerror = () => {
      connect(source.readyState === EventSource.CLOSED ? '已断开' : '重连中')
      if (source.readyState === EventSource.CLOSED)
        void api(path + '?limit=1', 'GET').catch(() => {})
    }
    source.addEventListener('status', (e) => {
      const status: Runner = JSON.parse(e.data)
      if (boot !== status.boot_id) {
        boot = status.boot_id
        merge(boot, [])
      }
      onStatus(status)
    })
    source.addEventListener('log', (e) => {
      const entry: LogEntry = JSON.parse(e.data)
      if (entry.boot_id === boot) merge(boot, [entry])
    })
    return () => {
      active = false
      source.close()
    }
  }, [path, onStatus])

  useEffect(() => {
    if (live && view.current) view.current.scrollTop = view.current.scrollHeight
  }, [live, entries, text, level])

  const shown = entries.filter(
    (l) => (!level || l.level === level) && l.message.toLowerCase().includes(text.toLowerCase()),
  )

  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-2.5">
        <Terminal className="size-4 text-[var(--brand-accent)]" />
        <h2 className="text-[15px] font-semibold">实时日志</h2>
        <Tag tone={state === '已连接' ? 'good' : 'warn'} pulse={state === '已连接'}>
          {state}
        </Tag>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SelectField
          label="日志级别"
          value={level}
          className="w-[108px]"
          options={{ '': 'ALL', info: 'INFO', warn: 'WARN', error: 'ERROR' }}
          onValueChange={filter}
        />
        <div className="relative min-w-[160px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-9 pl-9"
            type="search"
            aria-label="搜索日志"
            placeholder="过滤日志关键词"
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <Btn size="sm" onClick={() => scroll(!live)}>
          {live ? '暂停滚动' : '恢复滚动'}
        </Btn>
        <Btn size="sm" variant="ghost" onClick={() => set([])}>
          清空
        </Btn>
      </div>
      <div role="log" aria-label="实时终端" className="terminal-box" ref={view}>
        {shown.length
          ? shown.map((l) => (
              <div key={l.seq} className={l.level}>
                <time>{date(l.timestamp)}</time> {l.level.toUpperCase()} [{l.stream}] {l.message}
              </div>
            ))
          : '暂无日志输出'}
      </div>
    </Panel>
  )
}

export function Local({
  url,
  data,
  runner: r,
  onStatus,
}: {
  url: string
  data: Connections
  runner: Runner
  onStatus: (r: Runner) => void
}) {
  const profileApi = useProfileApi()
  const path = url + '/runner'
  const { busy, run } = useAction()
  const [duplicate, set] = useState<{ action: string; data: Connections }>()
  const [clear, confirm] = useState(false)
  const local = r.mode === 'manage_and_run'
  const running = ['running', 'starting', 'backing_off'].includes(r.status)
  const remoteClients = new Set((data.connectors ?? []).map((c) => c.client_id).filter(Boolean)).size
  const showDuplicateHint =
    !r.allow_duplicate_connectors &&
    (running ? remoteClients > 1 : data.active_connection_count > 0)

  async function save(body: object) {
    const result = await profileApi<{ runner: Runner }>(path, 'PUT', { mode: r.mode, ...body })
    onStatus(result.runner)
    toast.success('连接器设置已更新')
    void refresh()
  }

  async function control(action: string, force: boolean) {
    try {
      const result = await profileApi<{ runner: Runner }>(
        path + '/' + action,
        'POST',
        force ? { force_duplicate: true } : {},
      )
      onStatus(result.runner)
      set(undefined)
      void refresh()
      toast.success('连接器操作已提交')
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'REMOTE_CONNECTOR_ACTIVE' || action === 'stop')
        throw err
      set({ action, data: (err.details as Connections) ?? data })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Panel>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold">在本机运行连接器</h2>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {local
                ? '由当前容器托管运行 cloudflared 进程。'
                : '当前仅管理云端路由，不在本机启动 cloudflared。'}
            </p>
          </div>
          <SwitchControl
            checked={local}
            disabled={busy}
            aria-label="在本机运行连接器"
            onCheckedChange={(checked) =>
              void run(() =>
                save(
                  checked
                    ? { mode: 'manage_and_run' }
                    : {
                        mode: 'manage_only',
                        auto_start: false,
                        allow_duplicate_connectors: false,
                      },
                ),
              )
            }
          />
        </div>

        <AnimatePresence initial={false}>
          {local && (
            <m.div
              key="local-controls"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.24, ease: easeExpo }}
              className="flex flex-col gap-4 overflow-hidden border-t border-[var(--line)] pt-4"
            >
              <Process runner={r} />

              {data.connections_unknown && <Notice error>{data.connections_warning}</Notice>}
              {showDuplicateHint && (
                <Notice>远端已有活跃连接器；如需高可用多副本，请开启多副本选项。</Notice>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Switch
                  checked={r.auto_start}
                  disabled={busy}
                  label="随容器自动启动"
                  description="面板重启后自动拉起当前隧道连接器。"
                  onChange={(next) => void run(() => save({ auto_start: next }))}
                />
                <Switch
                  checked={r.allow_duplicate_connectors}
                  disabled={busy}
                  label="允许高可用多副本"
                  description="远端已有在线连接器时仍允许本机并行运行。"
                  onChange={(next) => void run(() => save({ allow_duplicate_connectors: next }))}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Btn
                  primary
                  size="sm"
                  disabled={busy || running}
                  onClick={() => void run(() => control('start', false))}
                >
                  <Play className="size-3.5" />
                  <span>启动</span>
                </Btn>
                <Btn
                  size="sm"
                  disabled={busy || !running}
                  onClick={() => void run(() => control('stop', false))}
                >
                  <Square className="size-3.5" />
                  <span>停止</span>
                </Btn>
                <Btn
                  size="sm"
                  disabled={busy || !running}
                  onClick={() => void run(() => control('restart', false))}
                >
                  <RotateCw className="size-3.5" />
                  <span>重启</span>
                </Btn>
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </Panel>

      {local && (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-[15px] font-semibold">Tunnel Token</h2>
              <Tag tone={r.has_tunnel_token ? 'good' : 'neutral'}>
                {r.has_tunnel_token
                  ? (r.token_source === 'api' ? 'API 拉取' : '手动配置') + ' · ' + r.token_mask
                  : '未配置'}
              </Tag>
            </div>
            <div className="flex items-center gap-2">
              <Btn
                size="sm"
                disabled={busy}
                onClick={() => void run(() => save({ fetch_token_from_cf: true }))}
              >
                自动拉取 Token
              </Btn>
              {r.has_tunnel_token && (
                <Btn size="sm" variant="ghost" disabled={busy} onClick={() => confirm(true)}>
                  清除
                </Btn>
              )}
            </div>
          </div>

          <form
            className="flex flex-wrap items-end gap-2.5"
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              const token = value(new FormData(form), 'token')
              void run(async () => {
                await save({ tunnel_token: token })
                form.reset()
              })
            }}
          >
            <div className="min-w-[220px] flex-1">
              <TextField
                name="token"
                label="手动填入 Tunnel Token"
                type="password"
                autoComplete="off"
                required
                className="font-mono"
                placeholder="eyJ…"
              />
            </div>
            <Btn type="submit" disabled={busy}>
              保存
            </Btn>
          </form>
        </Panel>
      )}

      <Remote data={data} />

      {local && <Logs key={path} path={path + '/logs'} onStatus={onStatus} />}

      {clear && (
        <Modal title="清除 Tunnel Token" busy={busy} close={() => confirm(false)}>
          <p className="text-[13px] text-muted-foreground">
            清除后需重新获取或填写令牌才能启动本机连接器。
          </p>
          <div className="flex justify-end gap-2">
            <Btn onClick={() => confirm(false)} disabled={busy}>
              取消
            </Btn>
            <Btn
              danger
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await save({ clear_tunnel_token: true })
                  confirm(false)
                })
              }
            >
              确认清除
            </Btn>
          </div>
        </Modal>
      )}

      {duplicate && (
        <Modal wide title="确认启动高可用多副本" busy={busy} close={() => set(undefined)}>
          <Notice>远端已有在线连接器，确认后本机将以多副本模式共同承接流量。</Notice>
          <Remote data={duplicate.data} />
          <div className="flex justify-end gap-2">
            <Btn onClick={() => set(undefined)} disabled={busy}>
              取消
            </Btn>
            <Btn
              danger
              disabled={busy}
              onClick={() => void run(() => control(duplicate.action, true))}
            >
              确认本次重复启动
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  )
}
