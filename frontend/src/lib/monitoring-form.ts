import type { MonitoringFormClass } from '@polycheck/shared'

const clock = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return time
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`
}

/** `Sat, Oct 3 · 5:30 PM – 7:30 PM`. The date is a campus calendar date, so no time zone shifts it. */
export function classTimeLabel(item: Pick<MonitoringFormClass, 'date' | 'startTime' | 'endTime'>): string {
  const date = new Date(`${item.date}T00:00:00Z`)
  const day = Number.isNaN(date.getTime())
    ? item.date
    : new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(
        date,
      )
  return `${day} · ${clock(item.startTime)} – ${clock(item.endTime)}`
}

/** `25 present · 2 late · 1 absent of 28`, leaving out the counts that are zero. */
export function attendanceLine(item: Pick<MonitoringFormClass, 'attendance'>): string {
  const counts = item.attendance
  const parts = (
    [
      [counts.present, 'present'],
      [counts.late, 'late'],
      [counts.absent, 'absent'],
      [counts.excused, 'excused'],
      [counts.incomplete, 'incomplete'],
      [counts.disputed, 'for review'],
      [counts.unrecorded, 'not recorded'],
    ] as const
  )
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${count} ${word}`)
  if (!parts.length) return 'No students on the class list'
  return `${parts.join(' · ')} of ${counts.students}`
}

/** The months to offer: those with classes, plus the one being shown. Newest first. */
export function monthChoices(months: string[], shown: string): string[] {
  return [...new Set([...months, shown])].sort().reverse()
}
