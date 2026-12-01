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
  /** Shown in a square beside the title, in place of the plain gold marker. */
  icon?: ReactNode
}

/** A titled block with a gold marker, used wherever a page has more than one part. */
export function Panel({ title, description, actions, children, className, flush, id, icon }: PanelProps) {
  const headingId = `${id ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-heading`
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn('border border-zinc-200 bg-white shadow-[0_1px_2px_rgba(74,10,11,0.05)] dark:border-zinc-800 dark:bg-zinc-900', className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-zinc-200 bg-[linear-gradient(90deg,rgba(123,17,19,0.06),rgba(123,17,19,0)_62%)] px-4 py-3 dark:border-zinc-800 dark:bg-[linear-gradient(90deg,rgba(255,223,0,0.07),rgba(255,223,0,0)_62%)]">
        <div className={cn('min-w-0', icon && 'flex items-center gap-3')}>
          {icon ? (
            <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center bg-maroon text-golden [&_svg]:h-[1.1rem] [&_svg]:w-[1.1rem]">
              {icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <h2 id={headingId} className="flex items-center gap-2.5 font-heading text-base font-bold text-foreground">
              {icon ? null : <span aria-hidden="true" className="h-4 w-[3px] shrink-0 bg-golden" />}
              {title}
            </h2>
            {description ? <p className={cn('mt-0.5 text-xs text-zinc-600 dark:text-zinc-400', !icon && 'pl-[13px]')}>{description}</p> : null}
          </div>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      <div className={flush ? undefined : 'p-4'}>{children}</div>
    </section>
  )
}
