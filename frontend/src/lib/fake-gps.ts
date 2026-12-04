import type { FakeGpsAttempt } from '@polycheck/shared'

/** One student on the Fake GPS page, with every refused attempt, newest first. */
export interface FakeGpsStudent {
  studentId: string
  studentName: string
  studentNumber: string | null
  attempts: FakeGpsAttempt[]
  /** Distinct classes they tried it in. */
  classCount: number
  lastAt: string
}

/** Narrows the list by a student's name or number, or the subject or section. */
export function filterFakeGps(rows: FakeGpsAttempt[], query: string): FakeGpsAttempt[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return rows
  return rows.filter((row) =>
    [row.studentName, row.studentNumber ?? '', row.subjectName, row.sectionLabel].some((text) =>
      text.toLowerCase().includes(needle),
    ),
  )
}

/** Groups attempts by student: most attempts first, then the most recent. */
export function groupFakeGpsByStudent(rows: FakeGpsAttempt[]): FakeGpsStudent[] {
  const byStudent = new Map<string, FakeGpsAttempt[]>()
  for (const row of rows) {
    const list = byStudent.get(row.studentId) ?? []
    list.push(row)
    byStudent.set(row.studentId, list)
  }
  return [...byStudent.entries()]
    .map(([studentId, attempts]) => {
      const sorted = [...attempts].sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      return {
        studentId,
        studentName: sorted[0].studentName,
        studentNumber: sorted[0].studentNumber ?? null,
        attempts: sorted,
        classCount: new Set(sorted.map((attempt) => attempt.sessionId)).size,
        lastAt: sorted[0].timestamp,
      }
    })
    .sort((a, b) => b.attempts.length - a.attempts.length || b.lastAt.localeCompare(a.lastAt))
}
