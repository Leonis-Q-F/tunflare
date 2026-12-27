import { useState, type ComponentProps, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { AlertCircle, Check as CheckIcon, Inbox, RefreshCw } from 'lucide-react'
import { Logo } from './art'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Empty, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { SwitchControl } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { easeExpo } from '@/components/ui/motion'
import { cn } from './lib/utils'
import type { Config, Mode, Runner, Tunnel } from './types'

export { Input }

const EMPTY_OPTION = '__cf_panel_empty__'

export function hasProbeTargets(config: Config) {
  if (config.rules.length > 0) return true
  const service = config.catch_all?.service?.trim()
  return !!service && service !== 'hello_world' && !service.startsWith('http_status:')
}

export function Btn({
  primary,
  danger,
  ...props
}: ComponentProps<typeof Button> & { primary?: boolean; danger?: boolean }) {
  return (
    <Button
      type="button"
      variant={danger ? 'destructive' : primary ? 'default' : 'outline'}
      {...props}
    />
  )
}

export function Brand({ subtitle }: { subtitle?: string }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <Logo className="size-8 shrink-0 drop-shadow-[0_4px_12px_rgba(99,91,255,0.38)]" />
      <div className="min-w-0">
        <div className="truncate text-[15px] leading-tight font-bold tracking-[-0.025em] text-foreground">
          CF Tunnel 面板
        </div>
        {subtitle && <div className="truncate text-[11px] text-muted-foreground">{subtitle}</div>}
      </div>
    </div>
  )
}

export function Panel({ children, className, ...props }: ComponentProps<'section'>) {
  return (
    <Card className={cn('gap-4 p-5 sm:p-6', className)} {...props}>
      {children}
    </Card>
  )
}

export function Modal({
  title,
  description,
  children,
  close,
  wide,
  busy,
}: {
  title: string
  description?: string
  children: ReactNode
  close: () => void
  wide?: boolean
  busy?: boolean
}) {
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close()
      }}
    >
      <DialogContent
        className={cn(wide && 'sm:max-w-[760px]')}
        showCloseButton={!busy}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={description ? '' : 'sr-only'}>
            {description || title}
          </DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

export function TextField({
  label,
  className,
  ...props
}: ComponentProps<typeof Input> & { label: string }) {
  return (
    <Field className="gap-1.5">
      <FieldLabel className="flex-col items-stretch gap-1.5 text-[12.5px] font-medium text-[var(--ink-2)]">
        <span>{label}</span>
        <Input className={className} {...props} />
      </FieldLabel>
    </Field>
  )
}

export function SelectField({
  label,
  options,
  value,
  defaultValue,
  onValueChange,
  name,
  disabled,
  className,
  placeholder,
  showLabel = false,
}: {
  label: string
  options: Record<string, string>
  value?: string
  defaultValue?: string
  onValueChange?: (next: string) => void
  name?: string
  disabled?: boolean
  className?: string
  placeholder?: string
  showLabel?: boolean
}) {
  const [internal, setInternal] = useState(defaultValue ?? '')
  const current = value !== undefined ? value : internal
  const encoded = current === '' ? EMPTY_OPTION : current

  const handleChange = (raw: string) => {
    const decoded = raw === EMPTY_OPTION ? '' : raw
    if (value === undefined) setInternal(decoded)
    onValueChange?.(decoded)
  }

  const control = (
    <div className={cn('min-w-0', className)}>
      {name && <input type="hidden" name={name} value={current} />}
      <Select value={encoded} onValueChange={handleChange} disabled={disabled}>
        <SelectTrigger aria-label={label} title={options[current] ?? label}>
          <SelectValue placeholder={placeholder ?? label} />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(options).map(([key, text]) => (
            <SelectItem key={key || EMPTY_OPTION} value={key === '' ? EMPTY_OPTION : key}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )

  if (!showLabel) return control
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12.5px] font-medium text-[var(--ink-2)]">{label}</span>
      {control}
    </div>
  )
}

export function Check({
  children,
  className,
  checked,
  defaultChecked,
  onChange,
  disabled,
  ...props
}: ComponentProps<'input'>) {
  const [internal, setInternal] = useState(!!defaultChecked)
  const isChecked = checked !== undefined ? checked : internal

  return (
    <label
      className={cn(
        'inline-flex cursor-pointer items-center gap-2.5 text-[13px] font-medium text-foreground select-none',
        disabled && 'cursor-not-allowed opacity-55',
        className,
      )}
    >
      <span
        className={cn(
          'relative inline-flex size-[18px] shrink-0 items-center justify-center rounded-[6px] border transition-all duration-150',
          isChecked
            ? 'border-transparent bg-gradient-to-br from-[#635bff] to-[#7c3aed] text-white shadow-[0_2px_8px_rgba(99,91,255,0.4)]'
            : 'border-[var(--line-strong)] bg-[var(--surface-subtle)] hover:border-[var(--accent-ring)]',
        )}
      >
        <input
          type="checkbox"
          checked={checked}
          defaultChecked={defaultChecked}
          disabled={disabled}
          onChange={(e) => {
            if (checked === undefined) setInternal(e.target.checked)
            onChange?.(e)
          }}
          className="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          {...props}
        />
        <CheckIcon
          className={cn(
            'pointer-events-none size-3 stroke-[2.8] transition-transform duration-150',
            isChecked ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
          )}
        />
      </span>
      <span className="leading-snug">{children}</span>
    </label>
  )
}

export function Switch({
  checked,
  onChange,
  disabled,
  label,
  description,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  label: string
  description?: string
}) {
  return (
    <div
      onClick={() => {
        if (!disabled) onChange(!checked)
      }}
      className={cn(
        'flex cursor-pointer items-center justify-between gap-4 rounded-xl border px-4 py-3.5 transition-all duration-200',
        checked
          ? 'border-[var(--accent-ring)] bg-[var(--accent-soft)]'
          : 'border-[var(--line)] bg-[var(--surface-subtle)] hover:border-[var(--line-strong)]',
        disabled && 'cursor-not-allowed opacity-55',
      )}
    >
      <div className="min-w-0 grow">
        <div className="text-[13px] font-semibold text-foreground">{label}</div>
        {description && (
          <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      <div onClick={(e) => e.stopPropagation()}>
        <SwitchControl
          checked={checked}
          disabled={disabled}
          aria-label={label}
          onCheckedChange={onChange}
        />
      </div>
    </div>
  )
}

export function Notice({ children, error }: { children: ReactNode; error?: boolean }) {
  if (!children) return null
  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: easeExpo }}
    >
      <Alert variant={error ? 'destructive' : 'warning'}>
        <AlertCircle />
        <AlertDescription className="text-current">{children}</AlertDescription>
      </Alert>
    </motion.div>
  )
}

export function Blank({ children }: { children: ReactNode }) {
  return (
    <Empty className="gap-3 py-10">
      <EmptyMedia
        variant="icon"
        className="size-11 rounded-2xl border border-[var(--line)] bg-[var(--surface-subtle)] text-muted-foreground shadow-[var(--specular)]"
      >
        <Inbox className="size-5" />
      </EmptyMedia>
      <EmptyTitle className="flex flex-wrap items-center justify-center gap-2 text-[14px] font-medium text-muted-foreground">
        {children}
      </EmptyTitle>
    </Empty>
  )
}

export function Loading() {
  return (
    <div role="status" className="flex flex-col gap-4 py-6">
      <span className="sr-only">加载中</span>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-7 w-48 rounded-lg" />
        <Skeleton className="h-4 w-72 rounded-md" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
      </div>
      <div className="flex flex-col gap-2.5">
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-14 w-4/5 rounded-xl" />
      </div>
    </div>
  )
}

export function Failure({ error, retry }: { error: Error | null; retry: () => unknown }) {
  return error ? (
    <Notice error>
      <div className="flex flex-wrap items-center gap-2.5">
        <span>{error.message}</span>
        <Btn size="sm" onClick={() => retry()}>
          <RefreshCw className="size-3.5" />
          重试
        </Btn>
      </div>
    </Notice>
  ) : null
}

export type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'accent'

const toneClass: Record<Tone, string> = {
  good: 'tone-good',
  warn: 'tone-warn',
  bad: 'tone-bad',
  neutral: 'tone-neutral',
  accent: 'tone-accent',
}

export function Tag({
  children,
  tone = 'neutral',
  pulse = false,
  dot = true,
  className,
}: {
  children: ReactNode
  tone?: Tone
  pulse?: boolean
  dot?: boolean
  className?: string
}) {
  return (
    <Badge variant="secondary" className={cn('gap-1.5 border px-2.5 py-0.5', toneClass[tone], className)}>
      {dot && (
        <span
          aria-hidden="true"
          className={cn(
            'size-1.5 shrink-0 rounded-full bg-[var(--tone-dot)]',
            pulse && 'live-dot',
          )}
        />
      )}
      {children}
    </Badge>
  )
}

export function ActionTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export const health = {
  healthy: '在线',
  degraded: '降级',
  down: '离线',
  inactive: '未激活',
  unknown: '未知',
}

export const modes: Record<Mode, string> = { manage_only: '仅管理', manage_and_run: '本机运行' }

export const sources: Partial<Record<Tunnel['config_src'], string>> = {
  cloudflare: '远程托管',
  local: '本地配置只读',
}

export function displaySource(t: Tunnel) {
  return !t.config_src && t.remote_config ? 'cloudflare' : t.config_src
}

export function sourceLabel(t: Tunnel) {
  if (displaySource(t) === 'cloudflare' && t.config_src !== 'cloudflare') return '远程托管（只读）'
  return sources[t.config_src] ?? '来源未知'
}

export const tones: Record<Tunnel['status'], Tone> = {
  healthy: 'good',
  degraded: 'warn',
  down: 'bad',
  inactive: 'neutral',
  unknown: 'neutral',
}

export function Health({ status }: { status: Tunnel['status'] }) {
  return (
    <Tag tone={tones[status]} pulse={status === 'healthy'}>
      {health[status] || status}
    </Tag>
  )
}

const runnerStates = {
  running: '运行中',
  starting: '启动中',
  backing_off: '等待重试',
  error: '运行错误',
  stopped: '已停止',
  skipped_remote_active: '已跳过重复启动',
}

export function RunnerTag({ runner }: { runner: Runner }) {
  const s = runner.status
  return (
    <Tag
      tone={s === 'running' ? 'good' : s === 'error' ? 'bad' : s === 'stopped' ? 'neutral' : 'warn'}
      pulse={s === 'running'}
    >
      本机 · {runnerStates[s] ?? '未启动'}
    </Tag>
  )
}

export function date(value: string) {
  return value && !value.startsWith('0001')
    ? new Date(value).toLocaleString('zh-CN', { hour12: false })
    : '—'
}

export function Json({ value }: { value: unknown }) {
  return <pre>{JSON.stringify(value, null, 2)}</pre>
}

export function rawValue(form: FormData, key: string) {
  return String(form.get(key) ?? '')
}

export function value(form: FormData, key: string) {
  return rawValue(form, key).trim()
}

export function TokenNote() {
  return <p className="text-[12.5px] leading-relaxed">管理账号、域名与隧道配置所需的 Cloudflare API 令牌。</p>
}
