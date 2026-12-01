'use client'

import { cn } from '@/lib/utils'

export interface MarkAmount {
  key: string
  label: string
  value: number
  /** Tailwind background for this mark, the same color its badge uses. */
  bar: string
}

/**
 * What was recorded: the whole as one bar, then each mark on its own line. Every line is labelled
 * and numbered, so nothing depends on telling the colors apart.
 */
export function MarkBreakdown({ marks, showShare = false }: { marks: MarkAmount[]; showShare?: boolean }) {
  const total = marks.reduce((sum, mark) => sum + mark.value, 0)
  return (
    <div>
      <div aria-hidden="true" className="flex h-4 w-full gap-0.5 bg-zinc-100 dark:bg-zinc-800">
        {total > 0
          ? marks
              .filter((mark) => mark.value > 0)
              .map((mark) => <span key={mark.key} className={cn('grow-x h-full', mark.bar)} style={{ width: `${(mark.value / total) * 100}%` }} />)
          : null}
      </div>
      <ul className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">
        {marks.map((mark, index) => {
          const share = total > 0 ? Math.round((mark.value / total) * 100) : 0
          return (
            <li
              key={mark.key}
              className={cn('grid grid-cols-[0.625rem_6.25rem_minmax(0,1fr)_auto] items-center gap-2.5 py-1.5 text-sm', mark.value === 0 && 'opacity-55')}
            >
              <span aria-hidden="true" className={cn('h-2.5 w-2.5', mark.bar)} />
              <span className="text-zinc-700 dark:text-zinc-300">{mark.label}</span>
              <span aria-hidden="true" className="h-1.5 bg-zinc-100 dark:bg-zinc-800">
                <span className={cn('grow-x block h-full', mark.bar)} style={{ width: `${share}%`, animationDelay: `${index * 60}ms` }} />
              </span>
              <span className="min-w-8 text-right tabular-nums">
                <b>{mark.value}</b>
                {showShare ? <span className="ml-1 text-xs text-zinc-500">{share}%</span> : null}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
