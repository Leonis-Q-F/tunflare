import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Building2,
  Moon,
  Network,
  Plus,
  RefreshCw,
  Settings,
  Sun,
} from 'lucide-react'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command'
import { encode } from './api'
import { health, tones } from './shared'
import type { Account, Tunnel } from './types'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  tunnels: Tunnel[]
  accounts: Account[]
  currentAccount: string
  dark: boolean
  canCreate: boolean
  onSwitchAccount: (id: string) => void
  onCreateTunnel: () => void
  onRefresh: () => void
  onToggleTheme: () => void
  onPrefetchTunnel: (id: string) => void
}

const dotTone: Record<string, string> = {
  good: 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.65)]',
  warn: 'bg-amber-500',
  bad: 'bg-rose-500',
  neutral: 'bg-slate-400',
}

export function CommandPalette({
  open,
  onOpenChange,
  tunnels,
  accounts,
  currentAccount,
  dark,
  canCreate,
  onSwitchAccount,
  onCreateTunnel,
  onRefresh,
  onToggleTheme,
  onPrefetchTunnel,
}: Props) {
  const navigate = useNavigate()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  const pick = (fn: () => void) => {
    onOpenChange(false)
    fn()
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="搜索隧道、账号或快捷操作…" />
      <CommandList>
        <CommandEmpty>未找到匹配项</CommandEmpty>

        {tunnels.length > 0 && (
          <>
            <CommandGroup heading="隧道">
              {tunnels.map((t) => (
                <CommandItem
                  key={t.id}
                  value={`${t.name} ${t.id}`}
                  onMouseEnter={() => onPrefetchTunnel(t.id)}
                  onSelect={() => pick(() => navigate('/tunnels/' + encode(t.id)))}
                >
                  <Network />
                  <span className="truncate">{t.name}</span>
                  <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                    <span>{health[t.status] || t.status}</span>
                    <span className={`size-2 rounded-full ${dotTone[tones[t.status]]}`} />
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        <CommandGroup heading="页面">
          <CommandItem onSelect={() => pick(() => navigate('/'))}>
            <Network />
            <span>全部隧道</span>
            <CommandShortcut>G T</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => pick(() => navigate('/settings'))}>
            <Settings />
            <span>设置</span>
            <CommandShortcut>G S</CommandShortcut>
          </CommandItem>
        </CommandGroup>

        {accounts.length > 1 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="切换账号">
              {accounts.map((a) => (
                <CommandItem
                  key={a.id}
                  value={`账号 ${a.name} ${a.id}`}
                  onSelect={() =>
                    pick(() => {
                      if (a.id !== currentAccount) onSwitchAccount(a.id)
                    })
                  }
                >
                  <Building2 />
                  <span className="truncate">{a.name || a.id}</span>
                  {a.id === currentAccount && (
                    <span className="ml-auto text-xs text-[var(--brand-accent)]">当前</span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        <CommandSeparator />
        <CommandGroup heading="操作">
          {canCreate && (
            <CommandItem onSelect={() => pick(onCreateTunnel)}>
              <Plus />
              <span>新建隧道</span>
            </CommandItem>
          )}
          <CommandItem onSelect={() => pick(onRefresh)}>
            <RefreshCw />
            <span>刷新数据</span>
          </CommandItem>
          <CommandItem onSelect={() => pick(onToggleTheme)}>
            {dark ? <Sun /> : <Moon />}
            <span>{dark ? '切换浅色模式' : '切换深色模式'}</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
