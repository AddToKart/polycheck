'use client'

import type { ScheduledClass } from '@polycheck/shared'
import { formatTimeRange } from '@polycheck/shared/utils'
import { WEEK_DAYS, classLabel, layoutDay, minutesOf } from '@/lib/schedule-calendar'
import { cn } from '@/lib/utils'

const HOUR_PX = 64

const hourLabel = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 || hour === 24 ? 'AM' : 'PM'}`

/** One professor's week on a time grid. Classes that overlap sit side by side and are marked. */
export function WeekTimetable({ classes }: { classes: ScheduledClass[] }) {
  const days = WEEK_DAYS.map((day) => ({
    ...day,
    blocks: layoutDay(
      classes.flatMap((item) =>
        item.meetings
          .filter((meeting) => meeting.day === day.key)
          .map((meeting) => ({ ...meeting, sectionId: item.sectionId, code: item.subjectCode, label: classLabel(item) })),
      ),
    ),
  })).filter((day) => day.blocks.length > 0)

  if (days.length === 0) return null

  const all = days.flatMap((day) => day.blocks.map((block) => block.item))
  const first = Math.floor(Math.min(...all.map((item) => minutesOf(item.startTime))) / 60)
  const last = Math.ceil(Math.max(...all.map((item) => minutesOf(item.endTime))) / 60)
  const hours = Array.from({ length: last - first }, (_, index) => first + index)
  const height = hours.length * HOUR_PX
  // A day with many classes at the same time gets more width, so no block becomes a sliver.
  const columns = days.map((day) => `minmax(${Math.max(...day.blocks.map((block) => block.lanes)) * 6.5 + 2}rem, 1fr)`)

  return (
    <section aria-label="Weekly timetable" className="overflow-x-auto overscroll-x-contain border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="grid min-w-max lg:min-w-full" style={{ gridTemplateColumns: `4rem ${columns.join(' ')}` }}>
        <span className="bg-maroon-dark" />
        {days.map((day) => (
          <h3 key={day.key} className="border-l border-white/15 bg-maroon-dark px-3 py-2 text-center text-xs font-bold text-golden">
            {day.label}
          </h3>
        ))}
        <div aria-hidden="true" className="relative" style={{ height }}>
          {hours.map((hour, index) => (
            <span key={hour} className="absolute right-2 text-xs tabular-nums text-zinc-500" style={{ top: index * HOUR_PX + 2 }}>
              {hourLabel(hour)}
            </span>
          ))}
        </div>
        {days.map((day) => (
          <ul key={day.key} aria-label={day.label} className="relative border-l border-zinc-200 dark:border-zinc-800" style={{ height }}>
            {hours.map((hour, index) => (
              <li key={hour} aria-hidden="true" className="absolute inset-x-0 border-t border-zinc-100 dark:border-zinc-800" style={{ top: index * HOUR_PX }} />
            ))}
            {day.blocks.map(({ item, lane, lanes }) => (
              <li
                key={`${item.sectionId}-${item.startTime}`}
                title={`${item.code} · ${item.label} · ${formatTimeRange(item.startTime, item.endTime)}${item.room ? ` · ${item.room}` : ''}${lanes > 1 ? ' · overlaps another class' : ''}`}
                className={cn(
                  'absolute overflow-hidden border border-l-[3px] px-1.5 py-1 text-xs',
                  lanes > 1
                    ? 'border-amber-700 bg-amber-50 text-amber-950 dark:bg-amber-950/60 dark:text-amber-100'
                    : 'border-maroon/40 border-l-maroon bg-maroon/5 text-maroon-dark dark:border-golden/40 dark:border-l-golden dark:bg-golden/10 dark:text-golden',
                )}
                style={{
                  top: ((minutesOf(item.startTime) - first * 60) / 60) * HOUR_PX,
                  height: Math.max(28, ((minutesOf(item.endTime) - minutesOf(item.startTime)) / 60) * HOUR_PX - 2),
                  left: `calc(${(lane / lanes) * 100}% + 2px)`,
                  width: `calc(${100 / lanes}% - 4px)`,
                }}
              >
                <span className="block truncate font-bold">{item.code}</span>
                <span className="block truncate">{item.label}</span>
                <span className="block truncate">{formatTimeRange(item.startTime, item.endTime)}</span>
                {item.room ? <span className="block truncate">{item.room}</span> : null}
                {lanes > 1 ? <span className="block truncate font-bold">Overlaps</span> : null}
              </li>
            ))}
          </ul>
        ))}
      </div>
    </section>
  )
}
