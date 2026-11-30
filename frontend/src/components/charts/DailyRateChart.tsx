'use client'

import { useState } from 'react'
import { formatDisplayDate } from '@polycheck/shared/utils'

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

/**
 * Attendance rate by day: one series, so one color and no legend. Each bar answers on hover and
 * keyboard focus, and the same figures are available as a table.
 */
export function DailyRateChart({ days, label }: { days: DailyMarks[]; label: string }) {
  const [active, setActive] = useState<number | null>(null)
  if (days.length === 0) return <p className="py-10 text-center text-sm text-zinc-500">No days to show.</p>
  const shown = active === null ? null : days[active]
  // About eight date labels, however long the period is.
  const every = Math.max(1, Math.ceil(days.length / 8))

  return (
    <figure aria-label={label}>
      <p className="min-h-5 text-sm text-zinc-700 dark:text-zinc-300" aria-live="polite">
        {shown ? dayDetail(shown) : 'Point at a day to see its figures.'}
      </p>
      <div className="mt-2 flex gap-2">
        <div aria-hidden="true" className="flex h-44 flex-col justify-between text-right text-xs tabular-nums text-zinc-500">
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-44 border-b border-zinc-300 dark:border-zinc-700">
            <span aria-hidden="true" className="absolute inset-x-0 top-0 border-t border-zinc-100 dark:border-zinc-800" />
            <span aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-zinc-100 dark:border-zinc-800" />
            <ul className="relative flex h-full items-end gap-0.5">
              {days.map((day, index) => {
                const rate = dailyRate(day)
                return (
                  <li key={day.date} className="flex h-full min-w-0 flex-1 items-end justify-center">
                    <button
                      type="button"
                      aria-label={dayDetail(day)}
                      onMouseEnter={() => setActive(index)}
                      onMouseLeave={() => setActive(null)}
                      onFocus={() => setActive(index)}
                      onBlur={() => setActive(null)}
                      className="group flex h-full w-full items-end justify-center focus-visible:outline-2 focus-visible:outline-golden"
                    >
                      {rate === null ? (
                        <span className="h-1 w-full max-w-8 bg-zinc-200 dark:bg-zinc-700" />
                      ) : (
                        <span
                          className="w-full max-w-8 bg-maroon transition-colors group-hover:bg-maroon-dark dark:bg-golden dark:group-hover:bg-golden-dark"
                          style={{ height: `${Math.max(rate, 2)}%` }}
                        />
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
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
