'use client'

import { useState, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export interface RowAction {
  label: string
  onSelect: () => void
  icon?: ReactNode
  disabled?: boolean
  /** Why it is unavailable, shown as a tooltip. */
  title?: string
  /** Destructive actions are set apart; they must still ask for confirmation. */
  destructive?: boolean
}

/** A row keeps one main button; the rest of its actions are here. */
export function RowMenu({ label, actions, className }: { label: string; actions: RowAction[]; className?: string }) {
  const [open, setOpen] = useState(false)
  if (actions.length === 0) return null
  const ordered = [...actions.filter((action) => !action.destructive), ...actions.filter((action) => action.destructive)]
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title="More actions"
          // Rows are often clickable themselves.
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          className={cn(
            'inline-flex h-9 w-9 shrink-0 items-center justify-center border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/40 max-md:h-11 max-md:w-11 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:focus-visible:ring-golden/40',
            className,
          )}
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-1" onClick={(event) => event.stopPropagation()}>
        <ul>
          {ordered.map((action, index) => (
            <li
              key={action.label}
              className={cn(
                action.destructive && !ordered[index - 1]?.destructive && index > 0 && 'mt-1 border-t border-zinc-200 pt-1 dark:border-zinc-700',
              )}
            >
              <button
                type="button"
                disabled={action.disabled}
                title={action.title}
                onClick={() => {
                  setOpen(false)
                  action.onSelect()
                }}
                className={cn(
                  'flex min-h-10 w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0',
                  action.destructive ? 'text-red-700 dark:text-red-400' : 'text-foreground',
                )}
              >
                {action.icon}
                {action.label}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
