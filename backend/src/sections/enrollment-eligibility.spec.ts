import { ConflictException } from '@nestjs/common'
import { SectionsService } from './sections.service'
import { assertEligibleForSection, programMismatch, retakeStudentIds, sameTerm } from './enrollment-eligibility'

const THIS_TERM = '1st Semester AY 2026-2027'

const target = { id: 'section-1', subjectId: 'subject-1', semester: THIS_TERM, course: 'BSIT', section: 'A' }

function dbWith(others: Array<{ section: string; semester: string }>) {
  return {
    enrollment: { findMany: jest.fn().mockResolvedValue(others.map((section) => ({ section }))) },
  } as never
}

describe('who may join a section', () => {
  describe('program and course', () => {
    it('agrees when the program is the section course, however it is written', () => {
      expect(programMismatch('BSIT', 'BSIT')).toBeNull()
      expect(programMismatch('bsit', ' BSIT ')).toBeNull()
      expect(programMismatch('BS Information Technology', 'BSIT')).toBeNull()
    })

    it('names both when they differ', () => {
      expect(programMismatch('BSED-EN', 'BSIT')).toEqual({ course: 'BSIT', program: 'BSEDEN' })
    })

    it('cannot judge a student or a section with nothing recorded', () => {
      expect(programMismatch(null, 'BSIT')).toBeNull()
      expect(programMismatch('BSIT', null)).toBeNull()
      expect(programMismatch('Unspecified', 'BSIT')).toBeNull()
    })
  })

  describe('terms', () => {
    it('reads different spellings of one term as the same', () => {
      expect(sameTerm('1st Semester AY 2026-2027', 'First Semester, AY 2026-2027')).toBe(true)
      expect(sameTerm('1st Semester AY 2026-2027', '2nd Semester AY 2026-2027')).toBe(false)
      expect(sameTerm('1st Semester AY 2025-2026', THIS_TERM)).toBe(false)
    })

    it('compares plain text when a name says no term', () => {
      expect(sameTerm('Block 1', ' block  1 ')).toBe(true)
      expect(sameTerm('Block 1', 'Block 2')).toBe(false)
    })
  })

  describe('assertEligibleForSection', () => {
    it('refuses another program, in words for the student', async () => {
      const call = assertEligibleForSection(dbWith([]), { id: 'student-1', program: 'BSED-EN' }, target, {
        audience: 'student',
      })

      await expect(call).rejects.toBeInstanceOf(ConflictException)
      await expect(call).rejects.toMatchObject({
        response: {
          code: 'student_program_mismatch',
          message: expect.stringContaining('Ask your professor to add you'),
        },
      })
    })

    it('lets the professor add another program once they confirm it', async () => {
      await expect(
        assertEligibleForSection(dbWith([]), { id: 'student-1', program: 'BSED-EN' }, target, {
          audience: 'teacher',
          allowDifferentProgram: true,
        }),
      ).resolves.toBeUndefined()
    })

    it('still asks the professor first', async () => {
      await expect(
        assertEligibleForSection(dbWith([]), { id: 'student-1', program: 'BSED-EN' }, target, { audience: 'teacher' }),
      ).rejects.toMatchObject({
        response: { code: 'student_program_mismatch', message: expect.stringContaining('This student is in') },
      })
    })

    it('refuses a second section of the subject in the same term, even for the professor', async () => {
      const call = assertEligibleForSection(
        dbWith([{ section: 'B', semester: 'First Semester, AY 2026-2027' }]),
        { id: 'student-1', program: 'BSIT' },
        target,
        { audience: 'teacher', allowDifferentProgram: true },
      )

      await expect(call).rejects.toMatchObject({
        response: {
          code: 'student_already_in_subject',
          message: expect.stringContaining('Section B of this subject this term'),
        },
      })
    })

    it('lets a student retake a subject from an earlier term', async () => {
      await expect(
        assertEligibleForSection(
          dbWith([{ section: 'B', semester: '1st Semester AY 2025-2026' }]),
          { id: 'student-1', program: 'BSIT' },
          target,
          { audience: 'student' },
        ),
      ).resolves.toBeUndefined()
    })
  })

  describe('retakes on a roster', () => {
    it('marks only students who took the subject in an earlier term', async () => {
      const db = {
        enrollment: {
          findMany: jest.fn().mockResolvedValue([
            { studentId: 'old', section: { semester: '1st Semester AY 2025-2026' } },
            { studentId: 'twice-this-term', section: { semester: 'First Semester, AY 2026-2027' } },
          ]),
        },
      } as never

      const retakes = await retakeStudentIds(db, ['old', 'twice-this-term', 'new'], target)

      expect([...retakes]).toEqual(['old'])
    })

    it('asks nothing of an empty roster', async () => {
      const db = { enrollment: { findMany: jest.fn() } }
      expect((await retakeStudentIds(db as never, [], target)).size).toBe(0)
      expect(db.enrollment.findMany).not.toHaveBeenCalled()
    })
  })
})

describe('joining through each door', () => {
  const settings = { getInteger: jest.fn().mockResolvedValue(14) }
  const rooms = { resolve: jest.fn().mockResolvedValue(null) }
  const sectionRow = {
    ...target,
    teacherId: 'teacher-1',
    enrollmentCode: 'ABC123',
    enrollmentCodeExpiry: null,
    subject: { archivedAt: null },
  }

  function service(options: { program: string; others?: Array<{ section: string; semester: string }> }) {
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      enrollment: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue((options.others ?? []).map((section) => ({ section }))),
        create: jest.fn().mockResolvedValue({ id: 'enrollment-new' }),
      },
      enrollmentTombstone: { findFirst: jest.fn().mockResolvedValue(null), deleteMany: jest.fn() },
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'student-1', program: options.program }) },
      section: { findUnique: jest.fn().mockResolvedValue(sectionRow), update: jest.fn().mockResolvedValue({}) },
    }
    const prisma = {
      section: { findUnique: jest.fn().mockResolvedValue(sectionRow) },
      enrollment: { findUnique: jest.fn().mockResolvedValue(null) },
      enrollmentTombstone: { findFirst: jest.fn().mockResolvedValue(null) },
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'student-1', role: 'student' }) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    }
    return { service: new SectionsService(prisma as never, settings as never, rooms as never), tx }
  }

  it('a student from another program cannot join with the code, and nothing is written', async () => {
    const { service: sections, tx } = service({ program: 'BSED-EN' })

    await expect(sections.enrollByCode('student-1', 'ABC123')).rejects.toMatchObject({
      response: { code: 'student_program_mismatch' },
    })
    expect(tx.enrollment.create).not.toHaveBeenCalled()
    expect(tx.section.update).not.toHaveBeenCalled()
  })

  it('the same holds when the student opens the section first', async () => {
    const { service: sections } = service({ program: 'BSED-EN' })

    await expect(sections.enrollViaCode('section-1', 'student-1', 'ABC123')).rejects.toMatchObject({
      response: { code: 'student_program_mismatch' },
    })
  })

  it('a student already in the subject this term cannot join a second section', async () => {
    const { service: sections, tx } = service({
      program: 'BSIT',
      others: [{ section: 'B', semester: '1st Semester AY 2026-2027' }],
    })

    await expect(sections.enrollByCode('student-1', 'ABC123')).rejects.toMatchObject({
      response: { code: 'student_already_in_subject' },
    })
    expect(tx.enrollment.create).not.toHaveBeenCalled()
  })

  it('a student retaking the subject from an earlier term joins', async () => {
    const { service: sections, tx } = service({
      program: 'BSIT',
      others: [{ section: 'B', semester: '1st Semester AY 2025-2026' }],
    })

    await expect(sections.enrollByCode('student-1', 'ABC123')).resolves.toMatchObject({ id: 'enrollment-new' })
    expect(tx.enrollment.create).toHaveBeenCalledTimes(1)
  })

  it('the professor is asked before adding another program, then can', async () => {
    const { service: sections, tx } = service({ program: 'BSED-EN' })

    await expect(sections.enrollStudent('section-1', 'teacher-1', 'student-1')).rejects.toMatchObject({
      response: { code: 'student_program_mismatch' },
    })
    expect(tx.enrollment.create).not.toHaveBeenCalled()

    await expect(sections.enrollStudent('section-1', 'teacher-1', 'student-1', undefined, true)).resolves.toMatchObject(
      { id: 'enrollment-new' },
    )
  })

  it('the professor cannot add a student to a second section of the subject this term', async () => {
    const { service: sections } = service({
      program: 'BSIT',
      others: [{ section: 'B', semester: THIS_TERM }],
    })

    await expect(sections.enrollStudent('section-1', 'teacher-1', 'student-1', undefined, true)).rejects.toMatchObject({
      response: { code: 'student_already_in_subject' },
    })
  })
})
