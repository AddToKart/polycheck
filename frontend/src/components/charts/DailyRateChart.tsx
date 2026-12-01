'use client'

import { useState } from 'react'
import { formatDisplayDate } from '@polycheck/shared/utils'
import { cn } from '@/lib/utils'

export interface DailyMarks {
  date: string
  present: number
  late: number
  absent: number
  incomplete?: number
}

/** Present and late over every decided mark. Null when nothing was decided that day. */
export function dailyRate(day: DailyMarks): number | null {
  const counted = day.present + day.late + day.absent + (day.incomplete ?? 0)
  return counted === 0 ? null : Math.round(((day.present + day.late) / counted) * 100)
}

const attended = (day: DailyMarks) => day.present + day.late
const counted = (day: DailyMarks) => attended(day) + day.absent + (day.incomplete ?? 0)

const dayDetail = (day: DailyMarks) => {
  const rate = dailyRate(day)
  return rate === null
    ? `${formatDisplayDate(day.date)}: no attendance recorded`
    : `${formatDisplayDate(day.date)}: ${rate}% attended (${attended(day)} of ${counted(day)}; ${day.late} late, ${day.absent} absent)`
}

/** What the whole period says, in one sentence. */
export function periodSentence(days: DailyMarks[]) {
  const rated = days.filter((day) => counted(day) > 0)
  if (rated.length === 0) return 'No attendance was recorded in these days.'
  const total = rated.reduce((sum, day) => sum + counted(day), 0)
  const here = rated.reduce((sum, day) => sum + attended(day), 0)
  return `${Math.round((here / total) * 100)}% across ${rated.length} ${rated.length === 1 ? 'day' : 'days'} with classes. Point at a day for its figures.`
}

/**
 * Attendance rate by day: one series, so one color. When a required rate is given it is drawn as a
 * line, and days under it turn amber. Each bar answers on hover and keyboard focus, and the same
 * figures are available as a table.
 */
export function DailyRateChart({ days, label, target }: { days: DailyMarks[]; label: string; target?: number }) {
  const [active, setActive] = useState<number | null>(null)
  if (days.length === 0) return <p className="py-10 text-center text-sm text-zinc-500">No days to show.</p>
  const shown = active === null ? null : days[active]
  // About eight date labels, however long the period is.
  const every = Math.max(1, Math.ceil(days.length / 8))
  // The newest day with a figure carries it, so the latest value reads without pointing.
  const latest = days.reduce((found, day, index) => (counted(day) > 0 ? index : found), -1)

  return (
    <figure aria-label={label}>
      <p
        className={cn(
          'min-h-5 border-l-[3px] pl-2.5 text-sm transition-colors',
          shown ? 'border-golden font-semibold text-foreground' : 'border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400',
        )}
        aria-live="polite"
      >
        {shown ? dayDetail(shown) : periodSentence(days)}
      </p>
      <div className="mt-3 flex gap-2">
        <div aria-hidden="true" className="mt-5 flex h-44 flex-col justify-between text-right text-xs tabular-nums text-zinc-500">
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="pt-5">
            <div className="relative h-44 border-b border-zinc-300 dark:border-zinc-700">
              <span aria-hidden="true" className="absolute inset-x-0 top-0 border-t border-dashed border-zinc-200 dark:border-zinc-800" />
              <span aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-dashed border-zinc-200 dark:border-zinc-800" />
              <ul className="relative flex h-full items-end gap-0.5">
                {days.map((day, index) => {
                  const rate = dailyRate(day)
                  const below = rate !== null && target !== undefined && rate < target
                  return (
                    <li key={day.date} className="flex h-full min-w-0 flex-1 items-end justify-center">
                      <button
                        type="button"
                        aria-label={dayDetail(day)}
                        onMouseEnter={() => setActive(index)}
                        onMouseLeave={() => setActive(null)}
                        onFocus={() => setActive(index)}
                        onBlur={() => setActive(null)}
                        className="group relative flex h-full w-full items-end justify-center hover:bg-maroon/[0.06] focus-visible:outline-2 focus-visible:outline-golden dark:hover:bg-golden/10"
                      >
                        {index === latest && rate !== null ? (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-1/2 mb-1 -translate-x-1/2 text-xs font-bold tabular-nums text-foreground"
                            style={{ bottom: `${Math.max(rate, 2)}%` }}
                          >
                            {rate}%
                          </span>
                        ) : null}
                        {rate === null ? (
                          <span className="h-1 w-full max-w-8 bg-zinc-200 dark:bg-zinc-700" />
                        ) : (
                          <span
                            className={cn(
                              'grow-y w-full max-w-8 transition-[filter] group-hover:brightness-110',
                              below
                                ? 'bg-[linear-gradient(180deg,#E09A00,#B97F00)]'
                                : 'bg-[linear-gradient(180deg,#9B1B1E,#6A0E10)] dark:bg-[linear-gradient(180deg,#FFDF00,#E0B800)]',
                            )}
                            style={{ height: `${Math.max(rate, 2)}%`, animationDelay: `${Math.min(index, 30) * 18}ms` }}
                          />
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
              {target !== undefined ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-foreground/45"
                  style={{ bottom: `${Math.min(target, 100)}%` }}
                />
              ) : null}
            </div>
          </div>
          <div aria-hidden="true" className="mt-1 flex gap-0.5 text-xs text-zinc-500">
            {days.map((day, index) => (
              <span key={day.date} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">
                {index % every === 0 ? formatDisplayDate(day.date, { year: false, weekday: false }) : ''}
              </span>
            ))}
          </div>
        </div>
      </div>
      {target !== undefined ? (
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 bg-maroon dark:bg-golden" /> Met the required rate
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 bg-golden-dark" /> Below it
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="w-5 border-t-2 border-dashed border-foreground/45" /> Required {target}%
          </span>
        </p>
      ) : null}
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs font-semibold text-zinc-600 hover:text-maroon dark:text-zinc-400 dark:hover:text-golden">
          Show as a table
        </summary>
        <div className="mt-2 max-h-64 overflow-auto border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-zinc-50 text-left text-xs text-zinc-600 dark:bg-zinc-950 dark:text-zinc-400">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2 text-right">Rate</th>
                <th className="px-3 py-2 text-right">Present</th>
                <th className="px-3 py-2 text-right">Late</th>
                <th className="px-3 py-2 text-right">Absent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {days.map((day) => (
                <tr key={day.date}>
                  <td className="px-3 py-1.5">{formatDisplayDate(day.date)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{dailyRate(day) === null ? '—' : `${dailyRate(day)}%`}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{day.present}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{day.late}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{day.absent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}
