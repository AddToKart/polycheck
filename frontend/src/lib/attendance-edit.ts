'use client'

import { useEffect, useState } from 'react'
import {
  ATTENDANCE_EDIT_WINDOW_SETTING,
  DEFAULT_ATTENDANCE_EDIT_WINDOW_HOURS,
  attendanceEditDeadline,
  attendanceEditWindowHours,
  isAttendanceRecorded,
  type AttendanceEditClass,
} from '@polycheck/shared'
import { api } from '@/lib/api-client'

/**
 * The super admin's window for hand edits after a class, read once per page. While it loads the default is used;
 * the server enforces the real value either way.
 */
export function useAttendanceEditWindow() {
  const [hours, setHours] = useState(DEFAULT_ATTENDANCE_EDIT_WINDOW_HOURS)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let alive = true
    Promise.resolve()
      .then(() => api.getSettings())
      .then((rows) => {
        const row = rows.find((item) => item.key === ATTENDANCE_EDIT_WINDOW_SETTING)
        if (alive && row) setHours(attendanceEditWindowHours(row.value))
      })
      .catch(() => undefined)
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])
  return { hours, now }
}

export interface EditLock {
  /** Past the window: only disputes, excuses and the import may change a mark. */
  recorded: boolean
  /** The last moment a hand edit is allowed; null while the class has not ended. */
  deadline: Date | null
}

export function editLockOf(session: AttendanceEditClass, hours: number, now: number): EditLock {
  return { recorded: isAttendanceRecorded(session, hours, now), deadline: attendanceEditDeadline(session, hours) }
}
