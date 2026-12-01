import type { AttendanceExportOptions, AttendanceExportPreview } from '@polycheck/shared'
import type { SectionAttendanceMeta, SectionAttendanceRows, SectionAttendanceSource } from './docs.service'

type Meeting = SectionAttendanceSource['sessions'][number] & {
  activities?: string | null
  _count?: { attendanceRecords: number }
}

const DAY_MS = 86_400_000
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const MARKS: Record<string, string> = {
  present: 'P',
  late: 'L',
  absent: 'A',
  excused: 'E',
  incomplete: 'I',
  pending: 'Pnd',
  disputed: 'D',
}
const LEGEND = [
  'P · Present',
  'L · Late',
  'A · Absent',
  'E · Excused',
  'I · Incomplete',
  'Pnd · Pending',
  'D · Disputed',
  '– · No record',
]
const TOTALS = ['present', 'late', 'absent', 'excused', 'incomplete'] as const

export interface AttendanceRegister extends AttendanceExportPreview {
  institutionName: string
}

export function buildAttendanceRegister(
  meta: SectionAttendanceMeta,
  built: SectionAttendanceRows,
  source: SectionAttendanceSource,
  schedule: Meeting[],
  options: AttendanceExportOptions,
  preview = false,
): AttendanceRegister {
  const visibleIds = new Set(built.sessions.map((meeting) => meeting.id))
  const meetings = schedule.filter(
    (meeting) =>
      visibleIds.has(meeting.id) ||
      meeting.isActive ||
      meeting.endedAt != null ||
      (meeting._count?.attendanceRecords ?? 0) > 0,
  )
  const start = Date.parse(schedule[0]?.date ?? '1970-01-01')
  const weekday = new Date(start).getUTCDay()
  const monday = start - ((weekday + 6) % 7) * DAY_MS
  const byWeek = new Map<number, number>()
  const byDate = new Map<string, number>()
  const numbered = meetings.map((meeting, index) => {
    const week = Math.floor((Date.parse(meeting.date) - monday) / (7 * DAY_MS)) + 1
    const weekPosition = (byWeek.get(week) ?? 0) + 1
    const datePosition = (byDate.get(meeting.date) ?? 0) + 1
    byWeek.set(week, weekPosition)
    byDate.set(meeting.date, datePosition)
    return { meeting, week, weekPosition, datePosition, number: index + 1 }
  })
  const visible = numbered.filter(({ meeting }) => visibleIds.has(meeting.id))
  const labels = visible.map(({ meeting, week, weekPosition, datePosition, number }) => {
    const date = dateFormat.format(new Date(meeting.date))
    const dateLabel = (byDate.get(meeting.date) ?? 0) > 1 ? date + ' (' + datePosition + ')' : date
    switch (options.layout) {
      case 'week':
        return 'W' + week + ((byWeek.get(week) ?? 0) > 1 ? '-' + weekPosition : '')
      case 'week-date':
        return 'W' + week + ' / ' + dateLabel
      case 'meeting':
        return 'Meeting ' + number
      default:
        return dateLabel
    }
  })

  const details = new Set(options.details)
  const showTotals = details.has('totals')
  const showRate = details.has('rate')
  const shownMeetings = options.layout === 'summary' ? 0 : preview ? Math.min(4, visible.length) : visible.length
  const shown = visible.slice(0, shownMeetings)
  const rosterIds = new Set(source.section.enrollments.map(({ student }) => student.id))
  const studentIds = [...new Set([...rosterIds, ...source.records.map(({ studentId }) => studentId)])]
  const marks = new Map<string, Map<string, string>>()
  for (const record of source.records) {
    const meeting = marks.get(record.sessionId) ?? new Map<string, string>()
    meeting.set(record.studentId, MARKS[record.status] ?? record.status)
    marks.set(record.sessionId, meeting)
  }

  const rows = (preview ? built.summary.slice(0, 4) : built.summary).map((student, index) => [
    student.studentNumber,
    student.fullName,
    ...shown.map(
      ({ meeting }) =>
        marks.get(meeting.id)?.get(studentIds[index]) ?? (rosterIds.has(studentIds[index]) ? 'Pnd' : '–'),
    ),
    ...(showTotals ? TOTALS.map((status) => student[status]) : []),
    ...(showRate ? [student.rate] : []),
  ])
  const notes = details.has('notes')
    ? visible.flatMap(({ meeting }, index) => {
        const note = meeting.activities?.trim()
        return note ? [labels[index] + ' (' + meeting.date + ') — ' + note] : []
      })
    : []

  return {
    institutionName: meta.institutionName,
    title: 'Section attendance report',
    context: [
      meta.subjectName + ' (' + meta.subjectCode + ') · ' + meta.sectionName,
      meta.semester + ' · ' + meta.professorName,
      meta.rangeLabel,
    ],
    columns: [
      'Student number',
      'Student',
      ...labels.slice(0, shownMeetings),
      ...(showTotals ? ['Present', 'Late', 'Absent', 'Excused', 'Incomplete'] : []),
      ...(showRate ? ['Rate'] : []),
    ],
    rows,
    studentCount: built.summary.length,
    meetingCount: visible.length,
    shownMeetings,
    legend: details.has('legend') && shownMeetings > 0 ? LEGEND : [],
    notes: preview ? notes.slice(0, 3) : notes,
    signatureLines: details.has('signatures')
      ? [
          'Prepared by ________________________  Date __________',
          'Verified by ________________________  Date __________',
        ]
      : [],
  }
}
