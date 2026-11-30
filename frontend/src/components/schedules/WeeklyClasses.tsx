import type { DayOfWeek, ScheduledClass } from '@polycheck/shared'
import { formatTimeRange } from '@polycheck/shared/utils'

const DAYS: Array<{ key: DayOfWeek; label: string }> = [
  { key: 'Mon', label: 'Monday' },
  { key: 'Tue', label: 'Tuesday' },
  { key: 'Wed', label: 'Wednesday' },
  { key: 'Thu', label: 'Thursday' },
  { key: 'Fri', label: 'Friday' },
  { key: 'Sat', label: 'Saturday' },
  { key: 'Sun', label: 'Sunday' },
]

/** One professor's week at a glance. Days with no class take no room. */
export function WeeklyClasses({ classes }: { classes: ScheduledClass[] }) {
  const days = DAYS.map((day) => ({
    ...day,
    meetings: classes
      .flatMap((item) => item.meetings.filter((meeting) => meeting.day === day.key).map((meeting) => ({ item, meeting })))
      .sort((a, b) => a.meeting.startTime.localeCompare(b.meeting.startTime)),
  })).filter((day) => day.meetings.length > 0)

  if (days.length === 0) return null

  return (
    <section aria-label="Weekly schedule" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
      {days.map((day) => (
        <div key={day.key} className="min-w-0 border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <h3 className="border-b border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-bold text-maroon dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-golden">
            {day.label}
          </h3>
          <ul className="space-y-2 p-2">
            {day.meetings.map(({ item, meeting }) => (
              <li key={`${item.sectionId}-${meeting.startTime}`} className="border-l-2 border-maroon pl-2 dark:border-golden">
                <p className="text-xs font-semibold text-foreground">{formatTimeRange(meeting.startTime, meeting.endTime)}</p>
                <p className="break-words text-xs text-zinc-700 dark:text-zinc-300">
                  {item.subjectCode} · {item.course} {item.section}
                </p>
                {meeting.room ? <p className="break-words text-xs text-zinc-500 dark:text-zinc-400">{meeting.room}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
