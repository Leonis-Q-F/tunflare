import type { UseQueryResult } from '@tanstack/react-query'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LayoutGroup, m } from 'motion/react'
import { KeyRound, Plus, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { PageReveal, easeExpo, springSnappy } from '@/components/ui/motion'
import {
  api,
  client,
  encode,
  profileAction,
  profilesPath,
  reloadProfiles,
  retryProfiles,
  useAction,
  useGet,
} from './api'
import { Timeline } from './dashboard'
import {
  Blank,
  Btn,
  Check,
  Failure,
  Modal,
  Notice,
  Panel,
  Tag,
  TextField,
  value,
} from './shared'
import type { Info, Items, PermissionResult, Profile, Verification } from './types'
import { cn } from './lib/utils'

function Password() {
  const { run, busy } = useAction()
  return (
    <Panel>
      <h2 className="text-[15px] font-semibold">修改管理员密码</h2>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          const f = new FormData(form)
          if (f.get('next') !== f.get('confirm')) return toast.error('两次输入的新密码不一致')
          void run(async () => {
            await api('/auth/password', 'POST', {
              current_password: f.get('old'),
              new_password: f.get('next'),
            })
            form.reset()
            await client.invalidateQueries({ queryKey: ['/auth/status'] })
            toast.success('密码已更新，其他会话已退出')
          })
        }}
      >
        <TextField
          type="password"
          required
          autoComplete="current-password"
          name="old"
          label="当前密码"
        />
        <TextField type="password" required autoComplete="new-password" name="next" label="新密码" />
        <TextField
          type="password"
          required
          autoComplete="new-password"
          name="confirm"
          label="确认新密码"
        />
        <div>
          <Btn type="submit" disabled={busy}>
            修改密码
          </Btn>
        </div>
      </form>
    </Panel>
  )
}

const statuses: Record<PermissionResult['status'], string> = {
  readable: '可读',
  read_write: '可读写',
  read_write_unconfirmed: '可读 · 写入待确认',
  read_only: '仅可读',
  partial: '部分可用',
  denied: '无权限',
  untested: '未检测',
  error: '检查失败',
}

function legacyPermissions(data: Verification): PermissionResult[] {
  return (
    [
      ['accounts', '账号'],
      ['zones', '区域 / 域名'],
      ['tunnels', '隧道'],
      ['dns', 'DNS'],
    ] as const
  ).map(([feature, label]) => {
    const ok = data.capabilities?.[feature + '_readable']
    const readOnly = feature === 'accounts' || feature === 'zones'
    return {
      feature,
      label,
      required_access: readOnly ? 'read' : 'read_write',
      status: !ok ? 'untested' : readOnly ? 'readable' : 'read_write_unconfirmed',
      read: ok ? 'allowed' : 'untested',
      write: readOnly ? 'not_required' : ok ? 'unconfirmed' : 'untested',
      scope: '当前凭据',
      detail: ok ? '旧版验证结果仅包含读取权限。' : '旧版验证结果未确认读取权限。',
    }
  })
}

function Verified({
  data,
  active,
  activate,
  busy,
}: {
  data: Verification
  active: boolean
  activate: () => void
  busy: boolean
}) {
  const permissions = data.permissions?.length ? data.permissions : legacyPermissions(data)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Tag tone={active ? 'good' : 'neutral'}>{active ? '使用中' : '未启用'}</Tag>
        <Tag tone={data.token_status === 'active' ? 'good' : 'warn'}>
          {data.token_type === 'account' ? '账号令牌' : '用户令牌'} · {data.token_status}
        </Tag>
        <code className="grow font-mono text-[12px] text-muted-foreground">{data.token_id}</code>
        {!active && (
          <Btn primary size="sm" disabled={busy} onClick={activate}>
            启用此凭据
          </Btn>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {permissions.map((p) => (
          <section
            className="permission flex flex-col gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] p-4"
            key={p.feature}
          >
            <div className="flex items-center gap-2">
              <h3 className="text-[13.5px] font-semibold text-foreground">{p.label}</h3>
              <small className="grow text-[11.5px] text-muted-foreground">
                {p.required_access === 'read' ? '读取' : '读写'}
              </small>
              <Tag
                tone={
                  ['readable', 'read_write'].includes(p.status)
                    ? 'good'
                    : ['error', 'denied'].includes(p.status)
                      ? 'bad'
                      : 'warn'
                }
              >
                {statuses[p.status]}
              </Tag>
            </div>
            <div className="text-[12.5px] font-medium text-foreground">{p.scope}</div>
            <p className="text-[12px] leading-relaxed text-muted-foreground">{p.detail}</p>
          </section>
        ))}
      </div>

      <Notice>{data.warnings?.join(' ')}</Notice>

      <div className="flex flex-col gap-2">
        <h3 className="text-[13px] font-semibold text-foreground">授权账号</h3>
        {data.accounts?.length ? (
          <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] p-3">
            {data.accounts.map((a) => (
              <p key={a.id} className="text-[12.5px] text-foreground">
                {a.name} <code className="ml-1 font-mono text-muted-foreground">{a.id}</code>
              </p>
            ))}
          </div>
        ) : (
          <p className="text-[12.5px] text-muted-foreground">未读取到账号</p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-[13px] font-semibold text-foreground">授权域名</h3>
        {data.zones?.length ? (
          <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] p-3">
            {data.zones.map((z) => (
              <p key={z.id} className="text-[12.5px] text-muted-foreground">
                <code className="font-mono text-foreground">{z.name}</code> · {z.status} ·{' '}
                <code className="font-mono">{z.account_id}</code>
              </p>
            ))}
          </div>
        ) : (
          <p className="text-[12.5px] text-muted-foreground">未读取到域名</p>
        )}
      </div>
    </div>
  )
}

type DialogState =
  | { kind: '编辑'; profile?: Profile }
  | { kind: '删除'; profile: Profile }
  | { kind: '验证'; profile: Profile; data: Verification }

type SettingsTab = 'credentials' | 'security' | 'audit'

const settingsTabs: { key: SettingsTab; label: string }[] = [
  { key: 'credentials', label: 'API 凭据' },
  { key: 'security', label: '安全与系统' },
  { key: 'audit', label: '操作日志' },
]

export default function Settings({ profiles }: { profiles: UseQueryResult<Items<Profile>> }) {
  const activeId = profiles.data?.items.find((p) => p.is_active)?.id
  const { data: info, error, refetch } = useGet<Info>('/system/info')
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const tab: SettingsTab =
    requestedTab === 'security' || requestedTab === 'audit' ? requestedTab : 'credentials'
  const setTab = (next: SettingsTab) => setSearchParams({ tab: next }, { replace: true })
  const [dialog, show] = useState<DialogState>()
  const { run, busy } = useAction()
  const close = () => show(undefined)
  const p = dialog?.profile
  const url = (profile: Profile) => profilesPath + '/' + encode(profile.id)

  const save = async (path: string, method: 'POST' | 'PUT' | 'DELETE', body?: object) => {
    await profileAction(path, method, body)
    close()
    await reloadProfiles()
    toast.success('凭据已更新')
  }

  return (
    <PageReveal className="flex flex-col gap-5 pt-1">
      <h1 className="text-[24px] font-bold tracking-[-0.03em] text-foreground sm:text-[26px]">
        设置
      </h1>

      <LayoutGroup id="settings-tabs">
        <div
          role="tablist"
          aria-label="设置分类"
          className="flex items-center gap-1 overflow-x-auto border-b border-[var(--line)] pb-2.5"
        >
          {settingsTabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.key)}
                className={cn(
                  'relative inline-flex h-9 shrink-0 items-center rounded-[10px] px-3.5 text-[13px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]',
                  active
                    ? 'font-semibold text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {active && (
                  <m.span
                    layoutId="settings-tab-pill"
                    transition={springSnappy}
                    className="pointer-events-none absolute inset-0 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface-solid)] shadow-[var(--specular),0_4px_12px_-4px_rgba(15,23,42,0.12)] dark:bg-white/[0.08]"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            )
          })}
        </div>
      </LayoutGroup>

      <m.div
        key={tab}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: easeExpo }}
        className="min-w-0"
      >
        {tab === 'credentials' && (
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex size-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--brand-accent)]">
                  <KeyRound className="size-4" />
                </span>
                <div>
                  <h2 className="text-[15px] font-semibold">Cloudflare API Token</h2>
                  <p className="text-[12px] text-muted-foreground">
                    用于读取账号、域名并修改远程隧道配置与 DNS 记录。
                  </p>
                </div>
              </div>
              <Btn primary size="sm" onClick={() => show({ kind: '编辑' })}>
                <Plus />
                <span>添加凭据</span>
              </Btn>
            </div>

            {profiles.isPending && (
              <p role="status" className="text-[13px] text-muted-foreground">
                正在读取凭据…
              </p>
            )}

            {profiles.isError && (
              <Notice error>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span>凭据列表读取失败，请重试。</span>
                  <Btn size="sm" onClick={retryProfiles}>
                    重试
                  </Btn>
                </div>
              </Notice>
            )}

            {profiles.isSuccess && !profiles.data.items.length && <Blank>尚未添加管理凭据</Blank>}

            {profiles.data?.items?.length ? (
              <div className="flex flex-col gap-3">
                {profiles.data.items.map((profile) => (
                  <div
                    className="item flex flex-wrap items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3.5 transition-colors hover:border-[var(--line-strong)]"
                    key={profile.id}
                  >
                    <div className="min-w-0 grow">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-[14px] font-semibold text-foreground">
                          {profile.name}
                        </strong>
                        {profile.is_active && (
                          <Tag tone="good" pulse>
                            使用中
                          </Tag>
                        )}
                      </div>
                      <p className="mt-1 font-mono text-[12px] text-muted-foreground">
                        <code>
                          {profile.token_mask} {profile.default_account_id}
                        </code>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!profile.is_active && (
                        <Btn
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void run(() => save(url(profile), 'PUT', { set_active: true }))
                          }
                        >
                          启用
                        </Btn>
                      )}
                      <Btn
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            const data = await profileAction<Verification>(
                              url(profile) + '/verify',
                              'POST',
                              {},
                            )
                            show({ kind: '验证', profile, data })
                            const active = data.is_active ?? profile.is_active
                            if (
                              active ||
                              active !== profile.is_active ||
                              (data.profile_id && data.profile_id !== activeId)
                            ) {
                              await reloadProfiles()
                            }
                          })
                        }
                      >
                        验证权限
                      </Btn>
                      <Btn size="sm" onClick={() => show({ kind: '编辑', profile })}>
                        编辑
                      </Btn>
                      <Btn
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:bg-[var(--bad-bg)] hover:text-[var(--bad)]"
                        onClick={() => show({ kind: '删除', profile })}
                      >
                        删除
                      </Btn>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </Panel>
        )}

        {tab === 'security' && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Password />

            <Panel>
              <div className="flex items-center gap-2.5">
                <span className="inline-flex size-8 items-center justify-center rounded-xl bg-[var(--ok-bg)] text-[var(--ok)]">
                  <ShieldCheck className="size-4" />
                </span>
                <h2 className="text-[15px] font-semibold">系统环境</h2>
              </div>
              <Failure error={error} retry={refetch} />
              {info && (
                <dl className="divide-y divide-[var(--line)] text-[13px]">
                  {Object.entries({
                    面板版本: info.version,
                    运行平台: info.os + '/' + info.arch,
                    cloudflared:
                      info.cloudflared_version || (info.cloudflared_available ? '已就绪' : '不可用'),
                    本机连接器: `${info.active_local_runners} 运行中 / ${info.total_configured_runners} 已托管`,
                  }).map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[110px_minmax(0,1fr)] items-center py-3">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="font-mono text-[12.5px] text-foreground">
                        <code>{v}</code>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </Panel>
          </div>
        )}

        {tab === 'audit' && <Timeline limit={50} />}
      </m.div>

      {dialog && (
        <Modal
          wide={dialog.kind === '验证'}
          busy={busy}
          title={(p ? dialog.kind : '添加') + '凭据 ' + (p?.name ?? '')}
          close={close}
        >
          {dialog.kind === '验证' ? (
            <Verified
              data={dialog.data}
              active={dialog.data.is_active ?? dialog.profile.is_active}
              busy={busy}
              activate={() =>
                void run(() => save(url(dialog.profile), 'PUT', { set_active: true }))
              }
            />
          ) : dialog.kind === '删除' ? (
            <div className="flex flex-col gap-4">
              <Notice error>删除后将无法使用该凭据管理对应的 Cloudflare 资源。</Notice>
              <div className="flex justify-end gap-2">
                <Btn onClick={close} disabled={busy}>
                  取消
                </Btn>
                <Btn
                  danger
                  disabled={busy}
                  onClick={() => void run(() => save(url(dialog.profile), 'DELETE'))}
                >
                  确认删除
                </Btn>
              </div>
            </div>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                if (value(f, 'account') && value(f, 'account') === value(f, 'token'))
                  return toast.error('请将账号 ID 与 API Token 填入各自的字段。')
                void run(() =>
                  save(p ? url(p) : profilesPath, p ? 'PUT' : 'POST', {
                    name: value(f, 'name'),
                    api_token: value(f, 'token') || undefined,
                    default_account_id: value(f, 'account'),
                    set_active: f.has('active') || undefined,
                  }),
                )
              }}
            >
              <TextField name="name" label="凭据名称" required defaultValue={p?.name} />
              <TextField
                name="token"
                label="Cloudflare API Token"
                type="password"
                autoComplete="off"
                required={!p}
                className="font-mono"
                placeholder={p ? '留空保留现有凭据' : ''}
              />
              <TextField
                name="account"
                label="默认账号 ID（可选）"
                className="font-mono"
                defaultValue={p?.default_account_id}
                pattern="[0-9a-fA-F]{32}"
                title="请输入 32 位十六进制账号 ID"
                placeholder="32 位十六进制账号 ID"
              />
              {!p?.is_active && (
                <Check name="active" defaultChecked={!p}>
                  设为当前凭据
                </Check>
              )}
              <div className="mt-1 flex justify-end gap-2">
                <Btn onClick={close} disabled={busy}>
                  取消
                </Btn>
                <Btn type="submit" primary disabled={busy}>
                  保存凭据
                </Btn>
              </div>
            </form>
          )}
        </Modal>
      )}
    </PageReveal>
  )
}
