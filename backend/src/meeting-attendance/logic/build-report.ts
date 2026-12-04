import type { MeetingParticipant } from '@polycheck/shared'
import {
  extractStudentNumber,
  matchRow,
  withoutStudentNumber,
  type RosterEntry,
} from '../../attendance-import/logic/matching'
import type { RawPerson } from './parse-file'

export interface BuiltReport {
  participants: MeetingParticipant[]
  notInMeeting: Array<{ studentId: string; fullName: string; studentNumber: string | null }>
}

const nameKey = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** One entry per person: the same email (or, without one, the same name) is one person who rejoined. */
export function mergePeople(people: RawPerson[]): RawPerson[] {
  const merged = new Map<string, RawPerson>()
  for (const person of people) {
    const id = person.email ? `e:${person.email}` : `n:${nameKey(person.displayName)}`
    const known = merged.get(id)
    if (!known) {
      merged.set(id, { ...person, intervals: [...person.intervals] })
      continue
    }
    known.intervals.push(...person.intervals)
    known.durationSeconds =
      known.durationSeconds === null && person.durationSeconds === null
        ? null
        : (known.durationSeconds ?? 0) + (person.durationSeconds ?? 0)
    known.role = known.role ?? person.role
  }
  return [...merged.values()]
}

function secondsIn(person: RawPerson): number {
  const closed = person.intervals.filter((interval) => interval.leftAt)
  if (closed.length > 0) {
    // Overlapping stretches (two devices at once) count once.
    const sorted = [...closed].sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime())
    let total = 0
    let end = 0
    for (const interval of sorted) {
      const from = Math.max(interval.joinedAt.getTime(), end)
      const to = interval.leftAt!.getTime()
      if (to > from) total += to - from
      end = Math.max(end, to)
    }
    return Math.round(total / 1000)
  }
  return person.durationSeconds ?? 0
}

/**
 * Turns what the platform said into the report: merged people, matched to the class list by email first, then by
 * an unambiguous full name. Nobody is guessed from a partial name; they stay unmatched for the professor to read.
 */
export function buildReport(people: RawPerson[], roster: RosterEntry[]): BuiltReport {
  const matchedIds = new Set<string>()
  const participants = mergePeople(people).map((person): MeetingParticipant => {
    const match = matchRow(
      {
        studentNumber: extractStudentNumber(person.displayName),
        name: withoutStudentNumber(person.displayName),
        email: person.email ?? '',
      },
      roster,
    )
    const accepted =
      match.student && (match.status === 'matched' || (match.status === 'confirm' && match.matchedBy === 'name'))
        ? match.student
        : null
    if (accepted) matchedIds.add(accepted.studentId)
    const intervals = [...person.intervals].sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime())
    const leaves = intervals.map((interval) => interval.leftAt?.getTime() ?? 0).filter((time) => time > 0)
    return {
      displayName: person.displayName,
      email: person.email,
      studentId: accepted?.studentId ?? null,
      studentName: accepted?.fullName ?? null,
      studentNumber: accepted?.studentNumber ?? null,
      matchedBy: accepted ? (match.matchedBy === 'email' ? 'email' : 'name') : 'none',
      firstJoin: intervals[0]?.joinedAt.toISOString() ?? null,
      lastLeave: leaves.length > 0 ? new Date(Math.max(...leaves)).toISOString() : null,
      minutes: Math.round(secondsIn(person) / 60),
      joins: Math.max(1, intervals.length),
      intervals: intervals.map((interval) => ({
        joinedAt: interval.joinedAt.toISOString(),
        leftAt: interval.leftAt?.toISOString() ?? null,
      })),
      role: person.role,
    }
  })
  participants.sort(
    (a, b) =>
      Number(b.studentId !== null) - Number(a.studentId !== null) ||
      (a.studentName ?? a.displayName).localeCompare(b.studentName ?? b.displayName),
  )
  const notInMeeting = roster
    .filter((student) => !matchedIds.has(student.studentId))
    .map((student) => ({
      studentId: student.studentId,
      fullName: student.fullName,
      studentNumber: student.studentNumber,
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName))
  return { participants, notInMeeting }
}
