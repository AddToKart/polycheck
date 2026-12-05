import { attendanceStandingFromRate, computeAttendanceRate, upcomingSessionWhere } from './attendance-rate'

const standing = (present: number, absent: number, threshold = 75, upcoming = 0) =>
  attendanceStandingFromRate(computeAttendanceRate({ present, late: 0, absent, incomplete: 0 }), threshold, upcoming)

describe('attendanceStandingFromRate', () => {
  it('never flags a student who attended every class held', () => {
    expect(standing(1, 0)).toEqual({ absencesBeforeBelowThreshold: null, status: 'on_track' })
    expect(standing(2, 0).status).toBe('on_track')
  })

  it('projects over the classes still to come in the term', () => {
    // 1 held and attended, 33 still to come: 34 classes, 25% may be missed = 8.
    expect(standing(1, 0, 75, 33)).toEqual({ absencesBeforeBelowThreshold: 8, status: 'on_track' })
    // 3 of 4 attended, 4 to come: 8 classes, 2 may be missed, 1 already was.
    expect(standing(3, 1, 75, 4)).toEqual({ absencesBeforeBelowThreshold: 1, status: 'on_track' })
    // 6 of 8 attended, 4 to come: 12 classes, 3 may be missed, 2 were.
    expect(standing(6, 2, 75, 4).absencesBeforeBelowThreshold).toBe(1)
    // 10 of 13 attended, 1 to come: 14 classes, 3 may be missed, 3 were.
    expect(standing(10, 3, 75, 1)).toEqual({ absencesBeforeBelowThreshold: 0, status: 'at_risk' })
  })

  it('keeps the old projection when no classes are left on the calendar', () => {
    expect(standing(3, 1)).toEqual({ absencesBeforeBelowThreshold: 0, status: 'at_risk' })
    expect(standing(1, 1).status).toBe('below_threshold')
    expect(standing(0, 0).status).toBe('insufficient_data')
  })
})

describe('upcomingSessionWhere', () => {
  it('uses the campus date', () => {
    expect(upcomingSessionWhere(new Date('2026-12-05T17:00:00Z'))).toEqual({
      endedAt: null,
      date: { gte: '2026-12-06' },
    })
  })
})
