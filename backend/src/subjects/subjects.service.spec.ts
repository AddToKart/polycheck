import { ConflictException, ForbiddenException } from '@nestjs/common'
import { Prisma } from '../prisma/client'
import { SubjectsService } from './subjects.service'
import type { RequestUser } from '../auth/authenticated-principal'

describe('SubjectsService', () => {
  const student: RequestUser = { id: 'student-1', role: 'student' }
  const teacher: RequestUser = { id: 'teacher-1', role: 'teacher' }

  it('filters a student subject to enrolled sections and removes enrollment codes', async () => {
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      subject: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'subject-1',
          sections: [{ id: 'section-1', enrollmentCode: 'SECRET1', enrollmentCodeExpiry: new Date() }],
        }),
      },
    }
    const service = new SubjectsService(prisma as never)

    const result = await service.findOne('subject-1', student)

    expect(prisma.subject.findFirst.mock.calls[0][0].where.sections.some.enrollments.some.studentId).toBe('student-1')
    expect(result.sections[0]).not.toHaveProperty('enrollmentCode')
  })

  it('prevents teachers from updating subjects created by another account', async () => {
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      subject: { findUnique: jest.fn().mockResolvedValue({ createdById: 'teacher-2' }), update: jest.fn() },
    }
    const service = new SubjectsService(prisma as never)

    await expect(service.update('subject-1', { name: 'Changed' }, teacher)).rejects.toThrow(ForbiddenException)
    expect(prisma.subject.update).not.toHaveBeenCalled()
  })

  it('applies department scope for non-institution administrators', async () => {
    const prisma = { subject: { findMany: jest.fn().mockResolvedValue([]) } }
    const service = new SubjectsService(prisma as never)

    await service.findAll({ id: 'admin-1', role: 'super_admin', scope: 'department', department: 'CCIS' })

    const where = prisma.subject.findMany.mock.calls[0][0].where
    expect(where.AND[0].OR).toEqual(expect.any(Array))
    expect(where.AND[1]).toEqual({ archivedAt: null })
  })

  describe('subject detail section scope (BE-13)', () => {
    const departmentAdmin: RequestUser = {
      id: 'admin-2',
      role: 'super_admin',
      scope: 'department',
      department: 'CCIS',
    }
    const institutionAdmin: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }

    function subjectWithSections() {
      return {
        id: 'subject-1',
        sections: [
          { id: 'section-ccis', section: 'A', teacher: { id: 't-1', fullName: 'T', email: 't1@example.edu.ph' } },
        ],
      }
    }

    it('filters a department admin subject detail to their own department sections', async () => {
      const prisma = { subject: { findFirst: jest.fn().mockResolvedValue(subjectWithSections()) } }
      const service = new SubjectsService(prisma as never)

      const result = await service.findOne('subject-1', departmentAdmin)

      const sectionsWhere = prisma.subject.findFirst.mock.calls[0][0].include.sections.where
      expect(sectionsWhere).toEqual({ teacher: { department: { equals: 'CCIS', mode: 'insensitive' } } })
      // The section rows the admin may not see are filtered by the DB, not here.
      expect(result.sections.map((section: { id: string }) => section.id)).toEqual(['section-ccis'])
    })

    it('keeps institution admins unscoped so legacy rows remain visible', async () => {
      const prisma = { subject: { findFirst: jest.fn().mockResolvedValue(subjectWithSections()) } }
      const service = new SubjectsService(prisma as never)

      await service.findOne('subject-1', institutionAdmin)

      expect(prisma.subject.findFirst.mock.calls[0][0].include.sections.where).toBeUndefined()
    })

    it('keeps the teacher and student section filters unchanged', async () => {
      const prisma = { subject: { findFirst: jest.fn().mockResolvedValue(subjectWithSections()) } }
      const service = new SubjectsService(prisma as never)

      await service.findOne('subject-1', teacher)
      expect(prisma.subject.findFirst.mock.calls[0][0].include.sections.where).toEqual({ teacherId: 'teacher-1' })

      await service.findOne('subject-1', student)
      expect(prisma.subject.findFirst.mock.calls[1][0].include.sections.where).toEqual({
        enrollments: { some: { studentId: 'student-1' } },
      })
    })

    it('lets a teacher open a catalog subject they have not adopted yet', async () => {
      const prisma = { subject: { findFirst: jest.fn().mockResolvedValue(subjectWithSections()) } }
      const service = new SubjectsService(prisma as never)

      const result = await service.findOne('subject-1', teacher)

      // The outer where must not require created/taught ownership: any shared
      // subject can be adopted (it once failed with "Subject not found"). Only
      // another professor's subject still waiting for approval is hidden.
      expect(prisma.subject.findFirst.mock.calls[0][0].where).toEqual({
        id: 'subject-1',
        OR: [
          { approvedAt: { not: null } },
          { createdById: 'teacher-1' },
          { sections: { some: { teacherId: 'teacher-1' } } },
        ],
      })
      // Isolation is preserved by the section include, not the outer lookup.
      expect(result.sections.map((section: { id: string }) => section.id)).toEqual(['section-ccis'])
    })
  })

  it('returns a conflict instead of deleting a subject with sections', async () => {
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      subject: {
        findUnique: jest.fn().mockResolvedValue({ createdById: teacher.id, _count: { sections: 1 } }),
        delete: jest.fn(),
      },
    }
    const service = new SubjectsService(prisma as never)

    await expect(service.remove('subject-1', teacher)).rejects.toThrow(ConflictException)
    expect(prisma.subject.delete).not.toHaveBeenCalled()
  })

  it('maps a duplicate subject code to a conflict instead of a 500', async () => {
    const prismaError = new Prisma.PrismaClientKnownRequestError('Unique constraint failed on the fields: (`code`)', {
      code: 'P2002',
      clientVersion: 'test',
    })
    const prisma = {
      institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      // The exact-code race the database index still catches.
      subject: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockRejectedValue(prismaError) },
    }
    const service = new SubjectsService(prisma as never)

    await expect(service.create({ name: 'Intro', code: 'CCIS 3104' } as never, teacher)).rejects.toThrow(
      ConflictException,
    )
  })

  describe('subject catalog (plan/subject-catalog-rooms-plan.md §4.2)', () => {
    const institutionAdmin: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }
    const departmentAdmin: RequestUser = {
      id: 'admin-2',
      role: 'super_admin',
      scope: 'department',
      department: 'CCIS',
    }

    it('returns active subjects without sections for teachers', async () => {
      const prisma = { subject: { findMany: jest.fn().mockResolvedValue([]) } }
      const service = new SubjectsService(prisma as never)
      await service.catalog(teacher)
      const args = prisma.subject.findMany.mock.calls[0][0]
      expect(args.where.archivedAt).toBeNull()
      // Shared subjects, plus this professor's own while they wait for approval.
      expect(args.where.AND).toEqual([
        {
          OR: [
            { approvedAt: { not: null } },
            { createdById: 'teacher-1' },
            { sections: { some: { teacherId: 'teacher-1' } } },
          ],
        },
      ])
      // Only whether the professor teaches it is read, never another professor's sections.
      expect(args.select.sections.where).toEqual({ teacherId: 'teacher-1' })
    })

    it('searches by name or code case-insensitively without dropping the admin scope', async () => {
      const prisma = { subject: { findMany: jest.fn().mockResolvedValue([]) } }
      const service = new SubjectsService(prisma as never)
      await service.catalog(departmentAdmin, 'ccis')
      const where = prisma.subject.findMany.mock.calls[0][0].where
      expect(where.AND).toHaveLength(2)
      expect(where.AND[0].OR).toEqual(expect.any(Array)) // department scope fragment
      expect(where.AND[1].OR).toEqual([
        { name: { contains: 'ccis', mode: 'insensitive' } },
        { code: { contains: 'ccis', mode: 'insensitive' } },
      ])
    })

    it('the institution admin creates a catalog subject without the review flag', async () => {
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        subject: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'subj-1', code: 'CCIS 9999', name: 'New' }),
        },
        auditLog: { create: jest.fn() },
        user: { findMany: jest.fn() },
      }
      const notifications = { notify: jest.fn() }
      const service = new SubjectsService(prisma as never, notifications as never)

      await service.create({ name: 'New', code: 'CCIS 9999' } as never, institutionAdmin)

      expect(prisma.subject.create).toHaveBeenCalledWith({
        data: {
          name: 'New',
          code: 'CCIS 9999',
          createdById: 'admin-1',
          approvedAt: expect.any(Date),
          approvedById: 'admin-1',
        },
      })
      expect(notifications.notify).not.toHaveBeenCalled()
      expect(prisma.auditLog.create).not.toHaveBeenCalled()
    })

    const approvable = (waiting: number) => {
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        subject: {
          updateMany: jest.fn().mockResolvedValue({ count: waiting }),
          findUnique: jest
            .fn()
            .mockResolvedValue({ id: 'subj-2', code: 'NEW 1', name: 'New', createdById: 'teacher-1' }),
        },
        auditLog: { create: jest.fn() },
      }
      const notifications = { notify: jest.fn() }
      return { prisma, notifications, service: new SubjectsService(prisma as never, notifications as never) }
    }

    it('approving a waiting subject shares it and tells the professor once', async () => {
      const { service, prisma, notifications } = approvable(1)
      await service.approve('subj-2', institutionAdmin)
      expect(prisma.subject.updateMany).toHaveBeenCalledWith({
        where: { id: 'subj-2', approvedAt: null, archivedAt: null },
        data: { approvedAt: expect.any(Date), approvedById: 'admin-1' },
      })
      expect(notifications.notify).toHaveBeenCalledWith(
        'teacher-1',
        expect.objectContaining({ type: 'subject_approved' }),
      )
    })

    it('approving an approved subject changes and announces nothing', async () => {
      const { service, prisma, notifications } = approvable(0)
      await service.approve('subj-2', institutionAdmin)
      expect(notifications.notify).not.toHaveBeenCalled()
      expect(prisma.auditLog.create).not.toHaveBeenCalled()
    })

    it.each([
      ['a professor', teacher],
      ['a department administrator', departmentAdmin],
    ])('%s cannot approve a subject', async (_label, user) => {
      const { service, prisma } = approvable(1)
      await expect(service.approve('subj-2', user)).rejects.toThrow(ForbiddenException)
      expect(prisma.subject.updateMany).not.toHaveBeenCalled()
    })

    it('flags a teacher-created subject for admin review (audit + notification)', async () => {
      const subject = { id: 'subj-2', code: 'NEW 1', name: 'Teacher Subject' }
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        subject: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue(subject) },
        auditLog: { create: jest.fn().mockResolvedValue({}) },
        user: {
          findMany: jest.fn().mockResolvedValue([{ id: 'admin-1' }]),
          findUnique: jest.fn().mockResolvedValue({ fullName: 'Prof. Teacher' }),
        },
      }
      const notifications = { notify: jest.fn() }
      const service = new SubjectsService(prisma as never, notifications as never)

      await service.create({ name: 'Teacher Subject', code: 'NEW 1' } as never, teacher)

      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: 'subject.created_by_teacher', actorId: 'teacher-1' }),
      })
      expect(notifications.notify).toHaveBeenCalledWith('admin-1', expect.objectContaining({ type: 'subject_flagged' }))
    })

    it('the institution admin can update any subject; a teacher cannot update admin-created ones', async () => {
      const adminSubject = { createdById: 'admin-1', name: 'Old', code: 'A 1' }
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        subject: { findUnique: jest.fn().mockResolvedValue(adminSubject), update: jest.fn().mockResolvedValue({}) },
        session: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        $transaction: jest.fn(),
      }
      prisma.$transaction.mockImplementation((work: (tx: typeof prisma) => unknown) => work(prisma))
      const service = new SubjectsService(prisma as never)
      await service.update('subj-1', { name: 'Renamed' } as never, institutionAdmin)
      expect(prisma.subject.update).toHaveBeenCalled()

      await expect(service.update('subj-1', { name: 'Hijack' } as never, teacher)).rejects.toThrow(ForbiddenException)
      expect(prisma.subject.update).toHaveBeenCalledTimes(1)
    })

    const catalogDb = (current: { createdById: string; name: string; code: string }, otherTeachers = 0) => {
      const db = {
        subject: {
          findUnique: jest.fn().mockResolvedValue(current),
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'subj-9' }),
          update: jest.fn().mockResolvedValue({}),
        },
        section: { count: jest.fn().mockResolvedValue(otherTeachers) },
        session: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        $transaction: jest.fn(),
      }
      db.$transaction.mockImplementation((work: (tx: typeof db) => unknown) => work(db))
      return db
    }
    const mine = { createdById: teacher.id, name: 'Accounting', code: 'ACCO 305' }

    it('refuses a code that differs only by capitals or spacing', async () => {
      const prisma = catalogDb(mine)
      prisma.subject.findFirst.mockResolvedValue({ code: 'ACCO 305', name: 'Accounting' })
      const service = new SubjectsService(prisma as never)

      await expect(service.create({ name: 'Again', code: '  acco   305 ' } as never, institutionAdmin)).rejects.toThrow(
        /ACCO 305/,
      )
      expect(prisma.subject.findFirst.mock.calls[0][0].where).toEqual({
        archivedAt: null,
        code: { equals: 'acco 305', mode: 'insensitive' },
      })
      expect(prisma.subject.create).not.toHaveBeenCalled()
    })

    it('lets a subject keep its own code when only the capitals change', async () => {
      const prisma = catalogDb(mine)
      const service = new SubjectsService(prisma as never)
      await service.update('subj-1', { code: 'Acco 305' } as never, institutionAdmin)
      expect(prisma.subject.findFirst).not.toHaveBeenCalled()
      expect(prisma.subject.update).toHaveBeenCalled()
    })

    it('a teacher cannot change a subject other professors teach, though an administrator can', async () => {
      const prisma = catalogDb(mine, 1)
      const service = new SubjectsService(prisma as never)

      await expect(service.update('subj-1', { name: 'Renamed' } as never, teacher)).rejects.toThrow(
        /Other professors teach this subject/,
      )
      expect(prisma.subject.update).not.toHaveBeenCalled()
      await service.update('subj-1', { name: 'Renamed' } as never, institutionAdmin)
      expect(prisma.subject.update).toHaveBeenCalled()
    })

    it('renaming updates the name only on classes that have not started', async () => {
      const prisma = catalogDb(mine)
      const service = new SubjectsService(prisma as never)

      await service.update('subj-1', { name: 'Accounting  Information System' } as never, teacher)

      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: {
          section: { subjectId: 'subj-1' },
          isActive: false,
          endedAt: null,
          qrToken: null,
          startQrToken: null,
          endQrToken: null,
          attendanceRecords: { none: {} },
        },
        data: { subjectName: 'Accounting Information System' },
      })
    })

    it('a change that leaves the name alone touches no classes', async () => {
      const prisma = catalogDb(mine)
      const service = new SubjectsService(prisma as never)
      await service.update('subj-1', { description: 'New text' } as never, teacher)
      expect(prisma.session.updateMany).not.toHaveBeenCalled()
    })

    it('a duplicate code on update is a conflict, not a 500', async () => {
      const prismaError = new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'test',
      })
      const prisma = {
        institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
        subject: {
          findUnique: jest.fn().mockResolvedValue({ createdById: 'admin-1', name: 'Old', code: 'A 1' }),
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn().mockRejectedValue(prismaError),
        },
        $transaction: jest.fn(),
      }
      prisma.$transaction.mockImplementation((work: (tx: typeof prisma) => unknown) => work(prisma))
      const service = new SubjectsService(prisma as never)
      await expect(service.update('subj-1', { code: 'TAKEN' } as never, institutionAdmin)).rejects.toThrow(
        ConflictException,
      )
    })
  })
})
