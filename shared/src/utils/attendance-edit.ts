/**
 * When a professor may still change attendance marks by hand. After a class ends the professor has a window set
 * by the super admin (`attendance_edit_window_hours`); after it the marks are recorded and change only through a
 * dispute, an excuse approval, or an attendance import that fills students who never checked in.
 *
 * Mirrored in `polycheck_mobile/lib/src/core/utils/attendance_edit.dart`. The server enforces it; the screens use
 * it to explain and hide the buttons.
 */

export const ATTENDANCE_EDIT_WINDOW_SETTING = 'attendance_edit_window_hours'
export const DEFAULT_ATTENDANCE_EDIT_WINDOW_HOURS = 24
export const MAX_ATTENDANCE_EDIT_WINDOW_HOURS = 168

/** The campus is in the Philippines (UTC+8, no daylight saving). */
const CAMPUS_OFFSET = '+08:00'

export interface AttendanceEditClass {
  /** Campus date, `YYYY-MM-DD`. */
  date: string
  /** `HH:mm`. */
  endTime: string
  isActive?: boolean
  /** When attendance was ended, by the professor or automatically. */
  endedAt?: string | Date | null
}

/** Reads a stored window; anything unreadable falls back to the default. */
export function attendanceEditWindowHours(value: string | number | null | undefined): number {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? '').trim(), 10)
  if (!Number.isSafeInteger(parsed)) return DEFAULT_ATTENDANCE_EDIT_WINDOW_HOURS
  return Math.min(MAX_ATTENDANCE_EDIT_WINDOW_HOURS, Math.max(0, parsed))
}

/** When the class ended: when attendance was ended, else its scheduled end. Null while it is running. */
export function attendanceClassEnd(session: AttendanceEditClass): Date | null {
  if (session.endedAt) {
    const ended = new Date(session.endedAt)
    return Number.isNaN(ended.getTime()) ? null : ended
  }
  if (session.isActive) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(session.date) || !/^\d{2}:\d{2}$/.test(session.endTime)) return null
  const scheduled = new Date(`${session.date}T${session.endTime}:00${CAMPUS_OFFSET}`)
  return Number.isNaN(scheduled.getTime()) ? null : scheduled
}

/** The last moment a professor may change a mark by hand, or null while the class has not ended. */
export function attendanceEditDeadline(session: AttendanceEditClass, windowHours: number): Date | null {
  const end = attendanceClassEnd(session)
  return end ? new Date(end.getTime() + attendanceEditWindowHours(windowHours) * 3_600_000) : null
}

/** True once the marks of this class are recorded and only disputes and excuses may change them. */
export function isAttendanceRecorded(session: AttendanceEditClass, windowHours: number, now: Date | number = Date.now()): boolean {
  const deadline = attendanceEditDeadline(session, windowHours)
  return deadline !== null && new Date(now).getTime() > deadline.getTime()
}

/** Statuses the professor never sets by hand: their own queues decide them. */
export const REVIEW_QUEUE_STATUSES = ['disputed', 'excused'] as const

export const ATTENDANCE_RECORDED_MESSAGE =
  'This class’s attendance is already recorded. A student who thinks a mark is wrong can file a dispute, or ask for an excuse.'

// ── How long after a class a student may dispute a mark or ask for an excuse ──

export const REQUEST_WINDOW_SETTING = 'request_window_days'
export const DEFAULT_REQUEST_WINDOW_DAYS = 14
export const MAX_REQUEST_WINDOW_DAYS = 365

/** Reads a stored window in days; 0 means no limit. Anything unreadable falls back to the default. */
export function requestWindowDays(value: string | number | null | undefined): number {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? '').trim(), 10)
  if (!Number.isSafeInteger(parsed)) return DEFAULT_REQUEST_WINDOW_DAYS
  return Math.min(MAX_REQUEST_WINDOW_DAYS, Math.max(0, parsed))
}

/** The last campus day a dispute or excuse may be filed for a class held on `classDate`, or null for no limit. */
export function requestDeadline(classDate: string, days: number): string | null {
  const window = requestWindowDays(days)
  if (window === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(classDate)) return null
  const day = new Date(`${classDate}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + window)
  return day.toISOString().slice(0, 10)
}

/** True once the window for disputes and excuses on this class has closed (campus dates, inclusive). */
export function isPastRequestWindow(classDate: string, days: number, today: string): boolean {
  const deadline = requestDeadline(classDate, days)
  return deadline !== null && today > deadline
}
