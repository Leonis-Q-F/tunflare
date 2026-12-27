import { useState, type ReactNode } from 'react'
import { History } from 'lucide-react'
import { toast } from 'sonner'
import { Disclosure } from '@/components/ui/motion'
import { ApiError, refresh, useAction, useGet, useProfileApi } from './api'
import {
  Blank,
  Btn,
  Failure,
  Loading,
  Modal,
  Notice,
  Panel,
  Tag,
  TextField,
  date,
  value,
} from './shared'
import type { Backup, BackupPreview, Conflict, Diff, Items } from './types'

const names: Record<string, string> = {
  hostname: '公网域名',
  path: '路径',
  service: '源站地址',
  index: '规则索引',
  order: '匹配顺序',
  noTLSVerify: '跳过 HTTPS 证书校验',
  httpHostHeader: 'HTTP Host 头',
  originServerName: 'TLS SNI',
  connectTimeout: '连接超时（秒）',
  tlsTimeout: 'TLS 超时（秒）',
  keepAliveTimeout: 'Keep-Alive 超时（秒）',
  tcpKeepAlive: 'TCP Keep-Alive（秒）',
  keepAliveConnections: '最大空闲连接数',
  disableChunkedEncoding: '禁用分块传输',
  http2Origin: 'HTTP/2 回源',
  caPool: '自定义 CA 路径',
  noHappyEyeballs: '禁用 Happy Eyeballs',
  proxyType: '代理类型',
}

function flatten(input: unknown, prefix: string): Record<string, string> {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    return Object.assign(
      {},
      ...Object.entries(input).map(([key, v]) => flatten(v, prefix ? prefix + '.' + key : key)),
    )
  }
  return { [prefix]: typeof input === 'string' ? input || '空值' : JSON.stringify(input) }
}

export function Fields({ before, after }: { before: unknown; after: unknown }) {
  const a = flatten(before ?? {}, '')
  const b = flatten(after ?? {}, '')
  return (
    <div className="flex flex-col gap-3">
      {[...new Set([...Object.keys(a), ...Object.keys(b)])].map(
        (k) =>
          a[k] !== b[k] && (
            <div className="flex flex-col gap-1.5" key={k}>
              <div className="text-[12.5px] font-medium text-[var(--ink-2)]">
                {names[k.split('.').pop() ?? ''] || k || '内容'}
              </div>
              <div className="overflow-hidden rounded-xl border border-[var(--line)] font-mono text-[12.5px]">
                <div className="flex gap-3 bg-[var(--surface-subtle)] px-3 py-2 text-muted-foreground">
                  <span className="w-6 shrink-0 font-sans text-[11.5px]">原</span>
                  <span className="break-all">{a[k] ?? '未设置'}</span>
                </div>
                <div className="flex gap-3 bg-[var(--ok-bg)] px-3 py-2 text-[var(--ok)]">
                  <span className="w-6 shrink-0 font-sans text-[11.5px]">新</span>
                  <span className="break-all">{b[k] ?? '已移除'}</span>
                </div>
              </div>
            </div>
          ),
      )}
    </div>
  )
}

export function DiffView({ diff, children }: { diff?: Diff | null; children?: ReactNode }) {
  const [jsonOpen, setJsonOpen] = useState(false)
  if (!diff) return <p className="text-[13px] text-muted-foreground">没有可用的差异记录</p>
  return (
    <div className="flex flex-col gap-4">
      <div className="text-[14px] font-semibold text-foreground">{diff.summary}</div>
      {children ??
        diff.rule_changes?.map((c, i) => (
          <div key={i} className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-foreground">
              {c.description || c.kind} {c.hostname}
              {c.path}
            </h3>
            <Fields before={c.before} after={c.after} />
          </div>
        ))}
      <Disclosure title="完整 JSON 差异" open={jsonOpen} onOpenChange={setJsonOpen}>
        <pre className="m-0 border-0 bg-transparent p-0">
          {diff.unified_json_diff?.split('\n').map((s, i) => (
            <span
              key={i}
              className={
                s.startsWith('+')
                  ? 'block bg-[var(--ok-bg)] px-1.5 text-[var(--ok)]'
                  : s.startsWith('-')
                    ? 'block bg-[var(--bad-bg)] px-1.5 text-[var(--bad)]'
                    : 'block px-1.5 text-[var(--ink-2)]'
              }
            >
              {s + '\n'}
            </span>
          ))}
        </pre>
      </Disclosure>
    </div>
  )
}

export function conflictOf(error: unknown) {
  if (error instanceof ApiError && error.code === 'CONFIG_CONFLICT')
    return (error.details ?? {}) as Conflict
  throw error
}

export function handleWriteError(error: unknown, block: (conflict: Conflict) => void) {
  if (!(error instanceof ApiError) || error.code !== 'UPSTREAM_ERROR') {
    block(conflictOf(error))
    return
  }
  const warnings = (error.details as { warnings?: unknown } | null)?.warnings
  if (
    !Array.isArray(warnings) ||
    !warnings.length ||
    !warnings.every((w) => typeof w === 'string' && w.trim())
  )
    throw error
  toast.error(error.message, { description: warnings.join(' '), duration: 10000 })
}

export function ConflictView({ data, reload }: { data: Conflict; reload: () => Promise<void> }) {
  const { run, busy } = useAction()
  const [driftOpen, setDriftOpen] = useState(true)
  const [compareOpen, setCompareOpen] = useState(true)

  return (
    <div className="flex flex-col gap-4">
      <Notice error>
        远端配置已更新（v{data.base_version} → v{data.remote_version}），请重新加载后再提交。
      </Notice>
      <Disclosure title="远端最新变更" open={driftOpen} onOpenChange={setDriftOpen}>
        <div className="max-h-[26dvh] overflow-y-auto">
          <DiffView diff={data.remote_drift_diff} />
        </div>
      </Disclosure>
      <Disclosure title="你的变更与远端配置对比" open={compareOpen} onOpenChange={setCompareOpen}>
        <div className="max-h-[26dvh] overflow-y-auto">
          <DiffView diff={data.proposed_vs_remote_diff} />
        </div>
      </Disclosure>
      <Btn primary disabled={busy} onClick={() => void run(reload)} className="w-full">
        重新加载远端最新配置
      </Btn>
    </div>
  )
}

const sources = { pre_update: '更新前', pre_rollback: '回滚前', manual: '手动' }

export function Backups({
  url,
  readonly,
  reload,
}: {
  url: string
  readonly: boolean
  reload: () => Promise<void>
}) {
  const profileApi = useProfileApi()
  const path = url + '/backups'
  const q = useGet<Items<Backup>>(path)
  const [preview, set] = useState<BackupPreview>()
  const [conflict, block] = useState<Conflict>()
  const { run, busy } = useAction()

  const close = () => {
    set(undefined)
    block(undefined)
  }

  return (
    <Panel>
      <div>
        <h2 className="text-[15px] font-semibold">历史版本</h2>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          每次保存或回滚前自动创建快照。
        </p>
      </div>
      <Failure error={q.error} retry={q.refetch} />
      {q.isLoading ? (
        <Loading />
      ) : !q.data?.items?.length ? (
        <Blank>暂无备份</Blank>
      ) : (
        <div className="flex flex-col gap-3">
          {q.data.items.map((b) => (
            <div
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3.5 transition-colors hover:border-[var(--line-strong)]"
            >
              <div className="min-w-0 grow space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <History className="size-4 text-[var(--brand-accent)]" />
                  <strong className="text-[13.5px] font-semibold text-foreground">
                    {b.remote_version === null ? '未初始化' : 'v' + b.remote_version}
                  </strong>
                  <Tag tone={b.source === 'pre_rollback' ? 'warn' : 'accent'}>
                    {sources[b.source]}
                  </Tag>
                  <span className="text-[12px] text-muted-foreground">{b.rule_count} 条规则</span>
                </div>
                {b.summary && <div className="text-[13px] text-[var(--ink-2)]">{b.summary}</div>}
                <p className="text-[11.5px] text-muted-foreground">
                  {date(b.created_at)} · {b.actor}
                </p>
              </div>
              <Btn
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    set(await profileApi<BackupPreview>(path + '/' + b.id + '/preview', 'POST', {})),
                  )
                }
              >
                对比差异
              </Btn>
            </div>
          ))}
        </div>
      )}

      {preview && (
        <Modal
          wide
          title={
            '对比当前 v' +
            preview.current_version +
            ' 与备份 ' +
            (preview.backup.remote_version === null
              ? '未初始化'
              : 'v' + preview.backup.remote_version)
          }
          close={close}
          busy={busy}
        >
          {conflict ? (
            <ConflictView
              data={conflict}
              reload={async () => {
                await reload()
                close()
              }}
            />
          ) : (
            <div className="flex flex-col gap-4">
              <DiffView diff={preview.diff} />
              {!readonly && preview.can_rollback && (
                <form
                  className="flex flex-col gap-3 border-t border-[var(--line)] pt-4"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const f = new FormData(e.currentTarget)
                    void run(async () => {
                      try {
                        const result = await profileApi<{ warnings: string[] }>(
                          path + '/' + preview.backup.id + '/rollback',
                          'POST',
                          {
                            base_version: preview.current_version,
                            base_config_hash: preview.current_config_hash,
                            reason: value(f, 'reason'),
                          },
                        )
                        close()
                        toast.success('已回滚并备份原配置')
                        result.warnings?.forEach((w) => toast.warning(w))
                        void refresh()
                      } catch (err) {
                        handleWriteError(err, block)
                      }
                    })
                  }}
                >
                  <Notice>将使用此快照覆盖当前线上配置。</Notice>
                  <TextField label="回滚原因" name="reason" placeholder="说明本次回滚原因" />
                  <div className="flex justify-end gap-2">
                    <Btn onClick={close} disabled={busy}>
                      取消
                    </Btn>
                    <Btn type="submit" danger disabled={busy || !preview.diff.has_changes}>
                      安全回滚
                    </Btn>
                  </div>
                </form>
              )}
            </div>
          )}
        </Modal>
      )}
    </Panel>
  )
}
