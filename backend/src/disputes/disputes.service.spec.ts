import { Test } from '@nestjs/testing'
import { ForbiddenException, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { DisputesService } from './disputes.service'
import type { RequestUser } from '../auth/authenticated-principal'
import { NotificationsService } from '../notifications/notifications.service'

interface MockPrisma {
  attendanceRecord: {
    findMany: jest.Mock
    findUnique: jest.Mock
    update: jest.Mock
  }
  institutionSetting: { findUnique: jest.Mock }
}

describe('DisputesService', () => {
  let service: DisputesService
  let prisma: MockPrisma
  let notifications: { notify: jest.Mock }

  const studentUser: RequestUser = { id: 'stu-1', role: 'student', studentId: 'S-1' }
  const teacherUser: RequestUser = { id: 'teacher-1', role: 'teacher' }
  const adminUser: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }

  const baseRecord = {
    id: 'rec-1',
    sessionId: 'sess-1',
    sectionId: 'sec-1',
    studentId: 'stu-1',
    studentName: 'Jane Doe',
    status: 'disputed' as const,
    latitude: 14.6,
    longitude: 121.0,
    disputeReason: 'invalid_signature',
    disputeDescription: 'some description',
    disputeResolved: false,
    updatedAt: new Date('2026-07-01'),
    session: { teacherId: 'teacher-1', subjectName: 'CS 101', date: '2026-07-01' },
  }

  beforeEach(async () => {
    prisma = {
      attendanceRecord: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      // No dispute deadline in these tests (the fixtures are months old).
      institutionSetting: { findUnique: jest.fn().mockResolvedValue({ value: '0' }) },
    }

    const moduleRef = await Test.createTestingModule({
      providers: [
        DisputesService,
        { provide: PrismaService, useValue: prisma },
        { provide: NotificationsService, useValue: { notify: jest.fn() } },
      ],
    }).compile()

    service = moduleRef.get(DisputesService)
    notifications = moduleRef.get(NotificationsService)
  })

  describe('findAll', () => {
    it('filters pending disputes (disputeResolved=false, status=disputed)', async () => {
      prisma.attendanceRecord.findMany.mockResolvedValue([baseRecord])
      const result = await service.findAll(teacherUser, undefined, 'pending')
      const where = prisma.attendanceRecord.findMany.mock.calls[0][0]?.where
      expect(where.status).toBe('disputed')
      expect(where.disputeResolved).toBe(false)
      expect(result[0]).toMatchObject({ id: 'rec-1' })
      expect(result[0].coordinates).toEqual({ latitude: 14.6, longitude: 121.0 })
    })

    it('filters resolved disputes (disputeResolved=true)', async () => {
      prisma.attendanceRecord.findMany.mockResolvedValue([])
      await service.findAll(teacherUser, undefined, 'resolved')
      const where = prisma.attendanceRecord.findMany.mock.calls[0][0]?.where
      expect(where.disputeResolved).toBe(true)
      expect(where.status).toBeUndefined()
    })

    it('all filter sets OR clause for disputed or disputeResolved', async () => {
      prisma.attendanceRecord.findMany.mockResolvedValue([])
      await service.findAll(teacherUser, undefined, 'all')
      const where = prisma.attendanceRecord.findMany.mock.calls[0][0]?.where
      expect(where.OR).toEqual([{ status: 'disputed' }, { disputeResolved: true }])
    })

    it('scopes by studentId for student role', async () => {
      prisma.attendanceRecord.findMany.mockResolvedValue([])
      await service.findAll(studentUser, undefined, 'pending')
      const where = prisma.attendanceRecord.findMany.mock.calls[0][0]?.where
      expect(where.studentId).toBe('stu-1')
      expect(where.session).toBeUndefined()
    })

    it('scopes by session.teacherId for teacher role', async () => {
      prisma.attendanceRecord.findMany.mockResolvedValue([])
      await service.findAll(teacherUser, undefined, 'pending')
      const where = prisma.attendanceRecord.findMany.mock.calls[0][0]?.where
      expect(where.session).toEqual({ teacherId: 'teacher-1' })
      expect(where.studentId).toBeUndefined()
    })

    it('super_admin sees no scope filter', async () => {
      prisma.attendanceRecord.findMany.mockResolvedValue([])
      await service.findAll(adminUser, undefined, 'pending')
      const where = prisma.attendanceRecord.findMany.mock.calls[0][0]?.where
      expect(where.studentId).toBeUndefined()
      expect(where.session).toBeUndefined()
    })

    it('applies sessionId filter when provided', async () => {
      prisma.attendanceRecord.findMany.mockResolvedValue([])
      await service.findAll(teacherUser, 'sess-9', 'pending')
      const where = prisma.attendanceRecord.findMany.mock.calls[0][0]?.where
      expect(where.sessionId).toBe('sess-9')
    })

    it('applies insensitive studentName search when search provided', async () => {
      prisma.attendanceRecord.findMany.mockResolvedValue([])
      await service.findAll(teacherUser, undefined, 'pending', 'Jane')
      const where = prisma.attendanceRecord.findMany.mock.calls[0][0]?.where
      expect(where.studentName).toEqual({ contains: 'Jane', mode: 'insensitive' })
    })
  })

  describe('submit', () => {
    it('refuses a dispute once the window after the class has closed', async () => {
      prisma.institutionSetting.findUnique.mockResolvedValue({ value: '14' })
      prisma.attendanceRecord.findUnique.mockResolvedValue({ ...baseRecord, status: 'absent', disputeResolved: true })
      await expect(
        service.submit(studentUser, {
          recordId: 'rec-1',
          reason: 'gps_inaccuracy',
          description: 'I was in class all along',
        } as never),
      ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'request_window_closed' }) })
      expect(prisma.attendanceRecord.update).not.toHaveBeenCalled()
    })

    it('allows student to submit dispute for own attendance record', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({ ...baseRecord, status: 'absent', disputeResolved: true })
      const updated = { ...baseRecord, status: 'disputed', disputeReason: 'gps_inaccuracy' }
      prisma.attendanceRecord.update.mockResolvedValue(updated)
      const result = await service.submit(studentUser, {
        recordId: 'rec-1',
        reason: 'gps_inaccuracy',
        description: 'GPS jumped',
      })
      const updateArgs = prisma.attendanceRecord.update.mock.calls[0][0]
      expect(updateArgs.where.id).toBe('rec-1')
      expect(updateArgs.data.status).toBe('disputed')
      expect(updateArgs.data.disputeResolved).toBe(false)
      expect(result.coordinates).toEqual({ latitude: 14.6, longitude: 121.0 })
      expect(notifications.notify).toHaveBeenCalledWith(
        'teacher-1',
        expect.objectContaining({ type: 'dispute_filed', link: '/faculty/disputes' }),
      )
    })

    it('stamps the pre-dispute status so a rejection can restore it', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({
        ...baseRecord,
        status: 'late',
        disputeResolved: true,
        disputePreviousStatus: null,
      })
      prisma.attendanceRecord.update.mockResolvedValue({ ...baseRecord, status: 'disputed' })

      await service.submit(studentUser, { recordId: 'rec-1', reason: 'gps_inaccuracy', description: 'clock drift' })

      expect(prisma.attendanceRecord.update.mock.calls[0][0].data.disputePreviousStatus).toBe('late')
    })

    it('throws ForbiddenException when student disputes another student record', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({ ...baseRecord, studentId: 'stu-2' })
      await expect(
        service.submit(studentUser, {
          recordId: 'rec-1',
          reason: 'gps_inaccuracy',
          description: 'x',
        }),
      ).rejects.toThrow(ForbiddenException)
      expect(prisma.attendanceRecord.update).not.toHaveBeenCalled()
    })

    it('throws NotFoundException when record does not exist', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue(null)
      await expect(
        service.submit(studentUser, {
          recordId: 'missing',
          reason: 'gps_inaccuracy',
          description: 'x',
        }),
      ).rejects.toThrow(NotFoundException)
    })
  })

  describe('resolve', () => {
    it('accept resolution sets status to present and disputeResolved true', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({
        ...baseRecord,
        session: { teacherId: 'teacher-1' },
      })
      prisma.attendanceRecord.update.mockResolvedValue({ ...baseRecord, status: 'present', disputeResolved: true })
      const result = await service.resolve(teacherUser, 'rec-1', 'accept')
      const args = prisma.attendanceRecord.update.mock.calls[0][0]
      expect(args.data.status).toBe('present')
      expect(args.data.disputeResolved).toBe(true)
      expect(args.data.manuallySet).toBe(false)
      expect(result.status).toBe('present')
      expect(notifications.notify).toHaveBeenCalledWith(
        'stu-1',
        expect.objectContaining({ type: 'dispute_resolved', link: '/student/dashboard' }),
      )
    })

    it('reject resolution sets status to absent and disputeResolved true', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({
        ...baseRecord,
        session: { teacherId: 'teacher-1' },
      })
      prisma.attendanceRecord.update.mockResolvedValue({ ...baseRecord, status: 'absent', disputeResolved: true })
      await service.resolve(teacherUser, 'rec-1', 'reject')
      const args = prisma.attendanceRecord.update.mock.calls[0][0]
      expect(args.data.status).toBe('absent')
      expect(args.data.disputeResolved).toBe(true)
    })

    it('reject resolution restores the pre-dispute status instead of forcing absent', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({
        ...baseRecord,
        session: { teacherId: 'teacher-1' },
        disputePreviousStatus: 'late',
      })
      prisma.attendanceRecord.update.mockResolvedValue({ ...baseRecord, status: 'late', disputeResolved: true })

      await service.resolve(teacherUser, 'rec-1', 'reject')

      const args = prisma.attendanceRecord.update.mock.calls[0][0]
      expect(args.data.status).toBe('late')
      expect(args.data.disputeResolved).toBe(true)
    })

    it('reject resolution falls back to absent for legacy rows without a stored status', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({
        ...baseRecord,
        session: { teacherId: 'teacher-1' },
        disputePreviousStatus: null,
      })
      prisma.attendanceRecord.update.mockResolvedValue({ ...baseRecord, status: 'absent', disputeResolved: true })

      await service.resolve(teacherUser, 'rec-1', 'reject')

      expect(prisma.attendanceRecord.update.mock.calls[0][0].data.status).toBe('absent')
    })

    it('override resolution applies newStatus and sets manuallySet true', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({
        ...baseRecord,
        session: { teacherId: 'teacher-1' },
      })
      prisma.attendanceRecord.update.mockResolvedValue({ ...baseRecord, status: 'late', disputeResolved: true })
      await service.resolve(teacherUser, 'rec-1', 'override', 'late')
      const args = prisma.attendanceRecord.update.mock.calls[0][0]
      expect(args.data.status).toBe('late')
      expect(args.data.manuallySet).toBe(true)
      expect(args.data.disputeResolved).toBe(true)
    })

    // Without this, "override" was a way to rewrite any attendance mark with no dispute behind it.
    it.each([
      ['a record nobody disputed', { status: 'present' as const }],
      ['a dispute that was already decided', { status: 'absent' as const, disputeResolved: true }],
    ])('refuses to resolve %s', async (_label, overrides) => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({
        ...baseRecord,
        session: { teacherId: 'teacher-1' },
        ...overrides,
      })
      await expect(service.resolve(teacherUser, 'rec-1', 'override', 'present')).rejects.toMatchObject({
        response: { code: 'dispute_not_open' },
      })
      expect(prisma.attendanceRecord.update).not.toHaveBeenCalled()
      expect(notifications.notify).not.toHaveBeenCalled()
    })

    it('override without newStatus throws ForbiddenException', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({
        ...baseRecord,
        session: { teacherId: 'teacher-1' },
      })
      await expect(service.resolve(teacherUser, 'rec-1', 'override')).rejects.toThrow(ForbiddenException)
      expect(prisma.attendanceRecord.update).not.toHaveBeenCalled()
    })

    it('throws ForbiddenException when teacher is not the session owner', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue({
        ...baseRecord,
        session: { teacherId: 'teacher-2' },
      })
      await expect(service.resolve(teacherUser, 'rec-1', 'accept')).rejects.toThrow(ForbiddenException)
      expect(prisma.attendanceRecord.update).not.toHaveBeenCalled()
    })

    it('forbids super_admin from resolving day-to-day disputes', async () => {
      await expect(service.resolve(adminUser, 'rec-1', 'accept')).rejects.toThrow(ForbiddenException)
      expect(prisma.attendanceRecord.findUnique).not.toHaveBeenCalled()
      expect(prisma.attendanceRecord.update).not.toHaveBeenCalled()
    })

    it('throws NotFoundException when record does not exist', async () => {
      prisma.attendanceRecord.findUnique.mockResolvedValue(null)
      await expect(service.resolve(teacherUser, 'missing', 'accept')).rejects.toThrow(NotFoundException)
    })
  })
})
