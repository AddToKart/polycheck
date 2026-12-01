import type { AttendanceExportLayout, AttendanceExportOptions, AttendanceExportPreview } from '@polycheck/shared'
import type { SectionAttendanceMeta, SectionAttendanceRows, SectionAttendanceSource } from './docs.service'
import type { AttendanceGrid, GridColumn } from './register-grid'

export type RegisterMeeting = SectionAttendanceSource['sessions'][number] & {
  activities?: string | null
  mode?: string | null
  heldOnline?: boolean | null
  _count?: { attendanceRecords: number }
}

const DAY_MS = 86_400_000
const utc = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' })
const dateFormat = utc({ month: 'short', day: 'numeric' })
const monthFormat = utc({ month: 'short' })
const longMonthFormat = utc({ month: 'long' })
const weekdayFormat = utc({ weekday: 'short' })

/** What a mark looks like on the grid. */
export const REGISTER_MARKS: Record<string, string> = {
  present: 'P',
  late: 'L',
  absent: 'A',
  excused: 'E',
  incomplete: 'I',
  pending: '?',
  disputed: 'D',
}
export const NO_RECORD = '–'
export const REGISTER_LEGEND = [
  'P · Present',
  'L · Late',
  'A · Absent',
  'E · Excused',
  'I · Incomplete',
  '? · Not yet final',
  'D · Disputed',
  '– · No record',
]
export const ONLINE_LEGEND = 'Shaded heading · Online class'

const TOTALS = [
  ['present', 'P'],
  ['late', 'L'],
  ['absent', 'A'],
  ['excused', 'E'],
  ['incomplete', 'I'],
] as const

const TOTAL_NAMES: Record<string, string> = {
  P: 'Present',
  L: 'Late',
  A: 'Absent',
  E: 'Excused',
  I: 'Incomplete',
}

/** Where a class falls in its term: which week, and which class of that week or day it is. */
export interface NumberedMeeting<T> {
  meeting: T
  week: number
  weekPosition: number
  datePosition: number
  datesThatDay: number
  classesThatWeek: number
  number: number
}

/**
 * Numbers classes in order. Week 1 is the week, Monday to Sunday, that holds the first class of
 * `anchor`, so a term that starts in the middle of a week still starts at week 1.
 */
export function numberMeetings<T extends { date: string }>(meetings: T[], anchor?: string): NumberedMeeting<T>[] {
  const start = Date.parse(anchor ?? meetings[0]?.date ?? '1970-01-01')
  const monday = start - ((new Date(start).getUTCDay() + 6) % 7) * DAY_MS
  const weekOf = (date: string) => Math.floor((Date.parse(date) - monday) / (7 * DAY_MS)) + 1
  const byWeek = new Map<number, number>()
  const byDate = new Map<string, number>()
  const placed = meetings.map((meeting, index) => {
    const week = weekOf(meeting.date)
    const weekPosition = (byWeek.get(week) ?? 0) + 1
    const datePosition = (byDate.get(meeting.date) ?? 0) + 1
    byWeek.set(week, weekPosition)
    byDate.set(meeting.date, datePosition)
    return { meeting, week, weekPosition, datePosition, number: index + 1 }
  })
  return placed.map((item) => ({
    ...item,
    datesThatDay: byDate.get(item.meeting.date) ?? 1,
    classesThatWeek: byWeek.get(item.week) ?? 1,
  }))
}

export const isOnlineMeeting = (meeting: { mode?: string | null; heldOnline?: boolean | null }) =>
  meeting.mode === 'online' || Boolean(meeting.heldOnline)

/** One class's heading, as the grid draws it and as a spreadsheet or preview names it. */
export function meetingHeading(
  item: NumberedMeeting<RegisterMeeting>,
  layout: Exclude<AttendanceExportLayout, 'summary'>,
): { column: GridColumn; label: string } {
  const date = new Date(item.meeting.date)
  const day = String(date.getUTCDate())
  const dated = dateFormat.format(date)
  const dateLabel = item.datesThatDay > 1 ? `${dated} (${item.datePosition})` : dated
  const online = isOnlineMeeting(item.meeting)
  const heading = (band: string, lines: string[], label: string) => ({
    column: { band, label: lines, online },
    label,
  })
  switch (layout) {
    case 'week':
      return heading(
        `W${item.week}`,
        [weekdayFormat.format(date)],
        item.classesThatWeek > 1 ? `W${item.week}-${item.weekPosition}` : `W${item.week}`,
      )
    case 'week-date':
      return heading(`W${item.week}`, [monthFormat.format(date), day], `W${item.week} / ${dateLabel}`)
    case 'meeting':
      return heading('Meeting', [String(item.number)], `Meeting ${item.number}`)
    default:
      return heading(
        longMonthFormat.format(date),
        item.datesThatDay > 1 ? [day, `(${item.datePosition})`] : [day],
        dateLabel,
      )
  }
}

export interface AttendanceRegister extends AttendanceExportPreview {
  institutionName: string
  /** The same marks, laid out for drawing. */
  grid: AttendanceGrid
}

export function buildAttendanceRegister(
  meta: SectionAttendanceMeta,
  built: SectionAttendanceRows,
  source: SectionAttendanceSource,
  schedule: RegisterMeeting[],
  options: AttendanceExportOptions,
  preview = false,
): AttendanceRegister {
  const visibleIds = new Set(built.sessions.map((meeting) => meeting.id))
  const ran = schedule.filter(
    (meeting) =>
      visibleIds.has(meeting.id) ||
      meeting.isActive ||
      meeting.endedAt != null ||
      (meeting._count?.attendanceRecords ?? 0) > 0,
  )
  // Numbers count every class of the term, so a shorter period keeps the same week and meeting numbers.
  const numbered = numberMeetings(ran, schedule[0]?.date)
  const visible = numbered.filter(({ meeting }) => visibleIds.has(meeting.id))
  const layout = options.layout === 'summary' ? 'date' : options.layout
  const headings = visible.map((item) => meetingHeading(item, layout))

  const details = new Set(options.details)
  const summaryOnly = options.layout === 'summary'
  const showTotals = details.has('totals')
  const showRate = details.has('rate')
  const shownMeetings = summaryOnly ? 0 : visible.length
  const shown = visible.slice(0, shownMeetings)

  const rosterIds = source.section.enrollments.map(({ student }) => student.id)
  const studentIds = [...new Set([...rosterIds, ...source.records.map(({ studentId }) => studentId)])]
  const marks = new Map<string, Map<string, string>>()
  for (const record of source.records) {
    const meeting = marks.get(record.sessionId) ?? new Map<string, string>()
    meeting.set(record.studentId, REGISTER_MARKS[record.status] ?? record.status)
    marks.set(record.sessionId, meeting)
  }

  const totalHeadings = [...(showTotals ? TOTALS.map(([, short]) => short) : []), ...(showRate ? ['Rate'] : [])]
  const gridRows = built.summary.map((student, index) => ({
    number: student.studentNumber,
    name: student.fullName,
    cells: shown.map(({ meeting }) => marks.get(meeting.id)?.get(studentIds[index]) ?? NO_RECORD),
    totals: [...(showTotals ? TOTALS.map(([status]) => student[status]) : []), ...(showRate ? [student.rate] : [])],
  }))

  const notes = details.has('notes')
    ? visible.flatMap(({ meeting }, index) => {
        const note = meeting.activities?.trim().replace(/\s*\r?\n\s*/g, '; ')
        return note ? [`${headings[index].label} (${meeting.date}) — ${note}`] : []
      })
    : []
  const anyOnline = shown.some(({ meeting }) => isOnlineMeeting(meeting))

  // A screen preview shows a few students and classes; the file holds all of them.
  const previewColumns = preview ? Math.min(4, shownMeetings) : shownMeetings
  const rows = (preview ? gridRows.slice(0, 4) : gridRows).map((row) => [
    row.number,
    row.name,
    ...row.cells.slice(0, previewColumns),
    ...row.totals,
  ])

  return {
    institutionName: meta.institutionName,
    title: 'Section attendance report',
    context: [
      `${meta.subjectName} (${meta.subjectCode}) · ${meta.sectionName}`,
      `${meta.semester} · ${meta.professorName}`,
      meta.rangeLabel,
    ],
    columns: [
      'Student number',
      'Student',
      ...headings.slice(0, previewColumns).map(({ label }) => label),
      ...totalHeadings.map((short) => TOTAL_NAMES[short] ?? short),
    ],
    rows,
    studentCount: built.summary.length,
    meetingCount: visible.length,
    shownMeetings: previewColumns,
    legend:
      details.has('legend') && shownMeetings > 0 ? [...REGISTER_LEGEND, ...(anyOnline ? [ONLINE_LEGEND] : [])] : [],
    notes: preview ? notes.slice(0, 3) : notes,
    signatureLines: details.has('signatures')
      ? [
          'Prepared by ________________________  Date __________',
          'Verified by ________________________  Date __________',
        ]
      : [],
    grid: {
      columns: headings.slice(0, shownMeetings).map(({ column }) => column),
      // A sheet of totals alone has room to say each one in full.
      totals: summaryOnly ? totalHeadings.map((short) => TOTAL_NAMES[short] ?? short) : totalHeadings,
      rows: gridRows,
    },
  }
}
