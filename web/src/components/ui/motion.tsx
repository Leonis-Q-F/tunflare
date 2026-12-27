import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export const springSnappy = {
  type: 'spring',
  stiffness: 460,
  damping: 34,
  mass: 0.72,
} as const

export const springGentle = {
  type: 'spring',
  stiffness: 320,
  damping: 30,
  mass: 0.85,
} as const

export const easeExpo = [0.22, 1, 0.36, 1] as const

export function PageReveal({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: easeExpo }}
      className={cn('min-w-0', className)}
    >
      {children}
    </motion.div>
  )
}

export function StaggerGrid({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: 0.05 } },
      }}
      className={className}
    >
      {children}
    </motion.div>
  )
}

export function StaggerCard({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 10 },
        visible: { opacity: 1, y: 0, transition: { duration: 0.28, ease: easeExpo } },
      }}
      whileHover={{ y: -2 }}
      transition={springGentle}
      className={cn('min-w-0', className)}
    >
      {children}
    </motion.div>
  )
}

export function Disclosure({
  title,
  open,
  onOpenChange,
  badge,
  children,
  className,
}: {
  title: ReactNode
  open: boolean
  onOpenChange: (next: boolean) => void
  badge?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)]',
        className,
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-[13px] font-semibold text-foreground transition-colors hover:bg-[var(--surface-hover)]"
      >
        <span className="flex items-center gap-2">
          {title}
          {badge}
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.2, ease: easeExpo }}
          className="text-muted-foreground"
        >
          <ChevronDown className="size-4" />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: easeExpo }}
            className="overflow-hidden"
          >
            <div className="border-t border-[var(--line)] p-4">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
