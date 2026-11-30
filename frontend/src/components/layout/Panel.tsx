import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface PanelProps {
  title: string
  /** One line saying what is in the panel. */
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  /** Panels that hold lists or tables run edge to edge. */
  flush?: boolean
  id?: string
}

/** A titled block with a gold marker, used wherever a page has more than one part. */
export function Panel({ title, description, actions, children, className, flush, id }: PanelProps) {
  const headingId = `${id ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-heading`
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn('border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900', className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <div className="min-w-0">
          <h2 id={headingId} className="flex items-center gap-2.5 font-heading text-base font-bold text-foreground">
            <span aria-hidden="true" className="h-4 w-[3px] shrink-0 bg-golden" />
            {title}
          </h2>
          {description ? <p className="mt-0.5 pl-[13px] text-xs text-zinc-600 dark:text-zinc-400">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      <div className={flush ? undefined : 'p-4'}>{children}</div>
    </section>
  )
}
