import type { MonitoringFormAttendance } from '@polycheck/shared'

/**
 * What stands in a student's "Time of Attendance" cell, where a signature would be.
 *
 * A signature says "I was here". So a time is printed only when the student's own check-in produced it.
 * Every other record also carries a timestamp (when the class was started, when a professor typed a mark,
 * when a sheet was imported), and printing one of those would look like proof the student was there.
 */

export interface SheetRecord {
  status: string
  timestamp: Date
  manuallySet: boolean
  importId: string | null
  deviceId: string | null
  tokenSnapshot: string | null
  checkInToken: string | null
  checkOutToken: string | null
  checkInTime: Date | null
  checkOutTime: Date | null
  acceptedScanAttemptId: string | null
  checkInAttemptId: string | null
  checkOutAttemptId: string | null
  checkInAttempt: { timestamp: Date } | null
  checkOutAttempt: { timestamp: Date } | null
}

/** `deviceId` the server writes for a mark typed by the professor. */
const TYPED_BY_PROFESSOR = 'manual'

/** Whether the student's own device produced anything on this record. */
export function hasOwnCheckIn(record: SheetRecord): boolean {
  return Boolean(
    record.tokenSnapshot ||
    record.checkInToken ||
    record.checkOutToken ||
    record.checkInTime ||
    record.checkOutTime ||
    record.acceptedScanAttemptId ||
    record.checkInAttemptId ||
    record.checkOutAttemptId ||
    (record.deviceId && record.deviceId !== TYPED_BY_PROFESSOR),
  )
}

export function checkInTimes(record: SheetRecord, online: boolean): { in: Date | null; out: Date | null } {
  if (!hasOwnCheckIn(record)) return { in: null, out: null }
  if (!online) {
    return { in: record.checkInTime ?? record.checkInAttempt?.timestamp ?? record.timestamp, out: null }
  }
  const out = record.checkOutTime ?? record.checkOutAttempt?.timestamp ?? null
  const left = Boolean(out || record.checkOutToken || record.checkOutAttemptId)
  // A student who only checked out has a `timestamp` from when the class started, which is not a check-in.
  // The gateway writes no check-in time of its own, so its `timestamp` counts only when nothing says otherwise.
  const entered = record.checkInTime ?? record.checkInAttempt?.timestamp ?? (left ? null : record.timestamp)
  return { in: entered, out }
}

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})

/** `5:32 PM`, campus time. */
export function campusClock(value: Date): string {
  // Some runtimes separate AM/PM with a narrow space the PDF's built-in fonts cannot draw.
  return clock.format(value).replace(/\s+/g, ' ')
}

const STATUS_WORD: Record<string, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  excused: 'Excused',
  incomplete: 'Incomplete',
  disputed: 'For review',
  pending: 'Not yet recorded',
}

/** The text of one student's cell. `record` is undefined when the class has no record for them. */
export function attendanceEntry(record: SheetRecord | undefined, online: boolean): string {
  if (!record) return 'No record'
  const word = STATUS_WORD[record.status] ?? record.status
  // Absent means "was not here", so no time stands beside it even if a refused or reversed scan exists.
  const times = record.status === 'absent' ? { in: null, out: null } : checkInTimes(record, online)
  const parts: string[] = []
  if (online) {
    if (times.in) parts.push(`In ${campusClock(times.in)}`)
    if (times.out) parts.push(`Out ${campusClock(times.out)}`)
  } else if (times.in) {
    parts.push(campusClock(times.in))
  }

  if (!parts.length) {
    if (record.status === 'absent' || record.status === 'pending') return word
    if (record.importId) return `${word} (imported by instructor)`
    if (record.manuallySet) return `${word} (marked by instructor)`
    return word
  }
  const time = parts.join(', ')
  // "Present" is what a time already says; every other status is spelled out.
  const label = record.status === 'present' ? '' : record.status === 'pending' ? 'Pending' : word
  const changed = record.manuallySet ? 'set by instructor' : ''
  const notes = [label, changed].filter(Boolean).join(', ')
  return notes ? `${time} (${notes})` : time
}

export function countAttendance(records: Array<SheetRecord | undefined>): MonitoringFormAttendance {
  const counts: MonitoringFormAttendance = {
    students: records.length,
    present: 0,
    late: 0,
    absent: 0,
    excused: 0,
    incomplete: 0,
    disputed: 0,
    unrecorded: 0,
  }
  for (const record of records) {
    switch (record?.status) {
      case 'present':
      case 'late':
      case 'absent':
      case 'excused':
      case 'incomplete':
      case 'disputed':
        counts[record.status] += 1
        break
      default:
        counts.unrecorded += 1
    }
  }
  return counts
}
