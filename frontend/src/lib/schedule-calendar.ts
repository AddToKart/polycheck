/**
 * Turns a professor's weekly classes and their actual class meetings into a calendar. Weekly
 * classes repeat on every week: PolyCheck does not know holidays or when a term starts and ends.
 */
import type { CalendarEvent, DayOfWeek, ScheduledClass } from '@polycheck/shared'

export const WEEK_DAYS: Array<{ key: DayOfWeek; label: string }> = [
  { key: 'Mon', label: 'Monday' },
  { key: 'Tue', label: 'Tuesday' },
  { key: 'Wed', label: 'Wednesday' },
  { key: 'Thu', label: 'Thursday' },
  { key: 'Fri', label: 'Friday' },
  { key: 'Sat', label: 'Saturday' },
  { key: 'Sun', label: 'Sunday' },
]

/** What PolyCheck knows about one class on one date. */
export type MeetingState = 'running' | 'held' | 'not_started' | 'planned' | 'not_recorded' | 'moved'

export const MEETING_STATE_LABELS: Record<MeetingState, string> = {
  running: 'In progress',
  held: 'Held',
  not_started: 'Created, not started',
  planned: 'Planned',
  not_recorded: 'No class recorded',
  moved: 'Moved to another date',
}

export interface CalendarMeeting {
  key: string
  sectionId: string
  sessionId?: string
  startTime: string
  endTime: string
  room: string
  subjectCode: string
  subjectName: string
  classLabel: string
  state: MeetingState
  /** A meeting outside the weekly schedule, such as a make-up class. */
  extra: boolean
}

const toUtc = (date: string) => new Date(`${date}T00:00:00Z`)
export const isoDate = (date: Date) => date.toISOString().slice(0, 10)

/** 0 for Monday through 6 for Sunday. */
export const weekdayIndex = (date: string) => (toUtc(date).getUTCDay() + 6) % 7
export const weekdayKey = (date: string): DayOfWeek => WEEK_DAYS[weekdayIndex(date)].key

/** `month` is `YYYY-MM`. */
export function shiftMonth(month: string, by: number) {
  const date = toUtc(`${month}-01`)
  date.setUTCMonth(date.getUTCMonth() + by)
  return isoDate(date).slice(0, 7)
}

export function monthLabel(month: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(toUtc(`${month}-01`))
}

export function monthRange(month: string) {
  const end = toUtc(`${shiftMonth(month, 1)}-01`)
  end.setUTCDate(0)
  return { startDate: `${month}-01`, endDate: isoDate(end) }
}

/** The month as whole weeks from Monday; days of the neighbouring months are null. */
export function monthWeeks(month: string): Array<Array<string | null>> {
  const { startDate, endDate } = monthRange(month)
  const cells: Array<string | null> = Array<null>(weekdayIndex(startDate)).fill(null)
  for (let day = 1; day <= Number(endDate.slice(8)); day += 1) cells.push(`${month}-${String(day).padStart(2, '0')}`)
  while (cells.length % 7 !== 0) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7))
}

export const classLabel = (item: ScheduledClass) => `${item.course} ${item.section}`.trim()

const byTime = (left: { startTime: string; endTime: string }, right: { startTime: string; endTime: string }) =>
  left.startTime.localeCompare(right.startTime) || left.endTime.localeCompare(right.endTime)

/** Everything on one date: the weekly classes, with what really happened where a meeting exists. */
export function meetingsOn(date: string, classes: ScheduledClass[], events: CalendarEvent[], today: string): CalendarMeeting[] {
  const day = weekdayKey(date)
  const byId = new Map(classes.map((item) => [item.sectionId, item]))
  const onDate = events.filter((event) => event.date === date && byId.has(event.sectionId))
  const movedAway = new Set(
    events.filter((event) => event.rescheduledFromDate === date).map((event) => event.sectionId),
  )
  const used = new Set<string>()

  const stateOf = (event: CalendarEvent): MeetingState =>
    event.status === 'active' ? 'running' : event.status === 'completed' ? 'held' : 'not_started'

  const base = (item: ScheduledClass) => ({
    sectionId: item.sectionId,
    subjectCode: item.subjectCode,
    subjectName: item.subjectName,
    classLabel: classLabel(item),
  })

  const planned = classes.flatMap((item) =>
    item.meetings
      .filter((meeting) => meeting.day === day)
      .map((meeting): CalendarMeeting => {
        const free = onDate.filter((event) => event.sectionId === item.sectionId && !used.has(event.id))
        const event = free.find((candidate) => candidate.startTime === meeting.startTime) ?? free[0]
        if (event) used.add(event.id)
        return {
          ...base(item),
          key: `${item.sectionId}-${meeting.startTime}`,
          sessionId: event?.id,
          startTime: event?.startTime ?? meeting.startTime,
          endTime: event?.endTime ?? meeting.endTime,
          room: event?.room ?? meeting.room,
          state: event
            ? stateOf(event)
            : movedAway.has(item.sectionId)
              ? 'moved'
              : date < today
                ? 'not_recorded'
                : 'planned',
          extra: false,
        }
      }),
  )
  const extras = onDate
    .filter((event) => !used.has(event.id))
    .map((event): CalendarMeeting => ({
      ...base(byId.get(event.sectionId)!),
      key: event.id,
      sessionId: event.id,
      startTime: event.startTime,
      endTime: event.endTime,
      room: event.room ?? '',
      state: stateOf(event),
      extra: true,
    }))
  return [...planned, ...extras].sort(byTime)
}

export interface Clash {
  day: DayOfWeek
  first: { sectionId: string; label: string; startTime: string; endTime: string }
  second: { sectionId: string; label: string; startTime: string; endTime: string }
}

/** Weekly classes of one professor whose times overlap. */
export function findClashes(classes: ScheduledClass[]): Clash[] {
  return WEEK_DAYS.flatMap(({ key }) => {
    const meetings = classes
      .flatMap((item) =>
        item.meetings
          .filter((meeting) => meeting.day === key)
          .map((meeting) => ({
            sectionId: item.sectionId,
            label: `${item.subjectCode} · ${classLabel(item)}`,
            startTime: meeting.startTime,
            endTime: meeting.endTime,
          })),
      )
      .sort(byTime)
    return meetings.flatMap((first, index) =>
      meetings
        .slice(index + 1)
        .filter((second) => second.startTime < first.endTime)
        .map((second) => ({ day: key, first, second })),
    )
  })
}

export const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + (minutes || 0)
}

/** Puts overlapping blocks of one day side by side. */
export function layoutDay<T extends { startTime: string; endTime: string }>(items: T[]) {
  const sorted = [...items].sort(byTime)
  const placed: Array<{ item: T; lane: number; lanes: number }> = []
  let group: Array<{ item: T; lane: number; lanes: number }> = []
  let groupEnd = ''
  let laneEnds: string[] = []
  const close = () => {
    for (const entry of group) entry.lanes = laneEnds.length
    placed.push(...group)
    group = []
    laneEnds = []
  }
  for (const item of sorted) {
    if (group.length > 0 && item.startTime >= groupEnd) close()
    let lane = laneEnds.findIndex((end) => end <= item.startTime)
    if (lane === -1) lane = laneEnds.push(item.endTime) - 1
    else laneEnds[lane] = item.endTime
    group.push({ item, lane, lanes: 1 })
    if (group.length === 1 || item.endTime > groupEnd) groupEnd = item.endTime
  }
  close()
  return placed
}

/** Hours of class in one week. */
export function weeklyHours(classes: ScheduledClass[]) {
  const minutes = classes
    .flatMap((item) => item.meetings)
    .reduce((sum, meeting) => sum + Math.max(0, minutesOf(meeting.endTime) - minutesOf(meeting.startTime)), 0)
  return Math.round((minutes / 60) * 10) / 10
}
