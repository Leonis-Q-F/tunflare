import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { LayoutGroup, motion } from 'motion/react'
import { ChevronDown, Copy, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Disclosure, PageReveal, easeExpo, springSnappy } from '@/components/ui/motion'
import { client, encode, markFresh, useAction, useGet, useProfileApi } from './api'
import { Art } from './art'
import { Backups } from './changes'
import { OriginFields, originPatch } from './origin'
import { Rules } from './rules'
import { Local, Remote } from './runner'
import {
  ActionTip,
  Btn,
  Failure,
  Health,
  Loading,
  Modal,
  Notice,
  RunnerTag,
  Tag,
  TextField,
  sourceLabel,
  value,
} from './shared'
import type { Detail, Probe, Rule, Runner, Tunnel, Zone } from './types'
import { cn } from './lib/utils'

type Props = { base: string; profileKey: string; tunnels: Tunnel[]; zones: Zone[] }
type TabKey = 'rules' | 'local' | 'backups'

const tabMeta: { key: TabKey; label: string; short: string }[] = [
  { key: 'rules', label: '域名路由', short: '路由' },
  { key: 'local', label: '本机连接器', short: '连接器' },
  { key: 'backups', label: '历史版本', short: '版本' },
]

export default function TunnelDetail({ base, profileKey, tunnels, zones }: Props) {
  const { tunnelId } = useParams()
  const url = base + '/' + encode(tunnelId ?? '')
  const q = useGet<Detail>(url, profileKey)
  const nav = useNavigate()

  const status = useCallback(
    (runner: Runner) =>
      client.setQueryData<Detail>([url, profileKey], (old) => old && { ...old, runner }),
    [url, profileKey],
  )

  const [tab, setTab] = useState<TabKey>('rules')
  const [connections, show] = useState(false)
  const { refetch } = q

  useEffect(() => {
    if (!connections && tab !== 'local') return
    const id = setInterval(() => {
      if (!document.hidden) void refetch()
    }, 15000)
    return () => clearInterval(id)
  }, [connections, tab, refetch])

  if (!q.data) return q.error ? <Failure error={q.error} retry={refetch} /> : <Loading />

  const { tunnel: t, config_state: state, runner } = q.data
  const connectorCount = new Set((t.connectors ?? []).map((c) => c.client_id || c.id)).size
  const config = {
    ...state,
    rules: state.rules ?? [],
    readonly: state.readonly || t.config_src !== 'cloudflare' || state.source !== 'cloudflare',
  }
  const allTunnels = [...new Map([...tunnels, t].map((x) => [x.id, x])).values()]

  const reload = async () => {
    markFresh(url)
    await refetch({ throwOnError: true })
  }

  return (
    <PageReveal className="flex flex-col gap-5 pt-1">
      <section className="saas-surface relative isolate overflow-hidden rounded-2xl px-5 py-5 sm:px-6">
        <Art />
        <div className="relative z-10 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            {allTunnels.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="切换隧道"
                    className="group inline-flex max-w-full items-center gap-1.5 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]"
                  >
                    <h1 className="truncate text-[24px] leading-tight font-bold tracking-[-0.03em] text-foreground sm:text-[26px]">
                      {t.name}
                    </h1>
                    <ChevronDown className="size-4.5 shrink-0 text-muted-foreground transition-transform group-hover:text-foreground" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-56">
                  {allTunnels.map((item) => (
                    <DropdownMenuItem
                      key={item.id}
                      onSelect={() => {
                        if (item.id !== t.id) nav('/tunnels/' + encode(item.id))
                      }}
                    >
                      <span className="truncate">{item.name}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <h1 className="truncate text-[24px] leading-tight font-bold tracking-[-0.03em] text-foreground sm:text-[26px]">
                {t.name}
              </h1>
            )}
            <Health status={t.status} />
            {runner.mode === 'manage_and_run' && <RunnerTag runner={runner} />}
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[12.5px] text-muted-foreground">
            <button
              type="button"
              className="font-medium text-[var(--brand-accent)] hover:underline"
              onClick={() => show(true)}
            >
              {t.connections_unknown ? (
                t.connections_warning
              ) : (
                <>
                  {connectorCount} 个连接器 · {t.active_connection_count} 条连接
                </>
              )}
            </button>
            <span>·</span>
            <span>{sourceLabel(t)}</span>
            {config.version !== null && (
              <>
                <span>·</span>
                <span className="font-mono text-foreground">v{config.version}</span>
              </>
            )}
            <span>·</span>
            <ActionTip label="点击复制隧道 ID">
              <button
                type="button"
                title={t.id}
                aria-label="复制隧道 UUID"
                onClick={() =>
                  void (navigator.clipboard?.writeText(t.id) ?? Promise.reject())
                    .then(() => toast.success('已复制隧道 ID'))
                    .catch(() => toast.error('复制失败，请手动复制'))
                }
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11.5px] text-muted-foreground transition-colors hover:bg-[var(--surface-hover)] hover:text-foreground"
              >
                <code className="max-w-[120px] truncate">{t.id}</code>
                <Copy className="size-3 shrink-0" />
              </button>
            </ActionTip>
            <ActionTip label="刷新配置">
              <Btn
                variant="ghost"
                size="icon-xs"
                title="刷新配置"
                onClick={() => {
                  markFresh(url)
                  void refetch()
                }}
              >
                <RefreshCw className={q.isFetching ? 'animate-spin' : ''} />
              </Btn>
            </ActionTip>
          </div>
        </div>
      </section>

      {connections && (
        <Modal wide title="活跃连接器" close={() => show(false)}>
          <Remote data={t} />
        </Modal>
      )}

      <Failure error={q.error} retry={reload} />

      {config.readonly && (
        <Notice>
          {t.config_src === 'local'
            ? '此隧道使用本地配置，当前仅支持只读查看。'
            : state.readonly_reason || '未能读取可编辑的远程配置，请检查权限后刷新。'}
        </Notice>
      )}

      <LayoutGroup id="tunnel-detail-tabs">
        <div
          role="tablist"
          aria-label="隧道详情"
          className="flex items-center gap-1 overflow-x-auto border-b border-[var(--line)] pb-2.5"
        >
          {tabMeta.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={item.label}
                onClick={() => setTab(item.key)}
                className={cn(
                  'relative inline-flex h-9 shrink-0 items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]',
                  active
                    ? 'font-semibold text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {active && (
                  <motion.span
                    layoutId="tunnel-tab-pill"
                    transition={springSnappy}
                    className="pointer-events-none absolute inset-0 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface-solid)] shadow-[var(--specular),0_4px_12px_-4px_rgba(15,23,42,0.12)] dark:bg-white/[0.08]"
                  />
                )}
                <span className="relative z-10 hidden sm:inline">{item.label}</span>
                <span className="relative z-10 sm:hidden">{item.short}</span>
                {item.key === 'rules' && (
                  <span className="relative z-10 rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] leading-none font-semibold text-[var(--brand-accent)]">
                    {config.rules.length}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </LayoutGroup>

      <WorkspaceTabs
        key={state.config_hash}
        tab={tab}
        url={url}
        profileKey={profileKey}
        config={config}
        runner={runner}
        tunnel={t}
        zones={zones}
        reload={reload}
        onStatus={status}
      />
    </PageReveal>
  )
}

function WorkspaceTabs({
  tab,
  url,
  profileKey,
  config,
  runner,
  tunnel,
  zones,
  reload,
  onStatus,
}: {
  tab: TabKey
  url: string
  profileKey: string
  config: Detail['config_state']
  runner: Runner
  tunnel: Tunnel
  zones: Zone[]
  reload: () => Promise<void>
  onStatus: (r: Runner) => void
}) {
  const { run, busy } = useAction()
  const profileApi = useProfileApi()
  const [results, set] = useState<Record<number, Probe['results'][number]>>({})
  const [customProbeOpen, setCustomProbeOpen] = useState(false)
  const [customReport, setCustomReport] = useState<Probe>()
  const [probeAdvOpen, setProbeAdvOpen] = useState(false)

  function probe(
    body: { probe_all_rules?: boolean; service?: string; origin_request?: object },
    rule?: Rule,
  ) {
    void run(async () => {
      const res = await profileApi<Probe>(url + '/probe', 'POST', body)
      if (!rule && !body.probe_all_rules) setCustomReport(res)
      if (rule && res.results?.[0]) set({ ...results, [rule.index]: res.results[0] })
      if (body.probe_all_rules) {
        const next: typeof results = {}
        for (const r of config.rules) {
          const result = res.results?.find(
            (x) => x.hostname === r.hostname && x.path === r.path && x.service === r.service,
          )
          if (result) next[r.index] = result
        }
        set(next)
      }
      toast.success('已检测 ' + (res.results?.length ?? 0) + ' 个目标')
    })
  }

  return (
    <>
      <motion.div
        key={tab}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: easeExpo }}
        className="min-w-0"
      >
        {tab === 'rules' && (
          <Rules
            url={url}
            profileKey={profileKey}
            config={config}
            zones={zones}
            results={results}
            probe={probe}
            busy={busy}
            reload={reload}
            onOpenCustomProbe={() => {
              setCustomReport(undefined)
              setCustomProbeOpen(true)
            }}
          />
        )}

        {tab === 'local' &&
          (tunnel.config_src !== 'cloudflare' ? (
            <Remote data={tunnel} />
          ) : (
            <Local url={url} data={tunnel} runner={runner} onStatus={onStatus} />
          ))}

        {tab === 'backups' && <Backups url={url} readonly={config.readonly} reload={reload} />}
      </motion.div>

      {customProbeOpen && (
        <Modal
          wide
          title="自定义连通性探测"
          description="从当前容器网络环境探测指定内网地址。"
          close={() => setCustomProbeOpen(false)}
          busy={busy}
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              probe({
                service: value(f, 'service'),
                origin_request: originPatch(f).origin_request_patch,
              })
            }}
          >
            <TextField
              label="目标地址"
              name="service"
              required
              className="font-mono"
              placeholder="http://127.0.0.1:8080 或 https://app.internal:443"
            />
            <Disclosure title="回源探测参数" open={probeAdvOpen} onOpenChange={setProbeAdvOpen}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <OriginFields probe />
              </div>
            </Disclosure>
            <div className="flex justify-end gap-2">
              <Btn onClick={() => setCustomProbeOpen(false)} disabled={busy}>
                关闭
              </Btn>
              <Btn primary type="submit" disabled={busy}>
                {busy ? '探测中…' : '开始探测'}
              </Btn>
            </div>
          </form>

          {customReport?.results?.length ? (
            <div className="flex flex-col divide-y divide-[var(--line)] border-t border-[var(--line)] pt-3">
              {customReport.results.map((r, i) => (
                <div key={i} className="flex flex-col gap-1.5 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag tone={r.reachable ? 'good' : 'warn'}>{r.reachable ? '可达' : '异常'}</Tag>
                    <code className="font-mono text-[12.5px] text-foreground">{r.service}</code>
                  </div>
                  <p className="text-[12px] text-muted-foreground">
                    {r.protocol} · {r.latency_ms} ms · HTTP {r.status_code || '—'} · IP{' '}
                    {r.resolved_ip || '—'}
                  </p>
                  <Notice>{r.error}</Notice>
                </div>
              ))}
            </div>
          ) : null}
        </Modal>
      )}
    </>
  )
}
