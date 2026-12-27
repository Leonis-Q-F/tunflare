import { useMemo, useState } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Code2,
  Folder,
  GitBranch,
  Globe,
  Image,
  LockKeyhole,
  Pencil,
  PlayCircle,
  Plus,
  Radar,
  RefreshCw,
  Search,
} from 'lucide-react'
import { toast } from 'sonner'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ApiError, useAction, useProfileApi } from './api'
import { DNSModal, dnsLabels, isDnsConflict, useRuleDNS } from './dns'
import { Editor, type Target } from './editor'
import { probeOptions } from './origin'
import { ActionTip, Blank, Btn, Json, Modal, SelectField, hasProbeTargets } from './shared'
import type { Config, DNSResult, Probe, Rule, Zone } from './types'
import { cn } from './lib/utils'

type Result = Probe['results'][number]

function status(r?: Result) {
  if (!r) return 'none'
  if (r.reachable) return 'ok'
  return r.error.includes('超时') || /timeout|timed out|deadline/i.test(r.error) ? 'timeout' : 'error'
}

const filters = { '': '全部状态', ok: '正常', timeout: '超时', error: '异常', none: '未探测' }

const services = [
  [/photo|image|pic/i, Image, 'bg-[#635bff]/12 text-[#635bff] dark:text-[#818cf8]'],
  [/drive|file|doc/i, Folder, 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'],
  [/git|code/i, GitBranch, 'bg-violet-500/12 text-violet-600 dark:text-violet-400'],
  [/status|monitor|grafana/i, Activity, 'bg-amber-500/12 text-amber-600 dark:text-amber-400'],
  [/media|video/i, PlayCircle, 'bg-pink-500/12 text-pink-600 dark:text-pink-400'],
] as const

function ServiceIcon({ host }: { host: string }) {
  const matched = services.find(([pattern]) => pattern.test(host))
  const Icon = matched?.[1] ?? Globe
  const style = matched?.[2] ?? 'bg-[var(--accent-soft)] text-[var(--brand-accent)]'
  return (
    <span
      className={cn(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-[var(--line)] shadow-[var(--specular)]',
        style,
      )}
    >
      <Icon className="size-4" />
    </span>
  )
}

export function ResultLabel({ result }: { result?: Result }) {
  const state = status(result)
  if (state === 'none') {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--brand-accent)]">
        <Activity className="size-3.5 opacity-70" />
        <span>探测</span>
      </span>
    )
  }

  const tone = state === 'ok' ? 'tone-good' : 'tone-warn'
  return (
    <span
      className={cn(
        'inline-flex flex-col items-start rounded-lg border px-2.5 py-1 text-left text-[11.5px] leading-snug font-medium transition-colors',
        tone,
      )}
    >
      <span className="inline-flex items-center gap-1.5">
        <span className="size-1.5 shrink-0 rounded-full bg-[var(--tone-dot)]" />
        <span>
          {result?.status_code ? `HTTP ${result.status_code}` : filters[state]}
          {result ? ` · ${result.latency_ms} ms` : ''}
        </span>
      </span>
      {result && (result.error || result.protocol === 'https') && (
        <span className="mt-0.5 text-[10.5px] opacity-85">
          {result.protocol === 'https' ? (result.tls_verified ? 'TLS 已验证' : 'TLS 未验证') : ''}{' '}
          {result.error}
        </span>
      )}
    </span>
  )
}

function dnsToneClass(item?: DNSResult) {
  if (!item) return 'tone-neutral'
  if (item.status === 'matched') return 'tone-good'
  if (isDnsConflict(item.status)) return 'tone-bad'
  if (item.status === 'missing') return 'tone-warn'
  return 'tone-neutral'
}

type Props = {
  url: string
  profileKey: string
  config: Config
  zones: Zone[]
  results: Record<number, Result>
  probe: (body: object, rule?: Rule) => void
  busy: boolean
  reload: () => Promise<void>
  onOpenCustomProbe: () => void
}

export function Rules({
  url,
  profileKey,
  config,
  zones,
  results,
  probe,
  busy,
  reload,
  onOpenCustomProbe,
}: Props) {
  const profileApi = useProfileApi()
  const { run: runDNS, busy: dnsBusy } = useAction()
  const [editing, edit] = useState<{ target: Target; config: Config }>()
  const [dnsDetail, setDnsDetail] = useState<DNSResult>()
  const [rawOpen, setRawOpen] = useState(false)
  const [search, query] = useState('')
  const [filter, setFilter] = useState<keyof typeof filters>('')
  const { rules, catch_all, readonly } = config

  const hostnames = useMemo(
    () => rules.map((r) => r.hostname).filter((h) => h && h !== '*'),
    [rules],
  )
  const dns = useRuleDNS(url, hostnames)

  function open(target: Target) {
    edit({ target, config })
  }

  function move(index: number, step: number) {
    const order = rules.map((r) => r.index)
    order.splice(index, 1)
    order.splice(index + step, 0, index)
    open({ direct: { kind: 'reorder_rules', order } })
  }

  async function quickCreateDNS(item: DNSResult) {
    try {
      const res = await profileApi<{ created: boolean }>(url + '/dns/cname', 'POST', {
        hostname: item.hostname,
        zone_id: item.zone_id,
      })
      toast.success(res.created ? `已为 ${item.hostname} 创建代理 CNAME` : 'DNS 解析已就绪')
      await dns.refreshDNS()
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'DNS_CONFLICT') throw err
      setDnsDetail({
        ...item,
        ...(err.details as Partial<DNSResult>),
        message: err.message,
        can_create_cname: false,
      })
    }
  }

  const shown = rules.filter(
    (r) =>
      (!filter || status(results[r.index]) === filter) &&
      (r.hostname + r.path + ' ' + r.service).toLowerCase().includes(search.trim().toLowerCase()),
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1 sm:max-w-[280px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="搜索域名或目标地址"
            aria-label="搜索域名、路径或源站"
            className="h-9 bg-[var(--surface)] pl-9"
            value={search}
            onChange={(e) => query(e.target.value)}
          />
        </div>

        {Object.keys(results).length > 0 && (
          <SelectField
            label="按探测状态筛选"
            value={filter}
            options={filters}
            className="w-[126px]"
            onValueChange={(next) => setFilter(next as keyof typeof filters)}
          />
        )}

        <div className="grow" />

        {hostnames.length > 0 && (
          <ActionTip label="重新检查 DNS 记录">
            <Btn
              variant="outline"
              size="sm"
              disabled={dns.isFetching || dnsBusy}
              onClick={() => void dns.refreshDNS()}
              aria-label="刷新 DNS 状态"
            >
              <RefreshCw className={dns.isFetching ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">刷新 DNS</span>
            </Btn>
          </ActionTip>
        )}

        <ActionTip label="批量探测全部目标连通性">
          <Btn
            size="sm"
            disabled={busy || !hasProbeTargets(config)}
            onClick={() => probe({ probe_all_rules: true })}
            aria-label="检测连通性"
          >
            <Activity />
            <span className="hidden sm:inline">{busy ? '探测中…' : '批量探测'}</span>
          </Btn>
        </ActionTip>

        <ActionTip label="探测自定义内网地址">
          <Btn
            size="icon-sm"
            variant="outline"
            aria-label="自定义探测"
            onClick={onOpenCustomProbe}
          >
            <Radar className="size-4" />
          </Btn>
        </ActionTip>

        {!readonly &&
          (config.is_empty_config ? (
            <Btn primary size="sm" onClick={() => open({ direct: { kind: 'initialize_empty' } })}>
              初始化配置
            </Btn>
          ) : (
            <Btn primary size="sm" onClick={() => open('add')}>
              <Plus />
              <span>新增路由</span>
            </Btn>
          ))}
      </div>

      <Card className="overflow-hidden" aria-label="域名路由列表">
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[30%]">公网域名</TableHead>
                <TableHead className="w-9" aria-label="转发至" />
                <TableHead className="w-[26%]">目标服务</TableHead>
                <TableHead className="w-[17%]">DNS</TableHead>
                <TableHead className="w-[16%]">连通性</TableHead>
                <TableHead className="w-[100px] text-right" aria-label="操作" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => {
                const hostKey = r.hostname.trim().toLowerCase()
                const dnsItem = hostKey && hostKey !== '*' ? dns.byHost.get(hostKey) : undefined
                const canQuickCreate =
                  !readonly && dnsItem?.status === 'missing' && dnsItem.can_create_cname

                return (
                  <TableRow
                    key={r.index}
                    className={cn('group', !readonly && 'cursor-pointer')}
                    onClick={(e) => {
                      if (!readonly && e.target instanceof Element && !e.target.closest('button'))
                        open(r)
                    }}
                  >
                    <TableCell>
                      <button
                        type="button"
                        disabled={readonly}
                        onClick={() => open(r)}
                        aria-label={'编辑 ' + r.hostname + r.path}
                        className="flex min-w-0 items-center gap-3 text-left transition-colors hover:text-[var(--brand-accent)] disabled:text-foreground"
                      >
                        <ServiceIcon host={r.hostname} />
                        <span className="min-w-0">
                          <span className="block font-mono text-[13px] font-semibold break-all">
                            {r.hostname || '*'}
                          </span>
                          {r.path && (
                            <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground">
                              {r.path}
                            </span>
                          )}
                        </span>
                      </button>
                    </TableCell>

                    <TableCell className="px-1 text-muted-foreground">
                      <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[var(--brand-accent)]" />
                    </TableCell>

                    <TableCell>
                      <code className="font-mono text-[12.5px] break-all text-[var(--ink-2)]">
                        {r.service}
                      </code>
                    </TableCell>

                    <TableCell>
                      {!r.hostname || r.hostname === '*' ? (
                        <span className="text-muted-foreground">—</span>
                      ) : dns.isLoading && !dnsItem ? (
                        <span className="text-[12px] text-muted-foreground">检测中…</span>
                      ) : dnsItem ? (
                        <button
                          type="button"
                          disabled={dnsBusy}
                          title={
                            canQuickCreate
                              ? '点击一键创建代理 CNAME'
                              : dnsItem.message || dnsLabels[dnsItem.status]
                          }
                          onClick={() => {
                            if (canQuickCreate) void runDNS(() => quickCreateDNS(dnsItem))
                            else setDnsDetail(dnsItem)
                          }}
                          className={cn(
                            'inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap transition-transform duration-150 hover:-translate-y-0.5 active:scale-95 disabled:opacity-50',
                            dnsToneClass(dnsItem),
                          )}
                        >
                          <span className="size-1.5 shrink-0 rounded-full bg-[var(--tone-dot)]" />
                          <span className="truncate">
                            {canQuickCreate ? '未配置 · 点击创建' : dnsLabels[dnsItem.status]}
                          </span>
                        </button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>

                    <TableCell>
                      <button
                        type="button"
                        aria-label={'探测 ' + r.service}
                        title={'探测 ' + r.service}
                        disabled={busy}
                        onClick={() =>
                          probe(
                            { service: r.service, origin_request: probeOptions(r.origin_request) },
                            r,
                          )
                        }
                      >
                        <ResultLabel result={results[r.index]} />
                      </button>
                    </TableCell>

                    <TableCell className="text-right">
                      {!readonly && (
                        <div className="inline-flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                          {rules.length > 1 && (
                            <>
                              <ActionTip label="上移">
                                <Btn
                                  variant="ghost"
                                  size="icon-xs"
                                  title="上移"
                                  disabled={!r.index}
                                  onClick={() => move(r.index, -1)}
                                >
                                  <ArrowUp />
                                </Btn>
                              </ActionTip>
                              <ActionTip label="下移">
                                <Btn
                                  variant="ghost"
                                  size="icon-xs"
                                  title="下移"
                                  disabled={r.index === rules.length - 1}
                                  onClick={() => move(r.index, 1)}
                                >
                                  <ArrowDown />
                                </Btn>
                              </ActionTip>
                            </>
                          )}
                          <ActionTip label="编辑">
                            <Btn variant="ghost" size="icon-xs" title="编辑" onClick={() => open(r)}>
                              <Pencil />
                            </Btn>
                          </ActionTip>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        <div className="divide-y divide-[var(--line)] md:hidden">
          {shown.map((r) => {
            const hostKey = r.hostname.trim().toLowerCase()
            const dnsItem = hostKey && hostKey !== '*' ? dns.byHost.get(hostKey) : undefined
            const canQuickCreate =
              !readonly && dnsItem?.status === 'missing' && dnsItem.can_create_cname

            return (
              <div
                key={r.index}
                className={cn(
                  'flex flex-col gap-3 p-4 transition-colors',
                  !readonly && 'cursor-pointer active:bg-[var(--surface-hover)]',
                )}
                onClick={(e) => {
                  if (!readonly && e.target instanceof Element && !e.target.closest('button')) open(r)
                }}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <button
                    type="button"
                    disabled={readonly}
                    onClick={() => open(r)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <ServiceIcon host={r.hostname} />
                    <span className="min-w-0">
                      <span className="block font-mono text-[13.5px] font-semibold break-all text-foreground">
                        {r.hostname || '*'}
                      </span>
                      {r.path && (
                        <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground">
                          {r.path}
                        </span>
                      )}
                    </span>
                  </button>
                  {!readonly && (
                    <Btn variant="ghost" size="icon-xs" title="编辑" onClick={() => open(r)}>
                      <Pencil />
                    </Btn>
                  )}
                </div>

                <div className="pl-12 font-mono text-[12px] break-all text-muted-foreground">
                  {r.service}
                </div>

                <div className="flex flex-wrap items-center gap-2 pl-12">
                  {r.hostname &&
                    r.hostname !== '*' &&
                    (dns.isLoading && !dnsItem ? (
                      <span className="text-[11.5px] text-muted-foreground">DNS 检测中…</span>
                    ) : dnsItem ? (
                      <button
                        type="button"
                        disabled={dnsBusy}
                        onClick={() => {
                          if (canQuickCreate) void runDNS(() => quickCreateDNS(dnsItem))
                          else setDnsDetail(dnsItem)
                        }}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap',
                          dnsToneClass(dnsItem),
                        )}
                      >
                        <span className="size-1.5 shrink-0 rounded-full bg-[var(--tone-dot)]" />
                        <span>{canQuickCreate ? '未配置 · 点击创建' : dnsLabels[dnsItem.status]}</span>
                      </button>
                    ) : null)}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      probe(
                        { service: r.service, origin_request: probeOptions(r.origin_request) },
                        r,
                      )
                    }
                  >
                    <ResultLabel result={results[r.index]} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        {!shown.length && (
          <Blank>
            {!rules.length ? '暂无域名路由' : '未找到匹配路由'}
            {(filter || search) && (
              <Btn
                variant="link"
                size="sm"
                onClick={() => {
                  query('')
                  setFilter('')
                }}
              >
                清除筛选
              </Btn>
            )}
          </Blank>
        )}

        {catch_all?.service && (
          <button
            type="button"
            disabled={readonly}
            onClick={() => open('fallback')}
            className="flex w-full flex-wrap items-center gap-2.5 border-t border-[var(--line)] bg-[var(--surface-subtle)] px-5 py-3 text-left text-[12.5px] text-muted-foreground transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--brand-accent)] disabled:hover:bg-[var(--surface-subtle)] disabled:hover:text-muted-foreground"
          >
            <LockKeyhole className="size-3.5 shrink-0" />
            <span>未匹配默认响应</span>
            <ArrowRight className="size-3.5 shrink-0 opacity-55" />
            <code className="font-mono font-semibold text-foreground">
              {catch_all.service.replace('http_status:', 'HTTP ')}
            </code>
            <span className="grow" />
            {!readonly && <Pencil className="size-3.5 shrink-0 opacity-70" />}
          </button>
        )}
      </Card>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-[12px] text-muted-foreground">
        <span aria-live="polite">
          {filter || search ? '显示 ' + shown.length + ' / ' : '共 '}
          {rules.length} 条路由
        </span>
        {dns.targetCname && (
          <span>
            CNAME 目标 <code className="font-mono text-foreground">{dns.targetCname}</code>
          </span>
        )}
        <span className="grow" />
        {config.top_level_unknown_fields?.length > 0 && (
          <button
            type="button"
            onClick={() => setRawOpen(true)}
            className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground transition-colors hover:text-[var(--brand-accent)]"
          >
            <Code2 className="size-3.5" />
            <span>原始配置</span>
          </button>
        )}
      </div>

      {rawOpen && (
        <Modal wide title="原始配置（只读）" close={() => setRawOpen(false)}>
          <p className="text-[12.5px] text-muted-foreground">
            包含保留的顶层字段（{config.top_level_unknown_fields.join(', ')}），编辑路由时将无损保留。
          </p>
          <Json value={config.raw_config_redacted} />
        </Modal>
      )}

      {dnsDetail && (
        <DNSModal
          url={url}
          item={dnsDetail}
          targetCname={dns.targetCname}
          readonly={readonly}
          onUpdated={dns.refreshDNS}
          close={() => setDnsDetail(undefined)}
        />
      )}

      {editing && (
        <Editor
          {...editing}
          failed={
            typeof editing.target === 'object' &&
            'index' in editing.target &&
            results[editing.target.index]?.reachable === false
          }
          url={url}
          profileKey={profileKey}
          zones={zones}
          close={() => edit(undefined)}
          reload={reload}
        />
      )}
    </div>
  )
}
