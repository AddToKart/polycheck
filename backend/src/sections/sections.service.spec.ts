import { BadRequestException, ForbiddenException } from '@nestjs/common'
import { SectionsService } from './sections.service'

const settings = { getInteger: jest.fn().mockResolvedValue(14) }

// Room-catalog collaborator: create/update resolve room links through it;
// tests that never touch rooms pass this inert stub.
const roomsService = {
  resolve: jest.fn().mockResolvedValue(null),
}

const section = {
  id: 'section-1',
  subjectId: 'subject-1',
  section: 'A',
  course: 'BSIT',
  room: 'R1',
  semester: '2026',
  teacherId: 'teacher-1',
  enrollmentCode: 'CODE123',
  enrollmentCodeExpiry: new Date(),
  studentCount: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
  subject: { id: 'subject-1', name: 'Subject', code: 'SUBJ' },
  teacher: { id: 'teacher-1', fullName: 'Teacher', department: 'CCIS' },
  schedule: [],
}

/** What a transaction needs to judge who may join: the student, the section, and the subject's other sections. */
function withEligibility<T extends Record<string, any>>(tx: T): T {
  Object.assign(tx, {
    user: { findUnique: jest.fn().mockResolvedValue({ id: 'student', program: 'BSIT' }) },
    section: { ...tx.section, findUnique: jest.fn().mockResolvedValue(section) },
    enrollment: { ...tx.enrollment, findMany: jest.fn().mockResolvedValue([]) },
  })
  return tx
}

describe('SectionsService', () => {
  it('prevents teachers from opening another teacher section', async () => {
    const prisma = { section: { findUnique: jest.fn().mockResolvedValue(section) } }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)

    await expect(service.findOne('section-1', { id: 'teacher-2', role: 'teacher' })).rejects.toThrow(ForbiddenException)
  })

  it('returns roster rows with the student role the shared contract expects', async () => {
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      section: { findUnique: jest.fn().mockResolvedValue(section) },
      enrollment: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            {
              studentId: 'student-1',
              student: {
                id: 'student-1',
                studentId: 'S-1',
                fullName: 'Student One',
                email: 's1@example.test',
                program: 'BSIT',
                yearLevel: 2,
                photoUrl: null,
              },
            },
          ])
          .mockResolvedValue([]),
      },
      attendanceRecord: { groupBy: jest.fn().mockResolvedValue([]) },
    }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)

    const [row] = await service.getStudents('section-1', { id: 'teacher-1', role: 'teacher' })

    expect(row).toMatchObject({
      id: 'student-1',
      role: 'student',
      attendance: { present: 0, late: 0, absent: 0, disputed: 0 },
    })
  })

  it('does not disclose enrollment codes to students', async () => {
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      section: { findUnique: jest.fn().mockResolvedValue(section) },
      enrollment: { findUnique: jest.fn().mockResolvedValue({ id: 'enrollment-1' }) },
    }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)

    const result = await service.findOne('section-1', { id: 'student-1', role: 'student' })

    expect(result).not.toHaveProperty('enrollmentCode')
  })

  it('gives administrators the teacher contact details for the inspector', async () => {
    const teacher = { ...section, teacher: { ...section.teacher, email: 't1@example.edu.ph' } }
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      section: {
        findUnique: jest.fn().mockResolvedValue(teacher),
        findMany: jest.fn().mockResolvedValue([teacher]),
      },
      enrollment: { findUnique: jest.fn().mockResolvedValue({ id: 'enrollment-1' }) },
    }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)
    const admin = { id: 'admin-1', role: 'super_admin', scope: 'institution' } as const

    const detail = await service.findOne('section-1', admin)
    const [listed] = await service.findAll(admin)

    expect(detail).toMatchObject({ teacherEmail: 't1@example.edu.ph', teacherDepartment: 'CCIS' })
    expect(listed).toMatchObject({ teacherEmail: 't1@example.edu.ph' })
  })

  it('never sends another account email to teachers or students', async () => {
    const teacher = { ...section, teacher: { ...section.teacher, email: 't1@example.edu.ph' } }
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      section: { findUnique: jest.fn().mockResolvedValue(teacher) },
      enrollment: { findUnique: jest.fn().mockResolvedValue({ id: 'enrollment-1' }) },
    }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)

    const owner = await service.findOne('section-1', { id: 'teacher-1', role: 'teacher' })
    const student = await service.findOne('section-1', { id: 'student-1', role: 'student' })

    expect(owner).not.toHaveProperty('teacherEmail')
    expect(student).not.toHaveProperty('teacherEmail')
  })

  describe('course persistence (CS2)', () => {
    const createDto = {
      subjectId: 'subject-1',
      section: 'A',
      course: ' BSIT ',
      room: 'R1',
      schedule: [{ day: 'Mon', startTime: '09:00', endTime: '10:00' }],
      semester: '2026',
    }

    function prismaForCreate(created: unknown) {
      return {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        subject: {
          findUnique: jest.fn().mockResolvedValue({ approvedAt: new Date(), createdById: null, sections: [] }),
        },
        section: { create: jest.fn().mockResolvedValue(created) },
      }
    }

    it('persists a trimmed course code on create and returns it', async () => {
      const prisma = prismaForCreate({ ...section, course: 'BSIT' })
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      const result = await service.create(createDto, { id: 'teacher-1', role: 'teacher' })

      const data = prisma.section.create.mock.calls[0][0].data as Record<string, unknown>
      expect(data.course).toBe('BSIT')
      expect(result.course).toBe('BSIT')
    })

    it('still creates legacy sections without a course', async () => {
      const prisma = prismaForCreate({ ...section, course: null })
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      const legacyDto = {
        subjectId: createDto.subjectId,
        section: createDto.section,
        room: createDto.room,
        schedule: createDto.schedule,
        semester: createDto.semester,
      }
      const result = await service.create(legacyDto, { id: 'teacher-1', role: 'teacher' })

      const data = prisma.section.create.mock.calls[0][0].data as Record<string, unknown>
      expect(data.course).toBeNull()
      expect(result.course).toBeUndefined()
    })

    it.each([
      ['another professor’s waiting subject', { approvedAt: null, createdById: 'teacher-2', sections: [] }, false],
      ['their own waiting subject', { approvedAt: null, createdById: 'teacher-1', sections: [] }, true],
      ['a waiting subject they already teach', { approvedAt: null, createdById: null, sections: [{ id: 's' }] }, true],
    ])('a professor and %s', async (_label, subject, allowed) => {
      const prisma = prismaForCreate({ ...section, course: 'BSIT' })
      prisma.subject.findUnique.mockResolvedValue(subject)
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)
      const attempt = service.create(createDto, { id: 'teacher-1', role: 'teacher' })
      if (allowed) await expect(attempt).resolves.toBeDefined()
      else await expect(attempt).rejects.toThrow(/waiting for the administrator/)
      expect(prisma.section.create).toHaveBeenCalledTimes(allowed ? 1 : 0)
    })

    it('updates and returns the trimmed course code', async () => {
      const tx = {
        scheduleDay: { deleteMany: jest.fn(), createMany: jest.fn() },
        section: { update: jest.fn().mockResolvedValue({ ...section, course: 'BSCS' }) },
      }
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: { findUnique: jest.fn().mockResolvedValue(section) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      const result = await service.update(
        'section-1',
        { course: ' BSCS ' },
        {
          id: 'teacher-1',
          role: 'teacher',
        },
      )

      expect(tx.section.update).toHaveBeenCalledWith({
        where: { id: 'section-1' },
        data: { course: 'BSCS' },
        include: expect.anything(),
      })
      expect(result.course).toBe('BSCS')
    })

    it('leaves the stored course untouched when update omits it', async () => {
      const tx = {
        scheduleDay: { deleteMany: jest.fn(), createMany: jest.fn() },
        section: { update: jest.fn().mockResolvedValue(section) },
      }
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: { findUnique: jest.fn().mockResolvedValue(section) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      await service.update('section-1', { room: 'R2' }, { id: 'teacher-1', role: 'teacher' })

      const data = tx.section.update.mock.calls[0][0].data as Record<string, unknown>
      expect(data).not.toHaveProperty('course')
    })
  })

  describe('weekly schedule rules', () => {
    const base = { subjectId: 'subject-1', section: 'A', course: 'BSIT', room: 'R1', semester: '2026' }
    const create = (schedule: Array<{ day: string; startTime: string; endTime: string }>) => {
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        subject: {
          findUnique: jest.fn().mockResolvedValue({ approvedAt: new Date(), createdById: null, sections: [] }),
        },
        section: { create: jest.fn().mockResolvedValue(section) },
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)
      return { prisma, run: () => service.create({ ...base, schedule }, { id: 'teacher-1', role: 'teacher' }) }
    }

    it.each([
      ['ends before it starts', [{ day: 'Mon', startTime: '10:00', endTime: '09:00' }], /after startTime/],
      ['is shorter than a class can be', [{ day: 'Mon', startTime: '09:00', endTime: '09:05' }], /Mon meeting/],
      ['runs past twelve hours', [{ day: 'Tue', startTime: '06:00', endTime: '19:00' }], /Tue meeting/],
      [
        'overlaps another meeting that day',
        [
          { day: 'Wed', startTime: '09:00', endTime: '10:30' },
          { day: 'Wed', startTime: '10:00', endTime: '11:30' },
        ],
        /overlap/,
      ],
      [
        'is listed twice',
        [
          { day: 'Thu', startTime: '09:00', endTime: '10:30' },
          { day: 'Thu', startTime: '09:00', endTime: '10:30' },
        ],
        /overlap/,
      ],
    ])('refuses a schedule where a meeting %s', async (_label, schedule, message) => {
      const { prisma, run } = create(schedule)
      await expect(run()).rejects.toThrow(message)
      expect(prisma.section.create).not.toHaveBeenCalled()
    })

    it('accepts back-to-back meetings, and the same time on different days', async () => {
      const { prisma, run } = create([
        { day: 'Mon', startTime: '09:00', endTime: '10:30' },
        { day: 'Mon', startTime: '10:30', endTime: '12:00' },
        { day: 'Tue', startTime: '09:00', endTime: '10:30' },
      ])
      await run()
      expect(prisma.section.create).toHaveBeenCalled()
    })

    it('holds an update to the same rules', async () => {
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: { findUnique: jest.fn().mockResolvedValue(section) },
        $transaction: jest.fn(),
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)
      await expect(
        service.update(
          'section-1',
          {
            schedule: [
              { day: 'Mon', startTime: '09:00', endTime: '10:30' },
              { day: 'Mon', startTime: '10:00', endTime: '11:00' },
            ],
          },
          { id: 'teacher-1', role: 'teacher' },
        ),
      ).rejects.toThrow(/overlap/)
      expect(prisma.$transaction).not.toHaveBeenCalled()
    })
  })

  it('updates schedules and section fields in one transaction', async () => {
    const tx = {
      scheduleDay: { deleteMany: jest.fn(), createMany: jest.fn() },
      section: { update: jest.fn().mockResolvedValue(section) },
    }
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      section: { findUnique: jest.fn().mockResolvedValue(section) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)

    await service.update(
      'section-1',
      { room: 'R2', schedule: [{ day: 'Mon', startTime: '09:00', endTime: '10:00' }] },
      { id: 'teacher-1', role: 'teacher' },
    )

    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
    expect(tx.scheduleDay.deleteMany).toHaveBeenCalled()
    expect(tx.section.update).toHaveBeenCalled()
  })

  it('limits the enrollment list to sections owned by the teacher', async () => {
    const prisma = { enrollment: { findMany: jest.fn().mockResolvedValue([]) } }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)

    await service.findEnrollments({ id: 'teacher-1', role: 'teacher' })

    expect(prisma.enrollment.findMany).toHaveBeenCalledWith({
      where: { section: { teacherId: 'teacher-1' } },
      orderBy: { enrolledAt: 'asc' },
    })
  })

  it('limits the enrollment list to the authenticated student', async () => {
    const prisma = { enrollment: { findMany: jest.fn().mockResolvedValue([]) } }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)

    await service.findEnrollments({ id: 'student-1', role: 'student' })

    expect(prisma.enrollment.findMany).toHaveBeenCalledWith({
      where: { studentId: 'student-1' },
      orderBy: { enrolledAt: 'asc' },
    })
  })

  it('limits department administrators to enrollments in their department', async () => {
    const prisma = { enrollment: { findMany: jest.fn().mockResolvedValue([]) } }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)

    await service.findEnrollments({
      id: 'admin-1',
      role: 'super_admin',
      scope: 'department',
      department: 'CCIS',
    })

    expect(prisma.enrollment.findMany).toHaveBeenCalledWith({
      where: { section: { teacher: { department: { equals: 'CCIS', mode: 'insensitive' } } } },
      orderBy: { enrolledAt: 'asc' },
    })
  })

  it('increments the cached student count atomically when enrolling', async () => {
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      enrollment: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'enrollment-2' }),
      },
      enrollmentTombstone: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      section: { update: jest.fn().mockResolvedValue({}) },
    }
    withEligibility(tx)
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      section: { findUnique: jest.fn().mockResolvedValue(section) },
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'student-2', role: 'student' }) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)

    await service.enrollStudent('section-1', 'teacher-1', 'student-2')

    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.enrollment.findUnique.mock.invocationCallOrder[0],
    )
    // Explicit teacher enrollment lifts an enrollment tombstone inside the
    // guarded transaction (V3 re-admission authority).
    expect(tx.enrollmentTombstone.deleteMany).toHaveBeenCalledWith({
      where: { sectionId: 'section-1', studentId: 'student-2' },
    })
    expect(tx.enrollmentTombstone.deleteMany.mock.invocationCallOrder[0]).toBeGreaterThan(
      tx.enrollment.findUnique.mock.invocationCallOrder[0],
    )
    expect(tx.section.update).toHaveBeenCalledWith({
      where: { id: 'section-1' },
      data: { studentCount: { increment: 1 } },
    })
  })

  it('decrements the cached student count atomically when removing an enrollment', async () => {
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      enrollment: {
        findUnique: jest.fn().mockResolvedValue({ id: 'enrollment-1' }),
        delete: jest.fn().mockResolvedValue({}),
      },
      sectionRole: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      sessionPermission: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      enrollmentTombstone: { upsert: jest.fn().mockResolvedValue({}) },
      section: { findUnique: jest.fn().mockResolvedValue(section), update: jest.fn().mockResolvedValue({}) },
    }
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    }
    const service = new SectionsService(prisma as never, settings as never, roomsService as never)

    await service.removeStudent('section-1', 'teacher-1', 'student-1')

    // Section lock first, then the student/section pair lock, both before the
    // membership read so imports and enroll-code joins cannot race.
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2)
    expect(tx.$executeRaw.mock.invocationCallOrder[1]).toBeLessThan(
      tx.enrollment.findUnique.mock.invocationCallOrder[0],
    )
    expect(tx.sectionRole.deleteMany).toHaveBeenCalledWith({
      where: { sectionId: 'section-1', studentId: 'student-1' },
    })
    expect(tx.sessionPermission.updateMany).toHaveBeenCalledWith({
      where: { sectionId: 'section-1', studentId: 'student-1' },
      data: { isActive: false, revokedAt: expect.any(Date) },
    })
    expect(tx.enrollment.delete).toHaveBeenCalledWith({
      where: { studentId_sectionId: { studentId: 'student-1', sectionId: 'section-1' } },
    })
    // V3: the removal is recorded so an unexpired code cannot re-admit.
    expect(tx.enrollmentTombstone.upsert).toHaveBeenCalledWith({
      where: { sectionId_studentId: { sectionId: 'section-1', studentId: 'student-1' } },
      create: { sectionId: 'section-1', studentId: 'student-1', removedById: 'teacher-1' },
      update: { removedById: 'teacher-1', removedAt: expect.any(Date) },
    })
    expect(tx.enrollmentTombstone.upsert.mock.invocationCallOrder[0]).toBeGreaterThan(
      tx.enrollment.delete.mock.invocationCallOrder[0],
    )
    expect(tx.section.update).toHaveBeenCalledWith({
      where: { id: 'section-1' },
      data: { studentCount: { decrement: 1 } },
    })
  })

  it('uses the institution enrollment-code expiry setting when resetting a code', async () => {
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      section: {
        findUnique: jest.fn().mockResolvedValue(section),
        update: jest.fn().mockResolvedValue(section),
      },
    }
    const configured = { getInteger: jest.fn().mockResolvedValue(30) }
    const service = new SectionsService(prisma as never, configured as never, roomsService as never)

    await service.resetEnrollmentCode('section-1', 'teacher-1')

    expect(configured.getInteger).toHaveBeenCalledWith('enrollment_code_expiry_days', 14)
    const data = prisma.section.update.mock.calls[0][0].data as { enrollmentCodeExpiry: Date }
    const days = (data.enrollmentCodeExpiry.getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(29.9)
    expect(days).toBeLessThan(30.1)
  })

  describe('enrollment tombstone (V3 anti-zombie)', () => {
    async function blockedResponse(promise: Promise<unknown>) {
      await expect(promise).rejects.toThrow(ForbiddenException)
      const settled = promise.catch((error) => error)
      const error = (await settled) as { getResponse?: () => unknown }
      return error.getResponse?.() ?? error
    }

    it('rejects a removed student at BOTH student enroll-code routes with a typed 403', async () => {
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: {
          // enrollByCode looks up by code; enrollViaCode by id.
          findUnique: jest.fn().mockImplementation(async () => ({
            ...section,
            enrollmentCodeExpiry: null,
          })),
        },
        enrollmentTombstone: { findFirst: jest.fn().mockResolvedValue({ id: 'tombstone-1' }) },
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      const byCode = await blockedResponse(service.enrollByCode('student-1', 'ABC123'))
      expect(byCode).toMatchObject({
        code: 'student_blocked_from_section',
        message: expect.stringContaining('removed from this section by the instructor'),
      })

      const viaCode = await blockedResponse(service.enrollViaCode('section-1', 'student-1', 'CODE123'))
      expect(viaCode).toMatchObject({ code: 'student_blocked_from_section' })

      // Enrollment must never be created for a blocked student.
      expect((prisma as { $transaction?: unknown }).$transaction).toBeUndefined()
      expect(prisma.enrollmentTombstone.findFirst).toHaveBeenCalledTimes(2)
    })

    it('does not consult the gate when the code itself is invalid or expired', async () => {
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: {
          findUnique: jest.fn().mockResolvedValue({
            ...section,
            enrollmentCodeExpiry: new Date(Date.now() - 60_000),
          }),
        },
        enrollmentTombstone: { findFirst: jest.fn() },
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      await expect(service.enrollByCode('student-1', 'ABC123')).rejects.toThrow(BadRequestException)
      // Expired-code rejection wins: the gate only fires for otherwise-valid codes.
      expect(prisma.enrollmentTombstone.findFirst).not.toHaveBeenCalled()
    })

    it('allows an unblocked student through the gate without writing tombstones', async () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        enrollment: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'enrollment-new' }),
        },
        enrollmentTombstone: {
          findFirst: jest.fn().mockResolvedValue(null),
          deleteMany: jest.fn(),
          upsert: jest.fn(),
        },
        section: { update: jest.fn().mockResolvedValue({}) },
      }
      withEligibility(tx)
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: { findUnique: jest.fn().mockResolvedValue({ ...section, enrollmentCodeExpiry: null }) },
        enrollmentTombstone: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      const enrollment = await service.enrollByCode('student-9', 'ABC123')

      expect(enrollment).toMatchObject({ id: 'enrollment-new' })
      // Student code enrollment must never clear or write tombstones.
      expect(tx.enrollmentTombstone.deleteMany).not.toHaveBeenCalled()
      expect(tx.enrollmentTombstone.upsert).not.toHaveBeenCalled()
    })

    it('teacher enrollment clears the tombstone before creating the enrollment', async () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        enrollment: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'enrollment-re' }),
        },
        enrollmentTombstone: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
        section: { update: jest.fn().mockResolvedValue({}) },
      }
      withEligibility(tx)
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: { findUnique: jest.fn().mockResolvedValue(section) },
        user: { findUnique: jest.fn().mockResolvedValue({ id: 'student-1', role: 'student' }) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      await service.enrollStudent('section-1', 'teacher-1', 'student-1')

      expect(tx.enrollmentTombstone.deleteMany).toHaveBeenCalledWith({
        where: { sectionId: 'section-1', studentId: 'student-1' },
      })
    })

    it('re-reads the tombstone inside the locked transaction (BE-02 TOCTOU)', async () => {
      // The caller's pre-check passed, then the instructor's removal commits
      // while this request waits for the advisory locks. Only the in-transaction
      // re-read can observe that, so it must run after both locks and before
      // the enrollment insert.
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        enrollment: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'enrollment-race' }),
        },
        enrollmentTombstone: {
          findFirst: jest.fn().mockResolvedValue({ id: 'tombstone-race' }),
          deleteMany: jest.fn(),
        },
        section: { update: jest.fn().mockResolvedValue({}) },
      }
      withEligibility(tx)
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: { findUnique: jest.fn().mockResolvedValue({ ...section, enrollmentCodeExpiry: null }) },
        // Outer fast-path sees no tombstone; the transactional read does.
        enrollmentTombstone: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      const response = await blockedResponse(service.enrollByCode('student-1', 'ABC123'))

      expect(response).toMatchObject({ code: 'student_blocked_from_section' })
      expect(tx.enrollmentTombstone.findFirst).toHaveBeenCalledWith({
        where: { sectionId: 'section-1', studentId: 'student-1' },
        select: { id: true },
      })
      // Both advisory locks are taken before the authoritative re-read.
      expect(tx.$executeRaw).toHaveBeenCalledTimes(2)
      expect(tx.$executeRaw.mock.invocationCallOrder[1]).toBeLessThan(
        tx.enrollmentTombstone.findFirst.mock.invocationCallOrder[0],
      )
      expect(tx.enrollmentTombstone.findFirst.mock.invocationCallOrder[0]).toBeLessThan(
        tx.enrollment.create.mock.invocationCallOrder[0] ?? Number.MAX_SAFE_INTEGER,
      )
      expect(tx.enrollment.create).not.toHaveBeenCalled()
      expect(tx.enrollmentTombstone.deleteMany).not.toHaveBeenCalled()
    })

    it('re-checks the tombstone on the section-scoped enroll route too', async () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        enrollment: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() },
        enrollmentTombstone: { findFirst: jest.fn().mockResolvedValue({ id: 'tombstone-race' }) },
        section: { update: jest.fn() },
      }
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: { findUnique: jest.fn().mockResolvedValue({ ...section, enrollmentCodeExpiry: null }) },
        enrollment: { findUnique: jest.fn().mockResolvedValue(null) },
        enrollmentTombstone: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      const response = await blockedResponse(service.enrollViaCode('section-1', 'student-1', 'CODE123'))

      expect(response).toMatchObject({ code: 'student_blocked_from_section' })
      expect(tx.enrollmentTombstone.findFirst).toHaveBeenCalledTimes(1)
      expect(tx.enrollment.create).not.toHaveBeenCalled()
    })
  })

  describe('enrollment code comparison (BE-12)', () => {
    function serviceFor(code: string | null) {
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: { findUnique: jest.fn().mockResolvedValue({ ...section, enrollmentCode: code }) },
        enrollmentTombstone: { findFirst: jest.fn().mockResolvedValue(null) },
      }
      return new SectionsService(prisma as never, settings as never, roomsService as never)
    }

    it('accepts the exact code regardless of case and surrounding whitespace', async () => {
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        section: {
          findUnique: jest.fn().mockResolvedValue({
            ...section,
            enrollmentCode: 'ABCD234',
            enrollmentCodeExpiry: null,
          }),
        },
        enrollment: { findUnique: jest.fn().mockResolvedValue({ id: 'enrollment-1' }) },
        enrollmentTombstone: { findFirst: jest.fn().mockResolvedValue(null) },
      }
      const service = new SectionsService(prisma as never, settings as never, roomsService as never)

      // The "already enrolled" conflict proves the code comparison passed.
      await expect(service.enrollViaCode('section-1', 'student-1', ' abcd234 ')).rejects.toThrow('Already enrolled')
    })

    it('rejects a differing code with the unchanged message', async () => {
      const service = serviceFor('ABCD234')
      await expect(service.enrollViaCode('section-1', 'student-1', 'ABCD235')).rejects.toThrow(
        'Invalid enrollment code',
      )
    })

    it('rejects differing-length input without throwing from timingSafeEqual', async () => {
      const service = serviceFor('ABCD234')
      await expect(service.enrollViaCode('section-1', 'student-1', 'ABCD2345')).rejects.toThrow(
        'Invalid enrollment code',
      )
      await expect(service.enrollViaCode('section-1', 'student-1', 'ABC')).rejects.toThrow('Invalid enrollment code')
    })

    it('rejects every submission when the section has no code', async () => {
      const service = serviceFor(null)
      await expect(service.enrollViaCode('section-1', 'student-1', 'ABCD234')).rejects.toThrow(
        'Invalid enrollment code',
      )
    })
  })
})

describe('SectionsService.findEnrollCandidates', () => {
  const build = (rows: unknown[], section: unknown = { teacherId: 'teacher-1' }) => {
    const prisma = {
      section: { findUnique: jest.fn().mockResolvedValue(section) },
      user: { findMany: jest.fn().mockResolvedValue(rows) },
    }
    return { prisma, service: new SectionsService(prisma as never, settings as never, roomsService as never) }
  }
  const student = (index: number) => ({
    id: `stu-${index}`,
    studentId: `2023-000${index}`,
    fullName: `Student ${index}`,
    program: 'BSIT',
    yearLevel: 3,
  })

  it('asks the database for ten active students not in the section, by name, number or email', async () => {
    const { prisma, service } = build([student(1)])
    const page = await service.findEnrollCandidates('section-1', 'teacher-1', '  ana ')
    const query = prisma.user.findMany.mock.calls[0][0]
    expect(query.where).toEqual({
      role: 'student',
      isActive: true,
      enrollments: { none: { sectionId: 'section-1' } },
      OR: [
        { fullName: { contains: 'ana', mode: 'insensitive' } },
        { studentId: { contains: 'ana', mode: 'insensitive' } },
        { email: { contains: 'ana', mode: 'insensitive' } },
      ],
    })
    expect(query.take).toBe(11)
    expect(page).toEqual({ students: [student(1)], more: false })
  })

  it('returns ten and says there are more', async () => {
    const { service } = build(Array.from({ length: 11 }, (_, index) => student(index)))
    const page = await service.findEnrollCandidates('section-1', 'teacher-1', 'student')
    expect(page.students).toHaveLength(10)
    expect(page.more).toBe(true)
  })

  it('refuses another professor’s section and a missing one', async () => {
    await expect(build([]).service.findEnrollCandidates('section-1', 'teacher-2', 'ana')).rejects.toThrow(
      'You can only enroll students in your own sections',
    )
    await expect(build([], null).service.findEnrollCandidates('section-1', 'teacher-1', 'ana')).rejects.toThrow(
      'Section not found',
    )
  })
})
