import { describe, expect, it } from 'vitest'
import type { CalendarEvent, ScheduledClass } from '@polycheck/shared'
import { findClashes, layoutDay, meetingsOn, monthRange, monthWeeks, shiftMonth, weeklyHours } from './schedule-calendar'

const scheduled = (sectionId: string, meetings: Array<[ScheduledClass['meetings'][number]['day'], string, string]>) =>
  ({
    sectionId,
    subjectId: 'subj-1',
    subjectCode: 'CS 101',
    subjectName: 'Computing',
    course: 'BSIT',
    section: sectionId,
    semester: '1st Semester 2026-2027',
    meetings: meetings.map(([day, startTime, endTime]) => ({ day, startTime, endTime, room: 'ITL207' })),
    studentCount: 30,
    hasHistory: false,
  }) as ScheduledClass

const event = (over: Partial<CalendarEvent>): CalendarEvent => ({
  id: 'ses-1',
  title: 'Computing',
  date: '2026-11-02',
  startTime: '09:00',
  endTime: '10:30',
  sectionId: 'A',
  subjectName: 'Computing',
  sectionName: 'A',
  type: 'session',
  status: 'completed',
  ...over,
})

describe('schedule calendar', () => {
  it('lays a month out in whole weeks from Monday', () => {
    const weeks = monthWeeks('2026-12')
    expect(weeks[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(weeks.flat().filter(Boolean)).toHaveLength(31)
    expect(weeks.every((week) => week.length === 7)).toBe(true)
    expect(monthRange('2027-02')).toEqual({ startDate: '2027-02-01', endDate: '2027-02-28' })
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  })

  const classes = [scheduled('A', [['Mon', '09:00', '10:30']])]

  it('shows what really happened on a date, and what was only planned', () => {
    expect(meetingsOn('2026-11-02', classes, [event({})], '2026-11-10')[0]).toMatchObject({ state: 'held', sessionId: 'ses-1' })
    expect(meetingsOn('2026-11-09', classes, [], '2026-11-10')[0].state).toBe('not_recorded')
    expect(meetingsOn('2026-11-16', classes, [], '2026-11-10')[0].state).toBe('planned')
  })

  it('marks a moved class on its old date and shows the new meeting as extra', () => {
    const moved = event({ id: 'ses-2', date: '2026-11-11', status: 'inactive', rescheduledFromDate: '2026-11-09' })
    expect(meetingsOn('2026-11-09', classes, [moved], '2026-11-10')[0].state).toBe('moved')
    expect(meetingsOn('2026-11-11', classes, [moved], '2026-11-10')[0]).toMatchObject({ extra: true, state: 'not_started' })
  })

  it('leaves out meetings of classes that are filtered away', () => {
    expect(meetingsOn('2026-11-03', classes, [event({ date: '2026-11-03', sectionId: 'Z' })], '2026-11-10')).toEqual([])
  })

  it('finds classes of one professor that overlap, but not ones that only touch', () => {
    const clashes = findClashes([
      scheduled('A', [['Mon', '09:00', '10:30']]),
      scheduled('B', [['Mon', '09:00', '12:00']]),
      scheduled('C', [['Mon', '12:00', '13:00']]),
      scheduled('D', [['Tue', '09:00', '10:30']]),
    ])
    expect(clashes.map((clash) => [clash.day, clash.first.sectionId, clash.second.sectionId])).toEqual([['Mon', 'A', 'B']])
  })

  it('puts overlapping blocks side by side and gives the others the full width', () => {
    const placed = layoutDay([
      { startTime: '09:00', endTime: '10:30' },
      { startTime: '09:00', endTime: '12:00' },
      { startTime: '10:30', endTime: '11:30' },
      { startTime: '13:00', endTime: '14:00' },
    ])
    expect(placed.map((entry) => [entry.lane, entry.lanes])).toEqual([
      [0, 2],
      [1, 2],
      [0, 2],
      [0, 1],
    ])
  })

  it('adds up the hours taught in a week', () => {
    expect(weeklyHours([scheduled('A', [['Mon', '09:00', '10:30'], ['Wed', '13:00', '14:00']])])).toBe(2.5)
  })
})
