import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { Slot } from 'radix-ui'

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-[10px] text-[13px] font-medium whitespace-nowrap transition-all duration-150 outline-none active:scale-[0.98] focus-visible:ring-[3px] focus-visible:ring-[var(--accent-ring)] disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'saas-btn-primary',
        destructive:
          'border border-white/15 bg-gradient-to-b from-[#ef4461] to-[#dc264c] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_14px_-3px_rgba(220,38,76,0.48)] hover:brightness-105',
        outline:
          'border border-[var(--line-strong)] bg-[var(--surface)] text-foreground shadow-[var(--specular),0_1px_2px_rgba(15,23,42,0.04)] hover:border-[var(--accent-ring)] hover:bg-[var(--surface-solid)]',
        secondary:
          'border border-[var(--line)] bg-[var(--surface-subtle)] text-secondary-foreground hover:bg-[var(--surface-hover)] hover:text-foreground',
        ghost: 'text-[var(--ink-2)] hover:bg-[var(--surface-hover)] hover:text-foreground',
        link: 'text-[var(--brand-accent)] underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-3.5 py-2 has-[>svg]:px-3',
        xs: "h-7 gap-1 rounded-lg px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        sm: 'h-8 gap-1.5 rounded-[9px] px-3 text-xs has-[>svg]:px-2.5',
        lg: 'h-10 rounded-[11px] px-5 has-[>svg]:px-4',
        icon: 'size-9',
        'icon-xs': "size-7 rounded-lg [&_svg:not([class*='size-'])]:size-3.5",
        'icon-sm': 'size-8 rounded-[9px]',
        'icon-lg': 'size-10 rounded-[11px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : 'button'

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
