import * as React from 'react'
import { cn } from '@/lib/utils'

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-9.5 w-full min-w-0 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface-subtle)] px-3 py-1 text-[13px] text-foreground shadow-[inset_0_1px_2px_rgba(15,23,42,0.03)] transition-[border-color,box-shadow,background-color] duration-150 outline-none selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground hover:border-[var(--accent-ring)] focus-visible:border-[var(--brand-accent)] focus-visible:bg-[var(--surface-solid)] focus-visible:ring-[3px] focus-visible:ring-[var(--accent-ring)] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
