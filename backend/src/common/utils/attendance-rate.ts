import type { AttendanceStandingStatus } from '@polycheck/shared'

/**
 * Single source of truth for attendance math (DD-B3).
 *
 * The at-risk list, `/me/standing`, the class-record grid and the CHED notice
 * must never disagree about a student. `pending`, `disputed` and `excused`
 * rows are excluded; a half-attended (`incomplete`, one checkpoint only)
 * session counts in the denominator but not the numerator, so it can never
 * inflate a rate while staying visible and excusable.
 */
export interface AttendanceRateCounts {
  present: number
  late: number
  absent: number
  incomplete: number
}

export interface AttendanceRate {
  countedSessions: number
  attendedSessions: number
  /** Percentage of counted sessions attended, rounded to one decimal; null with no data. */
  attendanceRate: number | null
}

export interface AttendanceStanding {
  absencesBeforeBelowThreshold: number | null
  status: AttendanceStandingStatus
}

export function computeAttendanceRate(counts: AttendanceRateCounts): AttendanceRate {
  const countedSessions = counts.present + counts.late + counts.absent + counts.incomplete
  const attendedSessions = counts.present + counts.late
  const attendanceRate = countedSessions === 0 ? null : Math.round((attendedSessions / countedSessions) * 1000) / 10
  return { countedSessions, attendedSessions, attendanceRate }
}

/**
 * How many more classes a student can miss, and whether that makes them at risk.
 *
 * With `upcomingSessions` (classes of the section still to come this term) the projection is the term's: the
 * student attends every other remaining class and still ends at or above the threshold. Without it, the old
 * projection is used (every further class missed). A student who has not missed a counted class is never at
 * risk: with one class held and attended, "one more absence drops you to 50%" said nothing useful, and the
 * list flagged 100% students as an impending drop.
 */
export function attendanceStandingFromRate(
  rate: Pick<AttendanceRate, 'countedSessions' | 'attendedSessions' | 'attendanceRate'>,
  thresholdPercent: number,
  upcomingSessions = 0,
): AttendanceStanding {
  const missed = rate.countedSessions - rate.attendedSessions
  const upcoming = Math.max(0, Math.floor(upcomingSessions))
  let absencesBeforeBelowThreshold: number | null
  if (rate.countedSessions === 0 || thresholdPercent <= 0) {
    absencesBeforeBelowThreshold = null
  } else if (upcoming > 0) {
    const termSessions = rate.countedSessions + upcoming
    absencesBeforeBelowThreshold = Math.max(
      0,
      Math.floor((100 * (rate.attendedSessions + upcoming) - thresholdPercent * termSessions) / 100 + 1e-9),
    )
  } else {
    const projected = Math.max(0, Math.floor((rate.attendedSessions * 100) / thresholdPercent) - rate.countedSessions)
    // No misses and no classes left on the calendar: there is nothing to project from.
    absencesBeforeBelowThreshold = missed === 0 && projected === 0 ? null : projected
  }
  const status: AttendanceStandingStatus =
    rate.countedSessions === 0
      ? 'insufficient_data'
      : rate.attendanceRate! < thresholdPercent
        ? 'below_threshold'
        : missed > 0 && absencesBeforeBelowThreshold === 0
          ? 'at_risk'
          : 'on_track'
  return { absencesBeforeBelowThreshold, status }
}

/** Classes of a section still to come: not ended, dated today or later (campus time, UTC+8). */
export function upcomingSessionWhere(now: Date = new Date()): { endedAt: null; date: { gte: string } } {
  const today = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
  return { endedAt: null, date: { gte: today } }
}
