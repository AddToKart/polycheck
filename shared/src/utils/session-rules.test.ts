import { describe, expect, it } from 'vitest'
import { sessionTimeIssue, weeklyScheduleIssue } from './session-rules'

describe('sessionTimeIssue', () => {
  it('accepts an ordinary class, including the shortest and longest allowed', () => {
    expect(sessionTimeIssue('09:00', '10:30')).toBeNull()
    expect(sessionTimeIssue('09:00', '09:15')).toBeNull()
    expect(sessionTimeIssue('07:00', '19:00')).toBeNull()
  })

  it.each([
    ['9:00', '10:00', /HH:mm/],
    ['09:00', '25:00', /HH:mm/],
    ['', '10:00', /HH:mm/],
    ['10:00', '10:00', /after start/],
    ['10:00', '09:00', /after start/],
    ['09:00', '09:14', /at least 15 minutes/],
    ['06:00', '18:01', /at most 12 hours/],
  ])('explains why %s to %s is refused', (start, end, message) => {
    expect(sessionTimeIssue(start, end)).toMatch(message)
  })
})

describe('weeklyScheduleIssue', () => {
  const mon = (startTime: string, endTime: string) => ({ day: 'Mon', startTime, endTime })

  it('accepts one meeting, back-to-back meetings and the same time on another day', () => {
    expect(weeklyScheduleIssue([mon('09:00', '10:30')])).toBeNull()
    expect(weeklyScheduleIssue([mon('09:00', '10:30'), mon('10:30', '12:00')])).toBeNull()
    expect(weeklyScheduleIssue([mon('09:00', '10:30'), { day: 'Tue', startTime: '09:00', endTime: '10:30' }])).toBeNull()
  })

  it('names a meeting that is not a real class time', () => {
    expect(weeklyScheduleIssue([mon('10:00', '09:00')])).toBe('Mon meeting: End time must be after start time.')
    expect(weeklyScheduleIssue([mon('09:00', '09:05')])).toContain('at least')
  })

  it('refuses overlapping meetings, and one listed twice', () => {
    expect(weeklyScheduleIssue([mon('09:00', '10:30'), mon('10:00', '11:30')])).toContain('overlap')
    expect(weeklyScheduleIssue([mon('09:00', '10:30'), mon('09:00', '10:30')])).toContain('overlap')
  })
})
