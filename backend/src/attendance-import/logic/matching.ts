import { normalizeEmail, type AttendanceImportStudentRef } from '@polycheck/shared'

/** Matching a row of a teacher's sheet to an enrolled student. Pure. */

export interface RosterEntry extends AttendanceImportStudentRef {
  email: string | null
}

export interface RowIdentity {
  studentNumber: string
  name: string
  email: string
}

export interface RowMatch {
  status: 'matched' | 'confirm' | 'ambiguous' | 'not_found'
  matchedBy?: 'student_number' | 'email' | 'name'
  student?: RosterEntry
  candidates: RosterEntry[]
  /** Why a confirmation is asked for. */
  note?: string
}

const STUDENT_NUMBER = /\b\d{4}-\d{5}-[A-Za-z]{2}-\d\b/

export function extractStudentNumber(value: string): string {
  return value.replace(/\s+/g, ' ').match(STUDENT_NUMBER)?.[0].toUpperCase() ?? ''
}

export const withoutStudentNumber = (value: string) => value.replace(STUDENT_NUMBER, ' ').replace(/\s+/g, ' ').trim()

const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v'])

/** Name words without order, accents, punctuation, initials or suffixes, so "Dela Cruz, Juan A." equals "Juan Dela Cruz". */
export function nameTokens(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !SUFFIXES.has(token))
}

/** The share of the shorter name's words found in the other one. */
export function nameSimilarity(left: string, right: string): number {
  const a = new Set(nameTokens(left))
  const b = new Set(nameTokens(right))
  if (a.size === 0 || b.size === 0) return 0
  let shared = 0
  for (const token of a) if (b.has(token)) shared += 1
  return shared / Math.min(a.size, b.size)
}

const sameName = (left: string, right: string) => {
  const a = nameTokens(left).sort().join(' ')
  return a !== '' && a === nameTokens(right).sort().join(' ')
}

function suggestions(name: string, roster: RosterEntry[]): RosterEntry[] {
  return roster
    .map((student) => ({ student, score: nameSimilarity(name, student.fullName) }))
    .filter((entry) => entry.score >= 0.5)
    .sort((a, b) => b.score - a.score || a.student.fullName.localeCompare(b.student.fullName))
    .slice(0, 5)
    .map((entry) => entry.student)
}

export function matchRow(identity: RowIdentity, roster: RosterEntry[]): RowMatch {
  const number = identity.studentNumber.replace(/\s+/g, '').toUpperCase()
  if (number) {
    const student = roster.find((entry) => entry.studentNumber?.toUpperCase() === number)
    if (student) {
      // A shifted row (easy to do when reading a scan) gives one student's number beside another's name.
      if (nameTokens(identity.name).length >= 2 && nameSimilarity(identity.name, student.fullName) < 0.5) {
        return {
          status: 'confirm',
          matchedBy: 'student_number',
          student,
          candidates: [student, ...suggestions(identity.name, roster).filter((s) => s.studentId !== student.studentId)],
          note: `The number belongs to ${student.fullName}, but the sheet shows the name ${identity.name}.`,
        }
      }
      return { status: 'matched', matchedBy: 'student_number', student, candidates: [] }
    }
    // A number that matches nobody is not overruled by a name: it may be a classmate who is not enrolled.
    return { status: 'not_found', candidates: suggestions(identity.name, roster) }
  }

  const email = normalizeEmail(identity.email).value
  if (email) {
    const student = roster.find((entry) => entry.email?.toLowerCase() === email)
    if (student) return { status: 'matched', matchedBy: 'email', student, candidates: [] }
  }

  const exact = roster.filter((entry) => sameName(identity.name, entry.fullName))
  if (exact.length === 1) {
    return { status: 'confirm', matchedBy: 'name', student: exact[0], candidates: exact }
  }
  if (exact.length > 1) return { status: 'ambiguous', candidates: exact }
  return { status: 'not_found', candidates: suggestions(identity.name, roster) }
}
