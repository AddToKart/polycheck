import { ConflictException } from '@nestjs/common'
import { normalizeCourse, parseTerm } from '@polycheck/shared'
import { ErrorCode } from '../common/constants/error-codes'
import type { Prisma } from '../prisma/client'

/**
 * Who may join a section. A student is added to a section three ways (their own
 * code, the professor, a roster import); every way asks these questions.
 *
 * - A section made for one course refuses students of another program. The
 *   professor may add such a student by hand, because irregular and
 *   cross-enrolled students are real.
 * - A subject can be taken once a term: another section of the same subject in
 *   the same term refuses the student for everyone.
 * - The same subject in an earlier term is allowed and shown as a retake. The
 *   system holds no grades, so it cannot tell a failed subject from a passed one.
 */

/** Whether two free-text semester names are the same school term. */
export function sameTerm(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = parseTerm(left)
  const b = parseTerm(right)
  if (a && b) return a.key === b.key
  const plain = (value: string | null | undefined) => (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  return plain(left) === plain(right)
}

export interface ProgramMismatch {
  /** The course the section is made for, as a catalog code when it matches one. */
  course: string
  /** The student's program, as a catalog code when it matches one. */
  program: string
}

/**
 * The mismatch between a student's program and a section's course, or null when
 * they agree or either is unknown (a legacy section or a student without a
 * program cannot be judged).
 */
export function programMismatch(
  program: string | null | undefined,
  course: string | null | undefined,
): ProgramMismatch | null {
  const sectionCourse = normalizeCourse(course)
  const studentProgram = normalizeCourse(program)
  if (!sectionCourse.raw || !studentProgram.raw) return null
  const sectionKey = (sectionCourse.code ?? sectionCourse.raw).toLowerCase()
  const studentKey = (studentProgram.code ?? studentProgram.raw).toLowerCase()
  // A program that is not a catalog course (a placeholder such as "Unspecified") says nothing.
  if (!studentProgram.matched) return null
  if (sectionKey === studentKey) return null
  return { course: sectionCourse.code ?? sectionCourse.raw, program: studentProgram.code ?? studentProgram.raw }
}

export interface EligibilitySection {
  id: string
  subjectId: string
  semester: string
  course: string | null
  section: string
}

type EligibilityDb = Pick<Prisma.TransactionClient, 'enrollment'>

/** Other sections of the same subject the student is already in. */
export async function otherSectionsOfSubject(db: EligibilityDb, studentId: string, section: EligibilitySection) {
  const rows = await db.enrollment.findMany({
    where: { studentId, sectionId: { not: section.id }, section: { subjectId: section.subjectId } },
    select: { section: { select: { section: true, semester: true } } },
  })
  return rows.map((row) => row.section)
}

export interface EnrollmentChecks {
  /** The professor chose to add a student of another program. */
  allowDifferentProgram?: boolean
  /** Who is asking, which only changes the wording. */
  audience: 'student' | 'teacher'
}

/** Throws when the student may not join the section. */
export async function assertEligibleForSection(
  db: EligibilityDb,
  student: { id: string; program: string | null },
  section: EligibilitySection,
  checks: EnrollmentChecks,
): Promise<void> {
  const mismatch = programMismatch(student.program, section.course)
  if (mismatch && !checks.allowDifferentProgram) {
    throw new ConflictException({
      message:
        checks.audience === 'teacher'
          ? `This student is in ${mismatch.program}, but this section is for ${mismatch.course} students.`
          : `This section is for ${mismatch.course} students, and your program is ${mismatch.program}. ` +
            'Ask your professor to add you if this is correct.',
      code: ErrorCode.STUDENT_PROGRAM_MISMATCH,
    })
  }

  const others = await otherSectionsOfSubject(db, student.id, section)
  const sameTermSection = others.find((other) => sameTerm(other.semester, section.semester))
  if (sameTermSection) {
    throw new ConflictException({
      message:
        checks.audience === 'teacher'
          ? `This student is already in Section ${sameTermSection.section} of this subject this term. A subject can only be taken once a term.`
          : `You are already in Section ${sameTermSection.section} of this subject this term. A subject can only be taken once a term.`,
      code: ErrorCode.STUDENT_ALREADY_IN_SUBJECT,
    })
  }
}

/** Students of a roster who took this subject in an earlier term. */
export async function retakeStudentIds(
  db: Pick<Prisma.TransactionClient, 'enrollment'>,
  studentIds: readonly string[],
  section: { id: string; subjectId: string; semester: string },
): Promise<Set<string>> {
  if (studentIds.length === 0) return new Set()
  const rows = await db.enrollment.findMany({
    where: {
      studentId: { in: [...studentIds] },
      sectionId: { not: section.id },
      section: { subjectId: section.subjectId },
    },
    select: { studentId: true, section: { select: { semester: true } } },
  })
  return new Set(rows.filter((row) => !sameTerm(row.section.semester, section.semester)).map((row) => row.studentId))
}
