import { describe, expect, it } from 'vitest'
import type { FakeGpsAttempt } from '@polycheck/shared'
import { filterFakeGps, groupFakeGpsByStudent } from './fake-gps'

const row = (overrides: Partial<FakeGpsAttempt>): FakeGpsAttempt => ({
  id: 'a',
  sessionId: 's1',
  sectionId: 'sec-1',
  studentId: 'stu-1',
  studentName: 'Ana Reyes',
  studentNumber: '2023-0001',
  subjectName: 'Networks',
  sectionLabel: 'Section BSIT 3-1',
  classDate: '2026-12-01',
  startTime: '08:00',
  timestamp: '2026-12-01T00:10:00.000Z',
  offline: false,
  ...overrides,
})

describe('groupFakeGpsByStudent', () => {
  it('puts repeat students first and counts distinct classes', () => {
    const groups = groupFakeGpsByStudent([
      row({ id: '1', studentId: 'stu-2', studentName: 'Ben Cruz', timestamp: '2026-12-04T00:00:00.000Z' }),
      row({ id: '2', sessionId: 's1' }),
      row({ id: '3', sessionId: 's2', timestamp: '2026-12-03T00:00:00.000Z' }),
      row({ id: '4', sessionId: 's2', timestamp: '2026-12-03T00:01:00.000Z' }),
    ])
    expect(groups.map((group) => group.studentName)).toEqual(['Ana Reyes', 'Ben Cruz'])
    expect(groups[0].attempts).toHaveLength(3)
    expect(groups[0].classCount).toBe(2)
    expect(groups[0].attempts[0].id).toBe('4')
    expect(groups[0].lastAt).toBe('2026-12-03T00:01:00.000Z')
  })
})

describe('filterFakeGps', () => {
  it('matches name, number, subject or section, ignoring case', () => {
    const rows = [row({ id: '1' }), row({ id: '2', studentName: 'Ben Cruz', studentNumber: '2023-0002', subjectName: 'Ethics' })]
    expect(filterFakeGps(rows, 'ben').map((r) => r.id)).toEqual(['2'])
    expect(filterFakeGps(rows, '0001').map((r) => r.id)).toEqual(['1'])
    expect(filterFakeGps(rows, 'ethics').map((r) => r.id)).toEqual(['2'])
    expect(filterFakeGps(rows, '  ')).toHaveLength(2)
  })
})
