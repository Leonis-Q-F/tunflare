import type { UseQueryResult } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card } from '@/components/ui/card'
import { PageReveal } from '@/components/ui/motion'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  ApiError,
  api,
  encode,
  markFresh,
  prefetchGet,
  refresh,
  retryProfiles,
  useAction,
  useGet,
  useProfileApi,
} from './api'
import {
  ActionTip,
  Blank,
  Btn,
  Check,
  Failure,
  Health,
  Input,
  Json,
  Loading,
  Modal,
  Notice,
  Panel,
  RunnerTag,
  SelectField,
  Tag,
  TextField,
  date,
  displaySource,
  health,
  modes,
  sourceLabel,
  sources,
  value,
} from './shared'
import type { Account, Audit, Detail, Items, Tunnel, TunnelList } from './types'

export function CreateTunnel({
  base,
  profileId,
  close,
}: {
  base: string
  profileId: string
  close: () => void
}) {
  const [mode, setMode] = useState<'manage_only' | 'manage_and_run'>('manage_only')
  const { run, busy } = useAction()
  const navigate = useNavigate()
  const local = mode === 'manage_and_run'

  return (
    <Modal
      title="新建隧道"
      close={close}
      busy={busy}
      description="创建由 Cloudflare 托管的隧道。"
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          void run(async () => {
            const result = await api<{
              tunnel: Tunnel
              tunnel_token_saved: boolean
              warnings: string[]
            }>(
              base,
              'POST',
              {
                name: value(f, 'name'),
                mode,
                auto_start: f.has('auto'),
                save_tunnel_token: local,
              },
              { profileId },
            )
            close()
            void refresh()
            navigate('/tunnels/' + encode(result.tunnel.id))
            if (result.warnings?.length) toast.warning(result.warnings.join(' '))
            else if (local && !result.tunnel_token_saved)
              toast.warning('请在本机连接器中配置 Tunnel Token')
          })
        }}
      >
        <TextField label="隧道名称" required name="name" placeholder="nas-prod" />
        <SelectField
          showLabel
          label="运行模式"
          value={mode}
          options={modes}
          onValueChange={(next) => setMode(next as 'manage_only' | 'manage_and_run')}
        />
        {local && (
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] p-3.5">
            <p className="text-[12.5px] text-muted-foreground">创建时自动保存该隧道的连接令牌。</p>
            <Check name="auto">容器启动时自动运行</Check>
          </div>
        )}
        <div className="mt-1 flex justify-end gap-2">
          <Btn onClick={close} disabled={busy}>
            取消
          </Btn>
          <Btn type="submit" primary disabled={busy}>
            创建隧道
          </Btn>
        </div>
      </form>
    </Modal>
  )
}

function DeleteTunnel({ tunnel, base, close }: { tunnel: Tunnel; base: string; close: () => void }) {
  const profileApi = useProfileApi()
  const [cleanup, setCleanup] = useState(false)
  const { run, busy } = useAction()

  return (
    <Modal title="删除隧道" close={close} busy={busy}>
      <div className="flex flex-col gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3">
        <strong className="text-[14px] font-semibold text-foreground">{tunnel.name}</strong>
        <code className="font-mono text-[12px] text-muted-foreground">{tunnel.id}</code>
      </div>
      <Notice error>
        删除后无法恢复，并将同时停止本机连接器。
        {tunnel.connections_unknown
          ? tunnel.connections_warning
          : tunnel.active_connection_count > 0 &&
            '当前有 ' + tunnel.active_connection_count + ' 个活跃连接，删除会中断服务。'}
      </Notice>
      <Check checked={cleanup} onChange={(e) => setCleanup(e.target.checked)}>
        同时清理远端连接（会断开现有连接器）
      </Check>
      <div className="flex justify-end gap-2">
        <Btn onClick={close} disabled={busy}>
          取消
        </Btn>
        <Btn
          danger
          disabled={busy}
          onClick={() =>
            void run(async () => {
              try {
                await profileApi(
                  base + '/' + encode(tunnel.id) + '?cleanup_connections=' + cleanup,
                  'DELETE',
                )
              } catch (error) {
                if (
                  error instanceof ApiError &&
                  (error.details as { connections_cleaned?: boolean } | null)
                    ?.connections_cleaned === true
                ) {
                  close()
                  void refresh()
                }
                throw error
              }
              close()
              void refresh()
              toast.success('已删除隧道')
            })
          }
        >
          确认删除
        </Btn>
      </div>
    </Modal>
  )
}

const actions: Record<string, string> = {
  'auth/login': '登录面板',
  'auth/setup': '初始化管理员',
  'auth/logout': '退出登录',
  'auth/password': '修改密码',
  'cloudflare/profiles': '添加凭据',
  'cloudflare/profiles/{id}': '管理凭据',
  'cloudflare/profiles/{id}/verify': '验证凭据',
  'accounts/{account}/tunnels': '新建隧道',
  'accounts/{account}/tunnels/{tunnel}': '删除隧道',
  'config/preview': '预览配置',
  config: '更新配置',
  'dns/check': '检查 DNS',
  'dns/cname': '创建代理 CNAME',
  runner: '更新连接器设置',
  'runner/start': '启动连接器',
  'runner/restart': '重启连接器',
  'runner/stop': '停止连接器',
  'backups/{backup}/preview': '对比备份',
  'backups/{backup}/rollback': '回滚配置',
  probe: '探测源站',
}

function auditKey(action: string) {
  return action
    .replace(/^(POST|PUT|DELETE) /, '')
    .replace('/api/v1/', '')
    .replace('accounts/{account}/tunnels/{tunnel}/', '')
}

function auditName(action: string) {
  return actions[auditKey(action)] ?? action
}

const noisyReadActions = new Set(['dns/check', 'config/preview', 'probe'])

export function Timeline({ limit }: { limit: number }) {
  const q = useGet<Items<Audit>>('/audit?limit=' + limit)
  const [showAll, setShowAll] = useState(false)
  const allItems = q.data?.items ?? []
  const items = showAll
    ? allItems
    : allItems.filter((a) => !noisyReadActions.has(auditKey(a.action)))
  const hiddenCount = allItems.length - items.length

  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15.5px] font-semibold tracking-[-0.015em]">操作日志</h2>
        {allItems.length > 0 && (
          <div className="flex items-center gap-2">
            {hiddenCount > 0 && !showAll && (
              <span className="text-xs text-muted-foreground">已折叠 {hiddenCount} 条检测记录</span>
            )}
            <Btn size="xs" variant="outline" onClick={() => setShowAll(!showAll)}>
              {showAll ? '仅看变更记录' : '显示全部'}
            </Btn>
          </div>
        )}
      </div>
      <Failure error={q.error} retry={q.refetch} />
      {q.isLoading ? (
        <Loading />
      ) : items.length ? (
        <ol className="timeline">
          {items.map((a) => (
            <li key={a.id}>
              <details className="group">
                <summary className="inline-flex items-center gap-2 text-[13px] font-medium text-foreground transition-colors hover:text-[var(--brand-accent)]">
                  <span>{auditName(a.action)}</span>
                  {a.detail && 'success' in a.detail && a.detail.success === false && (
                    <Tag tone="bad">失败</Tag>
                  )}
                </summary>
                <div className="mt-2.5 flex flex-col gap-2">
                  <code className="block rounded-lg bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[11.5px] text-muted-foreground">
                    {a.action} · {a.resource_type} {a.resource_id}
                  </code>
                  <Json value={a.detail} />
                </div>
              </details>
              <p className="mt-1 text-[11.5px] text-muted-foreground">
                {date(a.created_at)} · {a.actor}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        !q.error && <Blank>{allItems.length > 0 ? '暂无变更记录' : '暂无操作日志'}</Blank>
      )}
    </Panel>
  )
}

type ListStatus = { message: string; retry?: () => unknown; loading?: boolean }

export function listStatus(
  profiles: UseQueryResult,
  accounts: UseQueryResult,
  tunnels: UseQueryResult,
  active: boolean,
  selected: boolean,
): ListStatus | undefined {
  if (profiles.error) return { message: '凭据列表读取失败，请重试。', retry: retryProfiles }
  if (profiles.isPending) return { message: '正在读取凭据…', loading: true }
  if (!active) return { message: '尚未启用 Cloudflare 凭据。' }
  if (accounts.error)
    return { message: '账号读取失败，请检查账号权限或默认账号 ID。', retry: accounts.refetch }
  if (accounts.isPending) return { message: '正在读取账号…', loading: true }
  if (!selected) return { message: '未选择账号，请配置默认账号 ID 或检查账号读取权限。' }
  if (tunnels.error) {
    const status = tunnels.error instanceof ApiError ? tunnels.error.status : 0
    const message =
      status === 403
        ? '无权读取隧道，请检查当前账号的隧道权限。'
        : status === 400
          ? '凭据未启用或账号无效，请检查设置。'
          : '隧道列表请求失败，请检查网络或稍后重试。'
    return { message, retry: tunnels.refetch }
  }
  if (tunnels.isPending) return { message: '正在读取隧道…', loading: true }
}

type DashboardProps = {
  statusInfo?: ListStatus
  account?: Account
  multiple: boolean
  tunnels: UseQueryResult<TunnelList>
  reliable: boolean
  items: Tunnel[]
  base: string
  profileKey: string
  create: () => void
}

export function Dashboard({
  statusInfo,
  account,
  multiple,
  tunnels,
  reliable,
  items,
  base,
  profileKey,
  create,
}: DashboardProps) {
  const navigate = useNavigate()
  const [search, query] = useState('')
  const [status, filter] = useState('')
  const [src, source] = useState('')
  const [remove, setRemove] = useState<Tunnel>()
  const { busy, run } = useAction()

  const rows = items.filter(
    (t) =>
      (t.name + ' ' + t.id).toLowerCase().includes(search.trim().toLowerCase()) &&
      (!status || status === t.status) &&
      (!src || src === displaySource(t)),
  )

  const onlineCount = items.filter((t) => t.status === 'healthy').length
  const degradedCount = items.filter((t) => t.status === 'degraded').length
  const localRunningCount = items.filter((t) => t.runner?.status === 'running').length

  return (
    <PageReveal className="flex flex-col gap-5 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[24px] font-bold tracking-[-0.03em] text-foreground sm:text-[26px]">
            全部隧道
          </h1>
          {reliable && items.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Tag tone="neutral" dot={false}>
                共 {items.length} 条
              </Tag>
              {onlineCount > 0 && (
                <Tag tone="good" pulse>
                  {onlineCount} 在线
                </Tag>
              )}
              {degradedCount > 0 && <Tag tone="warn">{degradedCount} 降级</Tag>}
              {localRunningCount > 0 && <Tag tone="accent">{localRunningCount} 本机运行</Tag>}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <ActionTip label="刷新隧道列表">
            <Btn size="sm" disabled={busy} onClick={() => void run(() => refresh(true))}>
              <RefreshCw className={busy ? 'animate-spin' : ''} />
              <span>刷新</span>
            </Btn>
          </ActionTip>
          <Btn primary size="sm" disabled={!base} onClick={create}>
            <Plus />
            <span>新建隧道</span>
          </Btn>
        </div>
      </div>

      {statusInfo && !statusInfo.loading && (
        <Notice error={!!statusInfo.retry}>
          <div className="flex flex-wrap items-center gap-2.5">
            <span>
              {items.length > 0 && '刷新失败，保留上次结果。'}
              {statusInfo.message}
            </span>
            {statusInfo.retry && (
              <Btn size="sm" onClick={() => statusInfo.retry?.()}>
                重试
              </Btn>
            )}
            <Btn size="sm" asChild>
              <Link to="/settings">前往设置</Link>
            </Btn>
          </div>
        </Notice>
      )}

      <Notice>{tunnels.data?.warnings?.join(' ')}</Notice>

      <Card className="overflow-hidden">
        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--line)] bg-[var(--surface-subtle)] px-5 py-3">
            <div className="relative min-w-[180px] flex-1 sm:max-w-[280px]">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label="搜索隧道"
                className="h-8.5 bg-[var(--surface-solid)] pl-9"
                placeholder="搜索隧道名称或 ID"
                value={search}
                onChange={(e) => query(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SelectField
                value={status}
                label="状态"
                className="w-[128px]"
                options={{ '': '全部状态', ...health }}
                onValueChange={filter}
              />
              <SelectField
                value={src}
                label="配置来源"
                className="w-[144px]"
                options={{ '': '全部来源', ...sources }}
                onValueChange={source}
              />
            </div>
          </div>
        )}

        {statusInfo?.loading ? (
          <div className="px-5 pb-5">
            <Loading />
            <p className="text-center text-[12.5px] text-muted-foreground">{statusInfo.message}</p>
          </div>
        ) : !rows.length && items.length > 0 ? (
          <Blank>
            没有符合条件的隧道
            <Btn
              size="sm"
              onClick={() => {
                query('')
                filter('')
                source('')
              }}
            >
              清空筛选
            </Btn>
          </Blank>
        ) : !items.length ? (
          !statusInfo &&
          tunnels.isSuccess &&
          base && (
            <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
              <h3 className="text-[16px] font-semibold text-foreground">
                {tunnels.data.list_complete === false ? '列表读取不完整' : '暂无隧道'}
              </h3>
              <p className="text-[13px] text-muted-foreground">
                账号 {account?.name}{' '}
                <code className="font-mono text-foreground">{account?.id}</code>
              </p>
              {multiple && (
                <p className="text-[12.5px] text-muted-foreground">
                  可通过左侧账号菜单切换其他账号。
                </p>
              )}
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
                <Btn
                  onClick={() => {
                    markFresh(base)
                    void tunnels.refetch()
                  }}
                >
                  刷新列表
                </Btn>
                <Btn primary onClick={create}>
                  新建隧道
                </Btn>
              </div>
            </div>
          )
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>隧道</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>连接</TableHead>
                <TableHead className="hidden sm:table-cell">配置方式</TableHead>
                <TableHead className="hidden md:table-cell">本机连接器</TableHead>
                <TableHead className="w-[100px] text-right" aria-label="操作" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((t) => (
                <TableRow
                  key={t.id}
                  className="group cursor-pointer"
                  onClick={(e) => {
                    if (e.target instanceof Element && !e.target.closest('button, a'))
                      navigate('/tunnels/' + encode(t.id))
                  }}
                >
                  <TableCell>
                    <Link
                      className="font-semibold text-foreground transition-colors group-hover:text-[var(--brand-accent)]"
                      to={'/tunnels/' + encode(t.id)}
                      onMouseEnter={() =>
                        prefetchGet<Detail>(base + '/' + encode(t.id), profileKey)
                      }
                      onFocus={() => prefetchGet<Detail>(base + '/' + encode(t.id), profileKey)}
                    >
                      {t.name}
                    </Link>
                    <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{t.id}</p>
                  </TableCell>
                  <TableCell>
                    <Health status={t.status} />
                  </TableCell>
                  <TableCell className="text-[13px] text-[var(--ink-2)]">
                    {t.connections_unknown ? t.connections_warning : t.active_connection_count}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Tag dot={false}>{sourceLabel(t)}</Tag>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    {t.runner?.mode === 'manage_and_run' ? (
                      <RunnerTag runner={t.runner} />
                    ) : (
                      <span className="text-[12.5px] text-muted-foreground">未托管</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <ActionTip label={'删除 ' + t.name}>
                        <Btn
                          variant="ghost"
                          size="icon-xs"
                          disabled={t.config_src !== 'cloudflare'}
                          title={'删除 ' + t.name}
                          className="opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--bad-bg)] hover:text-[var(--bad)] disabled:opacity-0"
                          onClick={() => setRemove(t)}
                        >
                          <Trash2 className="size-3.5" />
                        </Btn>
                      </ActionTip>
                      <Btn variant="ghost" size="icon-xs" asChild>
                        <Link aria-label={'进入 ' + t.name} to={'/tunnels/' + encode(t.id)}>
                          <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--brand-accent)]" />
                        </Link>
                      </Btn>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {remove && <DeleteTunnel base={base} tunnel={remove} close={() => setRemove(undefined)} />}
    </PageReveal>
  )
}
