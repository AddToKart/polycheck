import { describe, expect, it } from 'vitest'
import { formatClockTime, formatDateTime, formatDisplayDate, formatTimeOfDay, formatTimeRange } from './display-format'

describe('display formats', () => {
  it('shows a calendar date as written, whatever the device time zone is', () => {
    expect(formatDisplayDate('2026-11-30')).toBe('Mon, Nov 30, 2026')
    expect(formatDisplayDate('2026-11-30', { year: false })).toBe('Mon, Nov 30')
    expect(formatDisplayDate('2026-11-30', { weekday: false })).toBe('Nov 30, 2026')
    expect(formatDisplayDate('2027-01-01')).toBe('Fri, Jan 1, 2027')
  })

  it('shows a moment in campus time, 8 hours ahead of UTC', () => {
    expect(formatTimeOfDay('2026-11-23T01:17:05.000Z')).toBe('9:17 AM')
    expect(formatTimeOfDay('2026-11-23T01:17:05.000Z', { seconds: true })).toBe('9:17:05 AM')
    expect(formatTimeOfDay('2026-11-23T09:17:00+08:00')).toBe('9:17 AM')
    // Late evening UTC is already the next day on campus.
    expect(formatDateTime('2026-11-30T16:05:00.000Z')).toBe('Tue, Dec 1, 2026 · 12:05 AM')
  })

  it('shows stored class times on a 12-hour clock', () => {
    expect(formatClockTime('00:00')).toBe('12:00 AM')
    expect(formatClockTime('12:30')).toBe('12:30 PM')
    expect(formatClockTime('21:34')).toBe('9:34 PM')
    expect(formatClockTime('9:05')).toBe('9:05 AM')
    expect(formatTimeRange('13:00', '14:30')).toBe('1:00 PM – 2:30 PM')
  })

  it('returns what it was given when it is not a date or time', () => {
    expect(formatDisplayDate('')).toBe('')
    expect(formatDisplayDate('soon')).toBe('soon')
    expect(formatClockTime('TBA')).toBe('TBA')
    expect(formatClockTime(undefined)).toBe('')
    expect(formatDateTime('never')).toBe('never')
  })
})
