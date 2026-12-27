import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BrowserRouter,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { LayoutGroup, LazyMotion, MotionConfig, m } from 'motion/react'
import { Toaster } from 'sonner'
import {
  Building2,
  Check,
  ChevronDown,
  ChevronsUpDown,
  LogOut,
  Moon,
  Network,
  PanelLeft,
  Plus,
  Search,
  Settings as SettingsIcon,
  ShieldAlert,
  Sun,
  UserRound,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { TooltipProvider } from '@/components/ui/tooltip'
import { springSnappy } from '@/components/ui/motion'
import {
  ProfileScope,
  api,
  clearSession,
  client,
  encode,
  prefetchGet,
  profilesPath,
  refresh,
  useAction,
  useGet,
} from './api'
import { AuthForm } from './auth'
import { CreateTunnel, Dashboard, listStatus } from './dashboard'
import { ActionTip, Brand, Btn, Failure, Loading, Notice, health, tones } from './shared'
import type { Account, Auth, Detail, Items, Profile, TunnelList, Zone } from './types'
import { cn } from './lib/utils'
import './style.css'

const CommandPalette = lazy(() => import('./command-palette'))
const Settings = lazy(() => import('./settings'))
const TunnelDetail = lazy(() => import('./detail'))
const loadMotionFeatures = () =>
  import('@/components/ui/motion-features').then((res) => res.default)
const system = matchMedia('(prefers-color-scheme: dark)')

const statusDotClass: Record<string, string> = {
  good: 'bg-emerald-500 live-dot',
  warn: 'bg-amber-500',
  bad: 'bg-rose-500',
  neutral: 'bg-slate-400',
}

function AccountSwitcher({
  account,
  choices,
  loading,
  onSelect,
}: {
  account: string
  choices: Account[]
  loading: boolean
  onSelect: (next: string) => void
}) {
  const current = choices.find((a) => a.id === account)
  const label = current ? current.name || current.id : loading ? '读取账号中…' : '未连接账号'

  if (choices.length <= 1) {
    return (
      <div
        title={label}
        className="flex h-9 items-center gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 text-[12.5px] font-medium text-[var(--ink-2)]"
      >
        <Building2 className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{label}</span>
      </div>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={!account}>
        <button
          type="button"
          className="inline-flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] px-3 text-[13px] font-medium text-foreground shadow-[var(--specular),0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-150 outline-none hover:border-[var(--accent-ring)] focus-visible:ring-[3px] focus-visible:ring-[var(--accent-ring)] disabled:opacity-50 data-[state=open]:border-[var(--brand-accent)] data-[state=open]:ring-[3px] data-[state=open]:ring-[var(--accent-soft)]"
          aria-label="切换 Cloudflare 账号"
          title={label}
          disabled={!account}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Building2 className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{label}</span>
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 [[data-state=open]>&]:rotate-180" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[248px] max-w-[86vw]">
        <DropdownMenuGroup>
          {choices.map((item) => {
            const name = item.name || item.id
            const active = item.id === account
            return (
              <DropdownMenuItem
                key={item.id}
                className="items-start py-2"
                onSelect={() => {
                  if (!active) onSelect(item.id)
                }}
              >
                <div className="min-w-0 grow">
                  <div className="text-[13px] leading-snug font-medium break-all">{name}</div>
                  {item.name && item.name !== item.id && (
                    <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                      {item.id}
                    </div>
                  )}
                </div>
                {active && <Check className="mt-0.5 size-4 shrink-0 text-[var(--brand-accent)]" />}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function SidebarNavLink({
  to,
  end,
  title,
  activeOverride,
  onClick,
  onMouseEnter,
  onFocus,
  children,
}: {
  to: string
  end?: boolean
  title?: string
  activeOverride?: boolean
  onClick?: () => void
  onMouseEnter?: () => void
  onFocus?: () => void
  children: ReactNode
}) {
  return (
    <NavLink
      to={to}
      end={end}
      title={title}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onFocus={onFocus}
      className={({ isActive }) => {
        const active = activeOverride ?? isActive
        return cn(
          'relative flex items-center gap-2.5 rounded-[10px] px-3 py-2 text-[13px] font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]',
          active
            ? 'font-semibold text-foreground'
            : 'text-[var(--ink-2)] hover:bg-[var(--surface-hover)] hover:text-foreground',
        )
      }}
    >
      {({ isActive }) => {
        const active = activeOverride ?? isActive
        return (
          <>
            {active && (
              <m.span
                layoutId="sidebar-active-pill"
                transition={springSnappy}
                className="pointer-events-none absolute inset-0 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface-solid)] shadow-[var(--specular),0_4px_12px_-4px_rgba(15,23,42,0.12)] dark:bg-white/[0.08]"
              />
            )}
            <span className="relative z-10 flex min-w-0 flex-1 items-center gap-2.5">
              {children}
            </span>
          </>
        )
      }}
    </NavLink>
  )
}

function App() {
  const [dark, setDark] = useState(() =>
    localStorage.theme ? localStorage.theme === 'dark' : system.matches,
  )

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  useEffect(() => {
    function sync() {
      if (!localStorage.theme) setDark(system.matches)
    }
    system.addEventListener('change', sync)
    return () => system.removeEventListener('change', sync)
  }, [])

  const toggleTheme = () => {
    localStorage.theme = dark ? 'light' : 'dark'
    setDark(!dark)
  }

  const auth = useGet<Auth>('/auth/status')
  const status = auth.data

  useEffect(() => {
    if (status && !status.authenticated)
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== '/auth/status' })
  }, [status])

  const path = status?.initialized ? '/login' : '/setup'
  const themeLabel = dark ? '切换浅色模式' : '切换深色模式'
  const themeButton = (
    <ActionTip label={themeLabel}>
      <Btn
        variant="ghost"
        size="icon-sm"
        aria-label={themeLabel}
        title={themeLabel}
        onClick={toggleTheme}
      >
        {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </Btn>
    </ActionTip>
  )

  if (!status)
    return (
      <LazyMotion features={loadMotionFeatures} strict>
        <MotionConfig reducedMotion="user">
          <TooltipProvider>
            <div className="ambient-aura" />
            <main className="relative z-10 flex min-h-dvh items-center justify-center px-4">
              <div className="w-full max-w-md">
                {auth.error ? <Failure error={auth.error} retry={auth.refetch} /> : <Loading />}
              </div>
            </main>
          </TooltipProvider>
        </MotionConfig>
      </LazyMotion>
    )

  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user">
        <TooltipProvider>
          <div className="ambient-aura" />
          <Toaster
            richColors
            theme={dark ? 'dark' : 'light'}
            position="bottom-center"
            duration={2800}
            visibleToasts={2}
          />
          {status.authenticated ? (
            <Workspace
              username={status.username}
              defaultPassword={!!status.default_password}
              dark={dark}
              themeButton={themeButton}
              onToggleTheme={toggleTheme}
            />
          ) : (
            <>
              <div className="fixed top-4 right-4 z-20">{themeButton}</div>
              <Routes>
                <Route path={path} element={<AuthForm key={path} status={status} />} />
                <Route path="*" element={<Navigate to={path} replace />} />
              </Routes>
            </>
          )}
        </TooltipProvider>
      </MotionConfig>
    </LazyMotion>
  )
}

function Workspace({
  username,
  defaultPassword,
  dark,
  themeButton,
  onToggleTheme,
}: {
  username: string
  defaultPassword: boolean
  dark: boolean
  themeButton: ReactNode
  onToggleTheme: () => void
}) {
  const nav = useNavigate()
  const location = useLocation()
  const [collapsed, collapse] = useState(false)
  const [mobileMenu, setMobileMenu] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)
  const [cmdLoaded, setCmdLoaded] = useState(false)
  const [create, creating] = useState<{ profileId: string; base: string }>()
  const { run, busy } = useAction()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCmdLoaded(true)
        setCmdOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const profiles = useGet<Items<Profile>>(profilesPath)
  const profile = profiles.data?.items?.find((p) => p.is_active)
  const id = profile?.id ?? ''
  const profileKey = profile ? `${profile.id}:${profile.updated_at}` : ''

  const accounts = useGet<Items<Account> & { fallback_account_id: string; warning: string }>(
    id ? '/cloudflare/accounts' : '',
    profileKey,
  )
  const choices = [...(accounts.data?.items ?? [])]
  const fallback = accounts.data?.fallback_account_id
  if (fallback && !choices.some((a) => a.id === fallback))
    choices.push({ id: fallback, name: fallback })

  const [selection, select] = useState<Record<string, string>>({})
  const account =
    [
      selection[profileKey],
      localStorage.getItem('account.' + id),
      profile?.default_account_id,
      fallback,
    ].find((value) => value && choices.some((a) => a.id === value)) ??
    choices[0]?.id ??
    ''
  const base = account ? '/accounts/' + encode(account) + '/tunnels' : ''
  const tunnels = useGet<TunnelList>(base, profileKey)
  const zones = useGet<Items<Zone> & { warning: string; complete: boolean }>(
    account ? '/cloudflare/zones?account_id=' + encode(account) : '',
    profileKey,
  )
  const status = listStatus(profiles, accounts, tunnels, !!profile, !!base)
  const items = tunnels.data?.items ?? []

  const switchAccount = (next: string) => {
    localStorage.setItem('account.' + id, next)
    select({ ...selection, [profileKey]: next })
    setMobileMenu(false)
    nav('/')
  }

  const openCreate = () => {
    setMobileMenu(false)
    creating({ profileId: id, base })
  }

  const prefetchTunnel = (tunnelId: string) => {
    if (base && profileKey) prefetchGet<Detail>(base + '/' + encode(tunnelId), profileKey)
  }

  const isListRoute = location.pathname === '/' || location.pathname === '/tunnels'

  const renderSidebar = (scopeId: string) => (
    <LayoutGroup id={scopeId}>
      <nav className="flex flex-col gap-5 px-3.5 py-4" aria-label="主导航">
        <AccountSwitcher
          account={account}
          choices={choices}
          loading={accounts.isLoading}
          onSelect={switchAccount}
        />

        <div className="flex flex-col gap-1">
          <SidebarNavLink to="/" activeOverride={isListRoute} onClick={() => setMobileMenu(false)}>
            <Network className="size-4 shrink-0" />
            <span>全部隧道</span>
          </SidebarNavLink>
          <SidebarNavLink to="/settings" onClick={() => setMobileMenu(false)}>
            <SettingsIcon className="size-4 shrink-0" />
            <span>设置</span>
          </SidebarNavLink>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-3 pb-1">
            <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              我的隧道
            </span>
            {account && (
              <ActionTip label="新建隧道">
                <button
                  type="button"
                  aria-label="新建隧道"
                  onClick={openCreate}
                  className="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[var(--surface-hover)] hover:text-foreground"
                >
                  <Plus className="size-3.5" />
                </button>
              </ActionTip>
            )}
          </div>

          {status ? (
            <div
              role="status"
              className="flex flex-col items-start gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2.5 text-[12px] leading-relaxed text-muted-foreground"
            >
              <span>{status.message}</span>
              {status.retry && (
                <Btn size="xs" variant="outline" onClick={() => status.retry?.()}>
                  重试
                </Btn>
              )}
            </div>
          ) : (
            !items.length && (
              <div className="px-3 py-2 text-[12px] text-muted-foreground">
                {tunnels.data?.list_complete === false ? '列表读取不完整' : '暂无隧道'}
              </div>
            )
          )}

          {items.map((t) => (
            <SidebarNavLink
              key={t.id}
              to={'/tunnels/' + encode(t.id)}
              title={t.name}
              onClick={() => setMobileMenu(false)}
              onMouseEnter={() => prefetchTunnel(t.id)}
              onFocus={() => prefetchTunnel(t.id)}
            >
              <span className="truncate">{t.name}</span>
              <i
                aria-label={health[t.status]}
                className={cn(
                  'ml-auto size-2 shrink-0 rounded-full',
                  statusDotClass[tones[t.status]],
                )}
              />
            </SidebarNavLink>
          ))}
        </div>
      </nav>
    </LayoutGroup>
  )

  const pending = profiles.isLoading || accounts.isLoading
  const activeTunnel = items.find((t) => location.pathname === '/tunnels/' + encode(t.id))

  return (
    <div className="relative z-10 flex min-h-dvh flex-col">
      <header className="saas-rail sticky top-0 z-30 flex h-[56px] items-center gap-3 border-b border-[var(--line)] px-4 lg:px-5">
        <ActionTip label="切换侧栏">
          <Btn
            size="icon-sm"
            variant="ghost"
            aria-label="切换导航"
            title="切换导航"
            onClick={() =>
              matchMedia('(min-width:1024px)').matches
                ? collapse(!collapsed)
                : setMobileMenu(true)
            }
          >
            <PanelLeft className="size-4" />
          </Btn>
        </ActionTip>

        <Brand />

        {activeTunnel && (
          <div className="hidden items-center gap-2 text-[13px] text-muted-foreground sm:flex">
            <span className="opacity-40">/</span>
            <span className="max-w-[200px] truncate font-medium text-foreground">
              {activeTunnel.name}
            </span>
          </div>
        )}

        <div className="grow" />

        <Btn
          variant="outline"
          size="sm"
          className="h-8 gap-2 text-muted-foreground"
          onClick={() => setCmdOpen(true)}
        >
          <Search className="size-3.5" />
          <span className="hidden sm:inline">搜索或命令</span>
          <span className="saas-kbd">⌘K</span>
        </Btn>

        {themeButton}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Btn variant="ghost" size="sm" aria-label="操作员菜单" title={username} className="gap-2">
              <span className="inline-flex size-6 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--brand-accent)]">
                <UserRound className="size-3.5" />
              </span>
              <span className="hidden max-w-[120px] truncate sm:inline">{username}</span>
              <ChevronsUpDown className="size-3.5 text-muted-foreground" />
            </Btn>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => nav('/settings')}>
                <SettingsIcon />
                <span>设置</span>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem
                variant="destructive"
                disabled={busy}
                onSelect={() =>
                  void run(async () => {
                    await api('/auth/logout', 'POST', {})
                    clearSession()
                  })
                }
              >
                <LogOut />
                <span>退出登录</span>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <Sheet open={mobileMenu} onOpenChange={setMobileMenu}>
        <SheetContent side="left" className="p-0">
          <SheetHeader className="px-5 py-4">
            <SheetTitle>导航</SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto">{renderSidebar('mobile-nav')}</div>
        </SheetContent>
      </Sheet>

      <div
        className={cn(
          'grid flex-1 transition-[grid-template-columns] duration-200',
          collapsed ? 'grid-cols-[minmax(0,1fr)]' : 'lg:grid-cols-[232px_minmax(0,1fr)]',
        )}
      >
        <aside
          className={cn(
            'saas-rail sticky top-[56px] hidden h-[calc(100dvh-56px)] overflow-y-auto border-r border-[var(--line)]',
            !collapsed && 'lg:block',
          )}
        >
          {renderSidebar('desktop-nav')}
        </aside>

        <main className="mx-auto w-full max-w-[1160px] min-w-0 px-4 pt-6 pb-14 sm:px-7 lg:px-10">
          <div className="flex flex-col gap-3">
            {defaultPassword && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/[0.08] px-4 py-3 text-[13px] text-amber-950 dark:text-amber-200"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <ShieldAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>当前仍在使用默认管理员密码，请尽快修改密码以确保面板安全。</span>
                </div>
                <Btn
                  size="sm"
                  onClick={() => nav('/settings?tab=security')}
                  className="border-amber-500/40 bg-amber-500/15 text-amber-950 hover:bg-amber-500/25 dark:text-amber-100"
                >
                  立即修改密码
                </Btn>
              </div>
            )}
            <Failure error={zones.error} retry={zones.refetch} />
            <Notice>
              {[accounts.data?.warning, zones.data?.warning].filter(Boolean).join(' ')}
            </Notice>
          </div>

          <Suspense fallback={<Loading />}>
            <ProfileScope.Provider value={profileKey}>
              <Routes>
                <Route path="/settings" element={<Settings profiles={profiles} />} />
                {['/', '/tunnels'].map((routePath) => (
                  <Route
                    key={routePath}
                    path={routePath}
                    element={
                      <Dashboard
                        key={profileKey + base}
                        statusInfo={status}
                        account={choices.find((a) => a.id === account)}
                        multiple={choices.length > 1}
                        tunnels={tunnels}
                        items={items}
                        base={base}
                        profileKey={profileKey}
                        reliable={!!tunnels.data}
                        create={openCreate}
                      />
                    }
                  />
                ))}
                <Route
                  path="/tunnels/:tunnelId"
                  element={
                    pending ? (
                      <Loading />
                    ) : base ? (
                      <TunnelDetail
                        key={profileKey + base + location.pathname}
                        base={base}
                        profileKey={profileKey}
                        tunnels={items}
                        zones={zones.data?.items ?? []}
                      />
                    ) : (
                      <Navigate to="/" replace />
                    )
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </ProfileScope.Provider>
          </Suspense>
        </main>
      </div>

      {(cmdOpen || cmdLoaded) && (
        <Suspense fallback={null}>
          <CommandPalette
            open={cmdOpen}
            onOpenChange={(next) => {
              if (next) setCmdLoaded(true)
              setCmdOpen(next)
            }}
            tunnels={items}
            accounts={choices}
            currentAccount={account}
            dark={dark}
            canCreate={!!account}
            onSwitchAccount={switchAccount}
            onCreateTunnel={openCreate}
            onRefresh={() => void refresh(true)}
            onToggleTheme={onToggleTheme}
            onPrefetchTunnel={prefetchTunnel}
          />
        </Suspense>
      )}

      {create && <CreateTunnel {...create} close={() => creating(undefined)} />}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
)
