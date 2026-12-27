import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Disclosure, easeExpo } from '@/components/ui/motion'
import { ApiError, client, markFresh, refresh, useAction, useProfileApi } from './api'
import { ConflictView, DiffView, Fields, conflictOf, handleWriteError } from './changes'
import { DNSConflictBody, matchZone } from './dns'
import { OriginFields, originPatch } from './origin'
import { Btn, Input, Notice, SelectField, Switch, TextField, rawValue, value } from './shared'
import type { Config, Conflict, DNSResult, Detail, Operation, Preview, Rule, Zone } from './types'

export type Target = 'add' | 'fallback' | Rule | { direct: Operation }

type Props = {
  config: Config
  target: Target
  url: string
  profileKey: string
  zones: Zone[]
  failed: boolean
  close: () => void
  reload: () => Promise<void>
}

const protocols = {
  'http://': 'HTTP',
  'https://': 'HTTPS',
  'tcp://': 'TCP',
  'ssh://': 'SSH',
  'rdp://': 'RDP',
  'smb://': 'SMB',
  'http_status:': '状态码',
  '': '自定义',
}

function validHost(name: string, publicName: boolean) {
  if (!name || /[\s/:@%?#\\*]/.test(name)) return false
  try {
    const ascii = new URL('http://' + name).hostname.replace(/\.$/, '')
    return (
      ascii.length <= 253 &&
      (!publicName || ascii.includes('.')) &&
      ascii.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
    )
  } catch {
    return false
  }
}

function validService(service: string) {
  if (!/^https?:/i.test(service)) return true
  const authority = /^https?:\/\/([^/?#]+)/i.exec(service)?.[1]
  if (!authority || authority.endsWith(':') || /[\s\\]/.test(authority)) return false
  try {
    const u = new URL(service)
    return u.port !== '0' && (u.hostname.startsWith('[') || validHost(u.hostname, false))
  } catch {
    return false
  }
}

function Position({ operation, config }: { operation: Operation; config: Config }) {
  if (!('insert_at' in operation || operation.kind === 'reorder_rules')) return null
  const before =
    operation.kind === 'reorder_rules'
      ? config.rules.map((r) => r.index + 1).join(' → ')
      : operation.kind === 'update_rule'
        ? operation.index + 1
        : '无'
  const after =
    operation.kind === 'reorder_rules'
      ? operation.order.map((i) => i + 1).join(' → ')
      : (operation.insert_at ?? 0) + 1
  if (before === after) return null
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-[12.5px] font-medium text-[var(--ink-2)]">匹配顺序</div>
      <div className="overflow-hidden rounded-xl border border-[var(--line)] font-mono text-[12.5px]">
        <div className="flex gap-3 bg-[var(--surface-subtle)] px-3 py-2 text-muted-foreground">
          <span className="w-6 shrink-0 font-sans text-[11.5px]">原</span>
          <span>{before}</span>
        </div>
        <div className="flex gap-3 bg-[var(--ok-bg)] px-3 py-2 text-[var(--ok)]">
          <span className="w-6 shrink-0 font-sans text-[11.5px]">新</span>
          <span>{after}</span>
        </div>
      </div>
    </div>
  )
}

function RuleChanges({ operation, preview }: { operation: Operation; preview: Preview }) {
  const before = preview.remote_config_redacted?.ingress ?? []
  const after = preview.proposed_config_redacted?.ingress ?? []
  switch (operation.kind) {
    case 'reorder_rules':
      return <p className="text-[13px] text-muted-foreground">调整路由匹配顺序。</p>
    case 'initialize_empty':
      return <Fields before={null} after={after.at(-1)} />
    case 'update_catch_all':
      return <Fields before={before.at(-1)} after={after.at(-1)} />
    case 'add_rule':
      return <Fields before={null} after={after[operation.insert_at]} />
    case 'delete_rule':
      return <Fields before={before[operation.index]} after={null} />
    case 'update_rule':
      return (
        <Fields
          before={before[operation.index]}
          after={after[operation.insert_at ?? operation.index]}
        />
      )
  }
}

export function Editor({ config, target, url, profileKey, zones, failed, close, reload }: Props) {
  const profileApi = useProfileApi()
  const direct = typeof target === 'object' && 'direct' in target ? target.direct : undefined
  const rule = typeof target === 'object' && 'index' in target ? target : undefined
  const fallback = target === 'fallback'
  const original = fallback ? config.catch_all : rule

  const [validation, setValidation] = useState('')
  const [zone, setZone] = useState('')
  const [host, setHost] = useState(rule?.hostname ?? '')
  const [pathVal, setPathVal] = useState(rule?.path ?? '')
  const [autoDNS, setAutoDNS] = useState(true)
  const [advancedOpen, setAdvancedOpen] = useState(false)

  const service = original?.service ?? ''
  const initialScheme = service
    ? (Object.keys(protocols).find((p) => service.startsWith(p)) ?? '')
    : 'http://'
  const [scheme, setScheme] = useState(initialScheme)
  const [position, setPosition] = useState(String(rule?.index ?? config.rules.length))

  const [review, setReview] = useState<{
    operation: Operation
    preview: Preview
    hostname: string
  }>()
  const [conflict, block] = useState<Conflict>()
  const [dnsConflict, setDnsConflict] = useState<DNSResult>()
  const { run, busy } = useAction()
  const bodyRef = useRef<HTMLDivElement>(null)

  const resolvedHost = (
    zone ? [host.trim() === '@' ? '' : host.trim(), zone].filter(Boolean).join('.') : host
  ).trim()
  const matchedZone = matchZone(resolvedHost, zones)

  const body = (operation: Operation, summary: string) => ({
    base_snapshot_id: config.base_snapshot_id,
    base_version: config.version,
    base_config_hash: config.config_hash,
    operation,
    summary,
  })

  async function preview(operation: Operation, hostname = '') {
    try {
      const data = await profileApi<Preview>(url + '/config/preview', 'POST', body(operation, ''))
      if (data.conflict) {
        block({ ...data, proposed_vs_remote_diff: data.proposed_vs_remote_diff ?? data.diff })
        return
      }
      if (!data.diff.has_changes) {
        toast.info('配置没有变化')
        return
      }
      setReview({ operation, preview: data, hostname })
    } catch (err) {
      block(conflictOf(err))
    }
  }

  const initial = useRef(() => direct && void run(() => preview(direct)))
  useEffect(() => {
    initial.current()
  }, [])

  useEffect(() => {
    bodyRef.current?.scrollTo(0, 0)
  }, [review, conflict, dnsConflict])

  function buildOperation(f: FormData): Operation {
    const nextService = scheme + rawValue(f, 'address')
    const patch = {
      ...(nextService === service ? {} : { service: nextService.trim() }),
      ...originPatch(f, original?.origin_request),
    }
    if (fallback) return { kind: 'update_catch_all', catch_all: patch }
    const insert_at = Number(position)
    const data = {
      ...patch,
      ...(resolvedHost === rule?.hostname ? {} : { hostname: resolvedHost }),
      ...(pathVal === (rule?.path ?? '') ? {} : { path: pathVal }),
    }
    return rule
      ? {
          kind: 'update_rule',
          rule: data,
          index: rule.index,
          ...(insert_at === rule.index ? {} : { insert_at }),
        }
      : { kind: 'add_rule', rule: data, insert_at }
  }

  function title() {
    if (dnsConflict) return 'DNS 记录冲突'
    if (conflict) return '配置版本冲突'
    if (review || direct) return '确认变更'
    if (fallback) return '编辑默认响应'
    return rule ? '编辑路由' : '新增路由'
  }

  const op = review?.operation
  const shouldConfigureDNS =
    !fallback &&
    autoDNS &&
    !!review?.hostname &&
    (op?.kind === 'add_rule' || op?.kind === 'update_rule')
  const showPathUpfront = !fallback && !!rule?.path

  return (
    <Sheet
      open
      onOpenChange={(v) => {
        if (!v && !busy) close()
      }}
    >
      <SheetContent
        onInteractOutside={(e) => e.preventDefault()}
        showCloseButton={!busy}
        className="flex flex-col"
      >
        <SheetHeader>
          <SheetTitle>{title()}</SheetTitle>
          <SheetDescription>
            {config.version === null ? '配置待初始化' : '当前版本 v' + config.version}
          </SheetDescription>
        </SheetHeader>

        {!direct && (
          <form
            hidden={!!review || !!conflict || !!dnsConflict}
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const nextOp = buildOperation(f)
              setValidation('')
              if ('rule' in nextOp) {
                const hostname = nextOp.rule.hostname ?? rule?.hostname ?? ''
                const path = nextOp.rule.path ?? rule?.path ?? ''
                if (
                  nextOp.rule.hostname !== undefined &&
                  !validHost(hostname.replace(/^[*][.]/, ''), true)
                )
                  return setValidation('请输入完整域名或通配符域名，例如 *.example.com。')
                if (
                  config.rules.some(
                    (r) =>
                      r.index !== rule?.index &&
                      r.hostname.toLowerCase() === hostname.toLowerCase() &&
                      r.path === path,
                  )
                )
                  return setValidation('已存在相同域名和路径的路由。')
              }
              const changed =
                'rule' in nextOp
                  ? nextOp.rule.service
                  : nextOp.kind === 'update_catch_all'
                    ? nextOp.catch_all.service
                    : undefined
              if (changed !== undefined) {
                if (!validService(changed))
                  return setValidation('请输入有效的 HTTP 或 HTTPS 主机和端口（1–65535）。')
                const address = value(f, 'address')
                if (!address || (scheme && address.includes('://')))
                  return setValidation('请在左侧选择协议，并在右侧填写地址。')
                if (scheme === 'http_status:' && !/^[1-5][0-9]{2}$/.test(address))
                  return setValidation('请填写有效的 HTTP 状态码。')
              }
              const targetHost = 'rule' in nextOp ? (nextOp.rule.hostname ?? rule?.hostname ?? '') : ''
              void run(() => preview(nextOp, targetHost))
            }}
            onInvalid={() => setAdvancedOpen(true)}
          >
            <SheetBody ref={bodyRef} className="flex flex-col gap-4">
              {original && JSON.stringify(original).includes('[REDACTED]') && (
                <Notice>部分敏感字段已隐藏，保持未修改将沿用原配置。</Notice>
              )}
              {failed && <Notice>最近一次连通性探测异常，请确认目标地址与端口可达。</Notice>}

              {!fallback && (
                <>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="cf-rule-host"
                        className="text-[12.5px] font-medium text-[var(--ink-2)]"
                      >
                        {zone ? '子域名' : '公网域名'}
                      </label>
                      {zones.length > 0 && (
                        <SelectField
                          label="域名后缀"
                          className="w-[152px]"
                          options={{
                            '': '手动输入完整域名',
                            ...Object.fromEntries(zones.map((z) => [z.name, '.' + z.name])),
                          }}
                          value={zone}
                          onValueChange={(next) => {
                            const full = [host, zone].filter(Boolean).join('.')
                            setZone(next)
                            setHost(
                              !next
                                ? full
                                : full.endsWith('.' + next)
                                  ? full.slice(0, -next.length - 1)
                                  : '',
                            )
                          }}
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        id="cf-rule-host"
                        required={!zone && !pathVal}
                        placeholder={zone ? 'app、* 或留空表示根域名' : 'app.example.com'}
                        className="font-mono"
                        value={host}
                        maxLength={253}
                        onChange={(e) => setHost(e.target.value)}
                      />
                      {zone && (
                        <span className="shrink-0 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-2 font-mono text-[12.5px] text-muted-foreground">
                          .{zone}
                        </span>
                      )}
                    </div>
                  </div>

                  {showPathUpfront && (
                    <TextField
                      label="路径"
                      className="font-mono"
                      value={pathVal}
                      onChange={(e) => setPathVal(e.target.value)}
                      placeholder="留空匹配全部路径"
                    />
                  )}
                </>
              )}

              <div className="flex items-end gap-2">
                <SelectField
                  showLabel
                  label="协议"
                  value={scheme}
                  options={protocols}
                  className="w-[110px] shrink-0"
                  onValueChange={setScheme}
                />
                <div className="min-w-0 flex-1">
                  <TextField
                    label="目标服务"
                    name="address"
                    required
                    className="font-mono"
                    defaultValue={service.slice(initialScheme.length)}
                    placeholder={
                      scheme === 'http_status:' ? '404' : '127.0.0.1:8080'
                    }
                  />
                </div>
              </div>

              {!fallback && (
                <Switch
                  checked={autoDNS}
                  onChange={setAutoDNS}
                  label="自动配置 DNS"
                  description={
                    !autoDNS
                      ? '仅更新路由，不修改 DNS 记录。'
                      : matchedZone
                        ? `保存后自动在 ${matchedZone.name} 下创建代理 CNAME。`
                        : '保存后自动核对并创建代理 CNAME。'
                  }
                />
              )}

              <Disclosure title="高级设置" open={advancedOpen} onOpenChange={setAdvancedOpen}>
                <div className="flex flex-col gap-3.5">
                  {!fallback && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <SelectField
                        showLabel
                        label="匹配顺序"
                        value={position}
                        onValueChange={setPosition}
                        options={Object.fromEntries(
                          Array.from({ length: config.rules.length + (rule ? 0 : 1) }, (_, i) => [
                            String(i),
                            '第 ' + (i + 1) + ' 条',
                          ]),
                        )}
                      />
                      {!showPathUpfront && (
                        <TextField
                          label="路径匹配（可选）"
                          className="font-mono"
                          value={pathVal}
                          onChange={(e) => setPathVal(e.target.value)}
                          placeholder="/api/*"
                        />
                      )}
                    </div>
                  )}
                  <OriginFields origin={original?.origin_request} probe={false} />
                </div>
              </Disclosure>

              <Notice>{original?.origin_request?.raw_duration_warnings?.join(' ')}</Notice>
              <Notice error>{validation}</Notice>
            </SheetBody>

            <SheetFooter>
              {rule && (
                <Btn
                  variant="ghost"
                  className="mr-auto text-destructive hover:bg-[var(--bad-bg)] hover:text-[var(--bad)]"
                  disabled={busy}
                  onClick={() => void run(() => preview({ kind: 'delete_rule', index: rule.index }))}
                >
                  <Trash2 className="size-3.5" />
                  <span>删除</span>
                </Btn>
              )}
              <Btn onClick={close} disabled={busy}>
                取消
              </Btn>
              <Btn primary type="submit" disabled={busy}>
                预览变更
              </Btn>
            </SheetFooter>
          </form>
        )}

        {dnsConflict ? (
          <SheetBody ref={bodyRef} className="flex flex-col gap-4">
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: easeExpo }}
              className="flex flex-col gap-4"
            >
              <Notice>路由已保存，但该域名的 DNS 自动配置遇到冲突。</Notice>
              <DNSConflictBody result={dnsConflict} />
              <div className="flex justify-end pt-2">
                <Btn primary onClick={close}>
                  我知道了
                </Btn>
              </div>
            </motion.div>
          </SheetBody>
        ) : conflict ? (
          <SheetBody ref={bodyRef}>
            <ConflictView
              data={conflict}
              reload={async () => {
                await reload()
                close()
              }}
            />
          </SheetBody>
        ) : review ? (
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              void run(async () => {
                try {
                  const result = await profileApi<{ new_config_state?: Config; warnings: string[] }>(
                    url + '/config',
                    'PUT',
                    body(review.operation, value(f, 'summary')),
                  )
                  if (result.new_config_state) {
                    client.setQueryData<Detail>([url, profileKey], (old) =>
                      old
                        ? {
                            ...old,
                            config_state: result.new_config_state!,
                            backup_count: old.backup_count + 1,
                          }
                        : old,
                    )
                  }
                  result.warnings?.forEach((w) => toast.warning(w))

                  if (shouldConfigureDNS) {
                    try {
                      const dnsRes = await profileApi<{ created: boolean }>(
                        url + '/dns/cname',
                        'POST',
                        { hostname: review.hostname },
                      )
                      toast.success(
                        dnsRes.created
                          ? '路由已生效，代理 CNAME 已自动配置'
                          : '路由已生效，DNS 解析已就绪',
                      )
                    } catch (dnsErr) {
                      markFresh(url + '/dns/check')
                      void client.invalidateQueries({ queryKey: [url + '/dns/check'] })
                      void client.invalidateQueries({ queryKey: [url + '/backups'] })
                      if (dnsErr instanceof ApiError && dnsErr.code === 'DNS_CONFLICT') {
                        setDnsConflict({
                          hostname: review.hostname,
                          normalized_hostname: review.hostname.toLowerCase(),
                          zone_id: '',
                          zone_name: '',
                          status: 'conflict_existing_record',
                          can_create_cname: false,
                          message: dnsErr.message,
                          records: [],
                          ...(dnsErr.details as Partial<DNSResult>),
                        })
                        return
                      }
                      toast.warning(
                        '路由已保存，但未能自动配置 DNS：' +
                          (dnsErr instanceof Error ? dnsErr.message : '请手动检查'),
                      )
                    }
                  } else {
                    toast.success('配置已保存并自动备份')
                  }

                  markFresh(url + '/dns/check')
                  close()
                  void client.invalidateQueries({ queryKey: [url + '/dns/check'] })
                  void client.invalidateQueries({ queryKey: [url + '/backups'] })
                  if (!result.new_config_state) void refresh()
                } catch (err) {
                  handleWriteError(err, block)
                }
              })
            }}
          >
            <SheetBody ref={bodyRef} className="flex flex-col gap-4">
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: easeExpo }}
                className="flex flex-col gap-4"
              >
                <Notice>{review.preview.warnings?.join(' ')}</Notice>
                {op?.kind === 'delete_rule' && (
                  <Notice error>
                    即将删除 {rule?.hostname}
                    {rule?.path} 的路由。
                  </Notice>
                )}
                <Position operation={review.operation} config={config} />
                <DiffView diff={review.preview.diff}>
                  {review.preview.proposed_config_redacted?.ingress && <RuleChanges {...review} />}
                </DiffView>
                <div className="rounded-xl border border-[var(--accent-ring)] bg-[var(--accent-soft)] px-4 py-3 text-[12.5px] leading-relaxed text-foreground">
                  {shouldConfigureDNS
                    ? `保存前自动备份当前版本；生效后将为 ${review.hostname} 自动创建代理 CNAME。`
                    : '保存前自动备份当前版本，其余路由保持不变。'}
                </div>
                <TextField
                  label="变更备注"
                  name="summary"
                  defaultValue={review.preview.diff.summary}
                />
              </motion.div>
            </SheetBody>
            <SheetFooter>
              <Btn disabled={busy} onClick={() => (direct ? close() : setReview(undefined))}>
                {direct ? '取消' : '返回编辑'}
              </Btn>
              <Btn primary danger={op?.kind === 'delete_rule'} disabled={busy} type="submit">
                确认并保存
              </Btn>
            </SheetFooter>
          </form>
        ) : (
          direct && (
            <SheetBody className="flex items-center justify-center">
              {busy ? (
                <span className="text-[13px] text-muted-foreground">正在加载变更预览…</span>
              ) : (
                <Btn onClick={() => void run(() => preview(direct))}>重试</Btn>
              )}
            </SheetBody>
          )
        )}
      </SheetContent>
    </Sheet>
  )
}
