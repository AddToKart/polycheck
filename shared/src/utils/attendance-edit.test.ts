import { describe, expect, it } from 'vitest'
import { attendanceClassEnd, attendanceEditDeadline, attendanceEditWindowHours, isAttendanceRecorded } from './attendance-edit'

describe('attendance edit window', () => {
  it('starts the window when attendance was ended, else at the scheduled end in campus time', () => {
    expect(attendanceClassEnd({ date: '2026-12-04', endTime: '10:30', endedAt: '2026-12-04T01:00:00.000Z' })?.toISOString()).toBe(
      '2026-12-04T01:00:00.000Z',
    )
    expect(attendanceClassEnd({ date: '2026-12-04', endTime: '10:30' })?.toISOString()).toBe('2026-12-04T02:30:00.000Z')
    expect(attendanceClassEnd({ date: '2026-12-04', endTime: '10:30', isActive: true })).toBeNull()
  })

  it('locks once the window has passed, and right at the end when it is 0', () => {
    const session = { date: '2026-12-04', endTime: '10:30', endedAt: '2026-12-04T02:30:00.000Z' }
    expect(attendanceEditDeadline(session, 2)?.toISOString()).toBe('2026-12-04T04:30:00.000Z')
    expect(isAttendanceRecorded(session, 2, new Date('2026-12-04T04:29:00Z'))).toBe(false)
    expect(isAttendanceRecorded(session, 2, new Date('2026-12-04T04:31:00Z'))).toBe(true)
    expect(isAttendanceRecorded(session, 0, new Date('2026-12-04T02:31:00Z'))).toBe(true)
    expect(isAttendanceRecorded({ ...session, endedAt: null, isActive: true }, 0, new Date('2027-01-01'))).toBe(false)
  })

  it('reads the setting safely', () => {
    expect(attendanceEditWindowHours('6')).toBe(6)
    expect(attendanceEditWindowHours('')).toBe(24)
    expect(attendanceEditWindowHours('900')).toBe(168)
    expect(attendanceEditWindowHours(-3)).toBe(0)
  })
})

describe('dispute and excuse window', () => {
  it('closes after the last day, inclusive, and 0 means no limit', async () => {
    const { isPastRequestWindow, requestDeadline } = await import('./attendance-edit')
    expect(requestDeadline('2026-12-01', 14)).toBe('2026-12-15')
    expect(isPastRequestWindow('2026-12-01', 14, '2026-12-15')).toBe(false)
    expect(isPastRequestWindow('2026-12-01', 14, '2026-12-16')).toBe(true)
    expect(isPastRequestWindow('2026-01-01', 0, '2026-12-16')).toBe(false)
  })
})
