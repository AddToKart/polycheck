import { Test } from '@nestjs/testing'
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { Prisma } from '../prisma/client'
import { RedisService } from '../infrastructure/redis.service'
import { SessionsService } from './sessions.service'
import { AttendanceGateway } from '../realtime/attendance.gateway'
import { RoomsService } from '../rooms/rooms.service'
import type { RequestUser } from '../auth/authenticated-principal'
import type { ActivateSessionDto, CreateBulkSessionsDto, CreateSessionDto } from './dto/create-session.dto'
import { createSigningKeyPair, signQRToken, verifyActivatedQrToken } from '@polycheck/shared/utils'
import { validPayload } from '../../test/test-fixtures'

jest.mock('@polycheck/shared', () => ({
  parseTerm: jest.requireActual('@polycheck/shared').parseTerm,
  formatCampusDate: jest.requireActual('@polycheck/shared').formatCampusDate,
  formatDisplayDate: jest.requireActual('@polycheck/shared').formatDisplayDate,
  sessionTimeIssue: jest.requireActual('@polycheck/shared').sessionTimeIssue,
  isClassTimeOver: jest.requireActual('@polycheck/shared').isClassTimeOver,
  isWebLink: jest.requireActual('@polycheck/shared').isWebLink,
  platformFromLink: jest.requireActual('@polycheck/shared').platformFromLink,
  MONITORING_FORM_LIMITS: jest.requireActual('@polycheck/shared').MONITORING_FORM_LIMITS,
  createSigningKeyPair: jest.requireActual('@polycheck/shared').createSigningKeyPair,
  defaultCampus: jest.requireActual('@polycheck/shared').defaultCampus,
  decodePinHashRecord: jest.fn(),
  haversineDistance: jest.fn(),
}))

jest.mock('@polycheck/shared/token-node', () => ({
  verifyQRTokenNative: jest.fn(),
}))

import { decodePinHashRecord, haversineDistance } from '@polycheck/shared'
import { verifyQRTokenNative } from '@polycheck/shared/token-node'

const mockedVerifyQRToken = verifyQRTokenNative as jest.MockedFunction<typeof verifyQRTokenNative>
const mockedDecodePinHash = decodePinHashRecord as jest.MockedFunction<typeof decodePinHashRecord>
const mockedHaversineDistance = haversineDistance as jest.MockedFunction<typeof haversineDistance>

const studentUser: RequestUser = { id: 'stu-1', role: 'student', studentId: 'S-1' }
const teacherUser: RequestUser = { id: 'teacher-1', role: 'teacher' }
const adminUser: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }

function makeSession(overrides: any = {}) {
  return {
    id: 'sess-1',
    sectionId: 'sec-1',
    teacherId: 'teacher-1',
    subjectName: 'CS 101',
    date: '2026-07-14',
    startTime: '10:00',
    endTime: '11:00',
    room: 'R-1',
    mode: 'in_person',
    qrValidityMinutes: 10,
    gracePeriodMinutes: 5,
    startQrValiditySeconds: null,
    startGraceMinutes: null,
    endQrValiditySeconds: null,
    endGraceMinutes: 0,
    startQrToken: null,
    startTokenExpiresAt: null,
    startQrGeneratedAt: null,
    startPinHash: null,
    endQrToken: null,
    endTokenExpiresAt: null,
    endQrGeneratedAt: null,
    endPinHash: null,
    autoEndAt: null,
    geofenceLatitude: 14.6,
    geofenceLongitude: 121.0,
    geofenceRadiusMeters: 50,
    isActive: false,
    endedAt: null,
    qrToken: null,
    qrTokenExpiresAt: null,
    qrGeneratedAt: null,
    isRescheduled: false,
    createdAt: new Date('2026-07-14'),
    ...overrides,
  }
}

process.env.BETTER_AUTH_SECRET ??= 'test-secret-that-is-at-least-32-characters'

describe('SessionsService', () => {
  let service: SessionsService
  let prisma: any
  let realtime: {
    emitAttendanceUpdated: jest.Mock
    emitSessionState: jest.Mock
    emitSessionFinale: jest.Mock
  }
  let roomsService: {
    resolve: jest.Mock
    assertAvailable: jest.Mock
    assertAllAvailable: jest.Mock
    auditOverlap: jest.Mock
  }
  let redis: {
    consumeRateLimit: jest.Mock
    getJson: jest.Mock
    setJson: jest.Mock
    delete: jest.Mock
    setIfAbsent: jest.Mock
    acquireLock: jest.Mock
    releaseLock: jest.Mock
  }

  beforeEach(async () => {
    prisma = {
      session: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        updateMany: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
      user: { findMany: jest.fn(), findUnique: jest.fn() },
      section: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      enrollment: { findMany: jest.fn(), findUnique: jest.fn(), count: jest.fn().mockResolvedValue(4) },
      attendanceRecord: { createMany: jest.fn(), updateMany: jest.fn(), groupBy: jest.fn().mockResolvedValue([]) },
      sectionRole: { findUnique: jest.fn() },
      sessionPermission: { findFirst: jest.fn() },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }) },
      $executeRaw: jest.fn().mockResolvedValue(0),
      $transaction: jest.fn(),
    }
    // No other class of the section by default; the overlap check reads this before a class is saved or moved.
    prisma.session.findMany.mockResolvedValue([])
    realtime = {
      emitAttendanceUpdated: jest.fn(),
      emitSessionState: jest.fn(),
      emitSessionFinale: jest.fn(),
    }
    redis = {
      consumeRateLimit: jest.fn().mockResolvedValue(true),
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn(),
      delete: jest.fn().mockResolvedValue(true),
      setIfAbsent: jest.fn().mockResolvedValue(true),
      acquireLock: jest.fn().mockResolvedValue('owner-token'),
      releaseLock: jest.fn().mockResolvedValue(true),
    }
    roomsService = {
      resolve: jest.fn().mockResolvedValue(null),
      assertAvailable: jest.fn().mockResolvedValue(null),
      assertAllAvailable: jest.fn().mockResolvedValue([]),
      auditOverlap: jest.fn().mockResolvedValue(undefined),
    }
    mockedVerifyQRToken.mockReset()
    mockedHaversineDistance.mockReset().mockReturnValue(20)

    const moduleRef = await Test.createTestingModule({
      providers: [
        SessionsService,
        { provide: PrismaService, useValue: prisma },
        { provide: AttendanceGateway, useValue: realtime },
        { provide: RedisService, useValue: redis },
        // Room-catalog collaborator (plan/subject-catalog-rooms-plan.md): the
        // conflict gate resolves nothing unless a room link is present.
        { provide: RoomsService, useValue: roomsService },
      ],
    }).compile()

    service = moduleRef.get(SessionsService)
  })

  describe('findAll', () => {
    /** Lists never include the classes of an archived subject. */
    const notArchived = { section: { subject: { archivedAt: null } } }

    it('super_admin sees all sessions (no scope filter, no teacherId filter)', async () => {
      prisma.session.findMany.mockResolvedValue([makeSession()])
      prisma.user.findMany.mockResolvedValue([{ id: 'teacher-1', teacherPublicKey: 'pk' }])
      const result = await service.findAll(adminUser)
      const where = prisma.session.findMany.mock.calls[0][0]?.where
      expect(where).toEqual({ AND: [{}, notArchived] })
      expect(result[0].teacherPublicKey).toBe('pk')
      expect(result[0].geofence).toEqual({ latitude: 14.6, longitude: 121.0, radiusMeters: 50 })
    })

    it('teacher only sees their sessions (teacherId filter)', async () => {
      prisma.session.findMany.mockResolvedValue([])
      prisma.user.findMany.mockResolvedValue([])
      await service.findAll(teacherUser)
      const where = prisma.session.findMany.mock.calls[0][0]?.where
      expect(where.AND).toEqual([{ teacherId: 'teacher-1' }, notArchived])
    })

    it('narrows to one term by the section’s semester when asked', async () => {
      prisma.section.findMany.mockResolvedValue([
        { id: 'sec-now', semester: '1st Semester 2026-2027' },
        { id: 'sec-old', semester: '2nd Semester 2025-2026' },
      ])
      prisma.session.findMany.mockResolvedValue([])
      prisma.user.findMany.mockResolvedValue([])
      const { parseTerm } = jest.requireActual('@polycheck/shared')
      await service.findAll(teacherUser, undefined, parseTerm('1st Semester 2026-2027').key)
      const where = prisma.session.findMany.mock.calls[0][0]?.where
      expect(where.AND[1]).toEqual({ sectionId: { in: ['sec-now'] } })
    })

    it('student filters by enrolled sections', async () => {
      prisma.enrollment.findMany.mockResolvedValue([{ sectionId: 'sec-1' }, { sectionId: 'sec-2' }])
      prisma.session.findMany.mockResolvedValue([])
      prisma.user.findMany.mockResolvedValue([])
      await service.findAll(studentUser)
      const where = prisma.session.findMany.mock.calls[0][0]?.where
      expect(where.AND).toEqual([{ sectionId: { in: ['sec-1', 'sec-2'] } }, notArchived])
    })

    it('does not let an explicit section filter escape a student enrollment scope', async () => {
      prisma.enrollment.findMany.mockResolvedValue([{ sectionId: 'sec-1' }])
      prisma.session.findMany.mockResolvedValue([])
      prisma.user.findMany.mockResolvedValue([])

      await service.findAll(studentUser, 'sec-other')

      expect(prisma.session.findMany.mock.calls[0][0]?.where).toEqual({
        AND: [{ AND: [{ sectionId: { in: ['sec-1'] } }, { sectionId: 'sec-other' }] }, notArchived],
      })
    })

    it('passes sectionId filter when provided', async () => {
      prisma.session.findMany.mockResolvedValue([])
      prisma.user.findMany.mockResolvedValue([])
      await service.findAll(teacherUser, 'sec-9')
      const where = prisma.session.findMany.mock.calls[0][0]?.where
      expect(where.AND).toEqual([{ teacherId: 'teacher-1', sectionId: 'sec-9' }, notArchived])
    })

    it('offers pagination through the dedicated page method without changing the array contract', async () => {
      prisma.session.findMany.mockResolvedValue([makeSession()])
      prisma.session.count.mockResolvedValue(3)
      prisma.user.findMany.mockResolvedValue([{ id: 'teacher-1', teacherPublicKey: 'pk' }])

      const result = await service.findPage(adminUser, undefined, { limit: 1, offset: 1 })

      expect(prisma.session.findMany.mock.calls[0][0]).toEqual(expect.objectContaining({ take: 1, skip: 1 }))
      expect(result.data).toHaveLength(1)
      expect(result).toEqual(expect.objectContaining({ total: 3, limit: 1, offset: 1, hasMore: true }))
    })
  })

  describe('cancel', () => {
    const idle = (overrides: any = {}) => ({
      ...makeSession({ date: '2099-03-02', startTime: '09:00', endTime: '10:30', room: 'R-1', ...overrides }),
      section: { section: '3-1', course: 'BSIT' },
      _count: { attendanceRecords: 0, scanAttempts: 0, proofsOfClass: 0 },
    })
    const reason = { reason: 'Professor is at a seminar' }

    beforeEach(() => {
      prisma.$transaction.mockImplementation(async (callback: any) => callback(prisma))
      prisma.session.deleteMany.mockResolvedValue({ count: 1 })
      prisma.session.findUnique.mockResolvedValue(idle())
    })

    it('removes a class that has not started and writes everything about it to the audit log', async () => {
      await service.cancel('sess-1', reason, teacherUser)

      expect(prisma.session.deleteMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          id: 'sess-1',
          teacherId: 'teacher-1',
          isActive: false,
          endedAt: null,
          qrToken: null,
          attendanceRecords: { none: {} },
          scanAttempts: { none: {} },
          proofsOfClass: { none: {} },
        }),
      })
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'session.cancelled',
          actorId: 'teacher-1',
          entityId: 'sess-1',
          metadata: expect.objectContaining({
            section: 'BSIT 3-1',
            date: '2099-03-02',
            startTime: '09:00',
            endTime: '10:30',
            room: 'R-1',
            reason: 'Professor is at a seminar',
          }),
        }),
      })
    })

    it('tells every enrolled student why', async () => {
      const notifications = { notify: jest.fn().mockResolvedValue(undefined) }
      ;(service as any).notifications = notifications
      prisma.enrollment.findMany.mockResolvedValue([{ studentId: 'stu-1' }, { studentId: 'stu-2' }])

      await service.cancel('sess-1', reason, teacherUser)

      expect(notifications.notify).toHaveBeenCalledTimes(2)
      expect(notifications.notify).toHaveBeenCalledWith(
        'stu-2',
        expect.objectContaining({
          type: 'session_cancelled',
          body: expect.stringContaining('Professor is at a seminar'),
        }),
      )
    })

    it('still cancels when the students cannot be told', async () => {
      ;(service as any).notifications = { notify: jest.fn().mockRejectedValue(new Error('push down')) }
      prisma.enrollment.findMany.mockResolvedValue([{ studentId: 'stu-1' }])
      await expect(service.cancel('sess-1', reason, teacherUser)).resolves.toEqual({ id: 'sess-1', cancelled: true })
    })

    it.each([
      ['is running', { isActive: true }],
      ['has ended', { endedAt: new Date() }],
      ['already has a QR code', { qrToken: 'token' }],
      ['was started and closed', { autoEndAt: new Date() }],
    ])('refuses to cancel a class that %s', async (_label, overrides) => {
      prisma.session.findUnique.mockResolvedValue(idle(overrides))
      await expect(service.cancel('sess-1', reason, teacherUser)).rejects.toThrow(ConflictException)
      expect(prisma.session.deleteMany).not.toHaveBeenCalled()
      expect(prisma.auditLog.create).not.toHaveBeenCalled()
    })

    it.each([
      ['attendance', { attendanceRecords: 1, scanAttempts: 0, proofsOfClass: 0 }],
      ['a scan attempt', { attendanceRecords: 0, scanAttempts: 1, proofsOfClass: 0 }],
      ['a class photo', { attendanceRecords: 0, scanAttempts: 0, proofsOfClass: 1 }],
    ])('keeps a class that already has %s', async (_label, counts) => {
      prisma.session.findUnique.mockResolvedValue({ ...idle(), _count: counts })
      await expect(service.cancel('sess-1', reason, teacherUser)).rejects.toThrow(ConflictException)
      expect(prisma.session.deleteMany).not.toHaveBeenCalled()
    })

    it('refuses when the class started between the check and the delete', async () => {
      prisma.session.deleteMany.mockResolvedValue({ count: 0 })
      await expect(service.cancel('sess-1', reason, teacherUser)).rejects.toThrow(ConflictException)
      expect(prisma.auditLog.create).not.toHaveBeenCalled()
    })

    it('does not cancel when the audit entry cannot be written', async () => {
      prisma.auditLog.create.mockRejectedValueOnce(new Error('audit table down'))
      await expect(service.cancel('sess-1', reason, teacherUser)).rejects.toThrow('audit table down')
    })

    it('is only for the class’s own professor', async () => {
      prisma.session.findUnique.mockResolvedValue(idle({ teacherId: 'someone-else' }))
      await expect(service.cancel('sess-1', reason, teacherUser)).rejects.toThrow(ForbiddenException)
      await expect(service.cancel('sess-1', reason, adminUser)).rejects.toThrow(ForbiddenException)
      expect(prisma.session.deleteMany).not.toHaveBeenCalled()
    })

    it('says so when the class does not exist', async () => {
      prisma.session.findUnique.mockResolvedValue(null)
      await expect(service.cancel('sess-9', reason, teacherUser)).rejects.toThrow(NotFoundException)
    })
  })

  describe('reschedule', () => {
    const upcoming = (overrides: any = {}) => ({
      ...makeSession({ date: '2099-03-02', startTime: '09:00', endTime: '10:30', room: 'R-1', ...overrides }),
      _count: { attendanceRecords: 0 },
    })
    const move = { date: '2099-03-05', startTime: '13:00', endTime: '14:30' }

    beforeEach(() => {
      prisma.$transaction.mockImplementation(async (callback: any) => callback(prisma))
      prisma.session.updateMany.mockResolvedValue({ count: 1 })
      prisma.session.findUniqueOrThrow.mockResolvedValue(makeSession({ isRescheduled: true }))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
    })

    it('moves a class that has not started and keeps where it came from', async () => {
      prisma.session.findUnique.mockResolvedValue(upcoming())
      await service.reschedule('sess-1', move, teacherUser)
      expect(prisma.session.updateMany.mock.calls[0][0].data).toEqual({
        ...move,
        room: 'R-1',
        roomId: null,
        isRescheduled: true,
        rescheduledFromDate: '2099-03-02',
        originalScheduleTime: '09:00 - 10:30',
        originalRoom: 'R-1',
      })
      expect(realtime.emitSessionState).toHaveBeenCalledWith(expect.anything(), 'rescheduled')
    })

    it('writes where the class was and where it went to the audit log, and tells the students', async () => {
      const notifications = { notify: jest.fn().mockResolvedValue(undefined) }
      ;(service as any).notifications = notifications
      prisma.enrollment.findMany.mockResolvedValue([{ studentId: 'stu-1' }, { studentId: 'stu-2' }])
      prisma.session.findUnique.mockResolvedValue(upcoming())

      await service.reschedule('sess-1', move, teacherUser)

      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'session.rescheduled',
          actorId: 'teacher-1',
          entityId: 'sess-1',
          metadata: expect.objectContaining({
            from: expect.objectContaining({ date: '2099-03-02', startTime: '09:00', endTime: '10:30', room: 'R-1' }),
            to: expect.objectContaining({ date: '2099-03-05', startTime: '13:00', endTime: '14:30' }),
          }),
        }),
      })
      expect(notifications.notify).toHaveBeenCalledTimes(2)
      expect(notifications.notify).toHaveBeenCalledWith(
        'stu-1',
        expect.objectContaining({ type: 'session_rescheduled', link: '/student/schedule' }),
      )
    })

    it('does not move a class when its audit entry cannot be written', async () => {
      prisma.session.findUnique.mockResolvedValue(upcoming())
      prisma.auditLog.create.mockRejectedValueOnce(new Error('audit table down'))
      await expect(service.reschedule('sess-1', move, teacherUser)).rejects.toThrow('audit table down')
      expect(realtime.emitSessionState).not.toHaveBeenCalled()
    })

    it('remembers the first schedule when a class is moved twice', async () => {
      prisma.session.findUnique.mockResolvedValue(
        upcoming({
          date: '2099-03-05',
          isRescheduled: true,
          rescheduledFromDate: '2099-03-02',
          originalScheduleTime: '09:00 - 10:30',
          originalRoom: 'R-1',
        }),
      )
      await service.reschedule('sess-1', { ...move, date: '2099-03-09' }, teacherUser)
      expect(prisma.session.updateMany.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ rescheduledFromDate: '2099-03-02', originalScheduleTime: '09:00 - 10:30' }),
      )
    })

    it('drops the label when the class goes back to its first schedule', async () => {
      prisma.session.findUnique.mockResolvedValue(
        upcoming({
          date: '2099-03-05',
          startTime: '13:00',
          endTime: '14:30',
          isRescheduled: true,
          rescheduledFromDate: '2099-03-02',
          originalScheduleTime: '09:00 - 10:30',
          originalRoom: 'R-1',
        }),
      )
      await service.reschedule('sess-1', { date: '2099-03-02', startTime: '09:00', endTime: '10:30' }, teacherUser)
      expect(prisma.session.updateMany.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ isRescheduled: false, rescheduledFromDate: null, originalScheduleTime: null }),
      )
    })

    it.each([
      ['is running', { isActive: true }],
      ['has ended', { endedAt: new Date() }],
      ['already has a QR code', { qrToken: 'token' }],
    ])('refuses to move a class that %s', async (_label, overrides) => {
      prisma.session.findUnique.mockResolvedValue(upcoming(overrides))
      await expect(service.reschedule('sess-1', move, teacherUser)).rejects.toThrow(ConflictException)
      expect(prisma.session.updateMany).not.toHaveBeenCalled()
    })

    it('asks the room check inside the same transaction, and audits a confirmed shared room after the move', async () => {
      const overlaps = [{ date: '2099-03-03', startTime: '09:00', endTime: '10:30', teacherName: 'Prof. Other' }]
      roomsService.assertAvailable.mockResolvedValue({ id: 'room-1', code: 'R-1', overlaps })
      prisma.session.findUnique.mockResolvedValue(upcoming({ roomId: 'room-1' }))
      await service.reschedule('sess-1', { ...move, allowRoomOverlap: true }, teacherUser)
      // The room is checked inside the same transaction that moves the class.
      expect(roomsService.assertAvailable).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ excludeSessionId: 'sess-1', allowOverlap: true }),
      )
      expect(roomsService.auditOverlap).toHaveBeenCalledWith(
        teacherUser,
        expect.objectContaining({ id: 'room-1' }),
        overlaps,
        ['sess-1'],
      )
      // No reservation is written any more.
      expect(Object.keys(prisma.session.updateMany.mock.calls[0][0].data)).not.toContain('roomReserved')
    })

    it('refuses to move a class onto another class of the same section, never counting itself', async () => {
      prisma.session.findUnique.mockResolvedValue(upcoming())
      prisma.session.findMany.mockResolvedValue([{ startTime: '13:30', endTime: '15:00' }])
      await expect(service.reschedule('sess-1', move, teacherUser)).rejects.toMatchObject({
        response: { code: 'section_session_overlap' },
      })
      expect(prisma.session.updateMany).not.toHaveBeenCalled()
      expect(prisma.session.findMany.mock.calls[0][0].where).toMatchObject({ id: { not: 'sess-1' } })
    })

    it('writes no audit entry when nothing was shared', async () => {
      roomsService.assertAvailable.mockResolvedValue({ id: 'room-1', code: 'R-1' })
      prisma.session.findUnique.mockResolvedValue(upcoming({ roomId: 'room-1' }))
      await service.reschedule('sess-1', move, teacherUser)
      expect(roomsService.auditOverlap).not.toHaveBeenCalled()
    })

    it('refuses to move a class that already has attendance', async () => {
      prisma.session.findUnique.mockResolvedValue({ ...upcoming(), _count: { attendanceRecords: 3 } })
      await expect(service.reschedule('sess-1', move, teacherUser)).rejects.toThrow(ConflictException)
    })

    it('only lets the class professor move it', async () => {
      prisma.session.findUnique.mockResolvedValue(upcoming({ teacherId: 'someone-else' }))
      await expect(service.reschedule('sess-1', move, teacherUser)).rejects.toThrow(ForbiddenException)
    })

    it.each([
      ['a past date', { ...move, date: '2020-01-06' }, /past date/],
      ['an end before the start', { ...move, endTime: '12:00' }, /after start/],
      ['a class of five minutes', { ...move, endTime: '13:05' }, /at least 15 minutes/],
      ['no change at all', { date: '2099-03-02', startTime: '09:00', endTime: '10:30' }, /Change the date/],
    ])('refuses %s', async (_label, input, message) => {
      prisma.session.findUnique.mockResolvedValue(upcoming())
      await expect(service.reschedule('sess-1', input, teacherUser)).rejects.toThrow(message)
    })

    it('reports a class that started while it was being moved', async () => {
      prisma.session.findUnique.mockResolvedValue(upcoming())
      prisma.session.updateMany.mockResolvedValue({ count: 0 })
      await expect(service.reschedule('sess-1', move, teacherUser)).rejects.toThrow(/just started/)
    })
  })

  describe('findOne', () => {
    it('returns presented session for super_admin', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession())
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const result = await service.findOne('sess-1', adminUser)
      expect(result.teacherPublicKey).toBe('pk')
      expect(result.geofence?.radiusMeters).toBe(50)
    })

    it('throws NotFoundException when session missing', async () => {
      prisma.session.findUnique.mockResolvedValue(null)
      await expect(service.findOne('missing', adminUser)).rejects.toThrow(NotFoundException)
    })

    it('allows teacher who owns the session', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession({ teacherId: 'teacher-1' }))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const result = await service.findOne('sess-1', teacherUser)
      expect(result).toBeDefined()
    })

    it('forbids student not enrolled in section', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession())
      prisma.enrollment.findUnique.mockResolvedValue(null)
      await expect(service.findOne('sess-1', studentUser)).rejects.toThrow(ForbiddenException)
    })

    it('allows enrolled student', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession({ qrToken: 'secret-qr-token' }))
      prisma.enrollment.findUnique.mockResolvedValue({ id: 'enr-1' })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const result = await service.findOne('sess-1', studentUser)
      expect(result.id).toBe('sess-1')
      expect(result.qrToken).toBeUndefined()
    })
  })

  describe('create', () => {
    const dto: CreateSessionDto = {
      sectionId: 'sec-1',
      subjectName: 'CS 101',
      date: '2026-07-14',
      startTime: '10:00',
      endTime: '11:00',
      qrValidityMinutes: 10,
      gracePeriodMinutes: 5,
      geofence: { latitude: 14.6, longitude: 121.0, radiusMeters: 50 },
      room: 'R-1',
    }

    it('creates a session for teacher who owns the section', async () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        section: { findUnique: jest.fn().mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } }) },
        session: { create: jest.fn().mockResolvedValue(makeSession()) },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const result = await service.create(dto, teacherUser)
      const args = tx.session.create.mock.calls[0][0]?.data
      expect(args.teacherId).toBe('teacher-1')
      expect(args.geofenceLatitude).toBe(14.6)
      expect(args.geofenceRadiusMeters).toBe(50)
      expect(args.geofence).toBeUndefined()
      expect(realtime.emitSessionState).toHaveBeenCalled()
      expect(result.teacherPublicKey).toBe('pk')
    })

    it.each([
      ['away from campus', 2_000, 50, 'session.geofence_off_campus'],
      ['unusually wide', 40, 300, 'session.geofence_wide'],
      ['an ordinary classroom', 40, 50, null],
    ])('notes a class area that is %s', async (_case, distance, radius, action) => {
      const saved = makeSession({ geofenceLatitude: 14.6, geofenceLongitude: 121, geofenceRadiusMeters: radius })
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        section: { findUnique: jest.fn().mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } }) },
        session: { create: jest.fn().mockResolvedValue(saved) },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      jest.mocked(haversineDistance).mockReturnValueOnce(distance)

      await service.create(dto, teacherUser)

      if (action) {
        expect(prisma.auditLog.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            action,
            actorId: 'teacher-1',
            metadata: expect.objectContaining({ distanceMeters: distance, radiusMeters: radius }),
          }),
        })
      } else {
        expect(prisma.auditLog.create).not.toHaveBeenCalled()
      }
    })

    // "Use anyway" once reached the database as a column and failed every time. The mock accepts anything, so
    // this checks the saved keys against the real model.
    it('saves only real columns when the teacher confirms a busy room', async () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        section: { findUnique: jest.fn().mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } }) },
        session: { create: jest.fn().mockResolvedValue(makeSession()) },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })

      await service.create({ ...dto, roomId: 'room-1', allowRoomOverlap: true } as CreateSessionDto, teacherUser)

      const saved = Object.keys(tx.session.create.mock.calls[0][0].data)
      const columns: string[] = Object.values(Prisma.SessionScalarFieldEnum)
      expect(saved.filter((key) => !columns.includes(key))).toEqual([])
    })

    const creationTx = () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        section: { findUnique: jest.fn().mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } }) },
        session: { create: jest.fn().mockResolvedValue(makeSession()) },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      return tx
    }
    const online = { ...dto, mode: 'online' as const, geofence: undefined, room: undefined }

    it('passes the confirmation on and audits a confirmed shared room once the class is saved', async () => {
      const tx = creationTx()
      const overlaps = [{ date: '2026-07-13', startTime: '09:00', endTime: '10:30', teacherName: 'Prof. Other' }]
      roomsService.assertAvailable.mockResolvedValue({ id: 'room-1', code: 'R-1', overlaps })
      await service.create({ ...dto, roomId: 'room-1', allowRoomOverlap: true } as CreateSessionDto, teacherUser)
      expect(roomsService.assertAvailable).toHaveBeenCalledWith(tx, expect.objectContaining({ allowOverlap: true }))
      expect(roomsService.auditOverlap).toHaveBeenCalledWith(
        teacherUser,
        expect.objectContaining({ id: 'room-1' }),
        overlaps,
        expect.any(Array),
      )
    })

    it('does not audit a room nobody else was using, and never writes a reservation', async () => {
      const tx = creationTx()
      roomsService.assertAvailable.mockResolvedValue({ id: 'room-1', code: 'R-1' })
      await service.create({ ...dto, roomId: 'room-1', reserveRoom: true } as CreateSessionDto, teacherUser)
      expect(roomsService.auditOverlap).not.toHaveBeenCalled()
      expect(Object.keys(tx.session.create.mock.calls[0][0].data)).not.toContain('roomReserved')
    })

    it.each([
      ['starts inside it', '09:30', '11:00'],
      ['covers it', '08:00', '12:00'],
      ['is inside it', '09:15', '09:45'],
      ['ends inside it', '08:00', '09:30'],
    ])('refuses a class that %s of another class of the same section that day', async (_label, startTime, endTime) => {
      const tx = creationTx()
      prisma.session.findMany.mockResolvedValue([{ startTime: '09:00', endTime: '10:30' }])
      await expect(
        service.create({ ...dto, startTime, endTime } as CreateSessionDto, teacherUser),
      ).rejects.toMatchObject({
        response: { code: 'section_session_overlap' },
      })
      expect(tx.session.create).not.toHaveBeenCalled()
      expect(prisma.session.findMany.mock.calls[0][0].where).toMatchObject({ sectionId: dto.sectionId, date: dto.date })
    })

    it('allows a class that starts as the other one ends', async () => {
      const tx = creationTx()
      prisma.session.findMany.mockResolvedValue([{ startTime: '09:00', endTime: '10:30' }])
      await service.create({ ...dto, startTime: '10:30', endTime: '12:00' } as CreateSessionDto, teacherUser)
      expect(tx.session.create).toHaveBeenCalledTimes(1)
    })

    it('saves an online meeting and names the platform from its link', async () => {
      const tx = creationTx()
      await service.create({ ...online, meetingLink: ' https://meet.google.com/abc-defg-hij ' }, teacherUser)
      expect(tx.session.create.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          meetingLink: 'https://meet.google.com/abc-defg-hij',
          onlinePlatform: 'Google Meet',
        }),
      )
    })

    it.each([
      ['a meeting link on a face-to-face class', { ...dto, meetingLink: 'https://zoom.us/j/1' }, /no meeting link/],
      ['a link that is not a web address', { ...online, meetingLink: 'javascript:alert(1)' }, /https/],
    ])('refuses %s before writing anything', async (_label, input, message) => {
      await expect(service.create(input as CreateSessionDto, teacherUser)).rejects.toThrow(message)
      expect(prisma.$transaction).not.toHaveBeenCalled()
    })

    it('forbids teacher who does not own the section', async () => {
      const tx = {
        section: {
          findUnique: jest.fn().mockResolvedValue({ teacherId: 'teacher-other', subject: { name: 'CS 101' } }),
        },
        session: { create: jest.fn() },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      await expect(service.create(dto, teacherUser)).rejects.toThrow(ForbiddenException)
      expect(tx.session.create).not.toHaveBeenCalled()
    })

    it('rejects impossible calendar dates before writing a session', async () => {
      await expect(service.create({ ...dto, date: '2026-02-30' }, teacherUser)).rejects.toThrow(BadRequestException)
      expect(prisma.section.findUnique).not.toHaveBeenCalled()
      expect(prisma.$transaction).not.toHaveBeenCalled()
    })

    it('throws NotFoundException when section does not exist', async () => {
      const tx = { section: { findUnique: jest.fn().mockResolvedValue(null) } }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      await expect(service.create(dto, teacherUser)).rejects.toThrow(NotFoundException)
    })

    const presidentTx = (permission: object, used = 1) => ({
      $executeRaw: jest.fn().mockResolvedValue(0),
      section: { findUnique: jest.fn().mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } }) },
      enrollment: { findUnique: jest.fn().mockResolvedValue({ id: 'enrollment-1' }) },
      sectionRole: { findUnique: jest.fn().mockResolvedValue({ id: 'role-1' }) },
      sessionPermission: {
        findFirst: jest.fn().mockResolvedValue(permission),
        updateMany: jest.fn().mockResolvedValue({ count: used }),
      },
      session: {
        create: jest.fn().mockResolvedValue(makeSession()),
        update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...makeSession(), ...data })),
      },
    })

    it('allows student with president role and active session permission', async () => {
      const tx = presidentTx({ id: 'perm-1', sessionLimit: 2, sessionsUsed: 1 })
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const result = await service.create(dto, studentUser)
      expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.enrollment.findUnique.mock.invocationCallOrder[0],
      )
      expect(tx.session.create.mock.calls[0][0]?.data.teacherId).toBe('teacher-1')
      // One of the allowed sessions is taken, and only while some are left.
      expect(tx.sessionPermission.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'perm-1', sessionsUsed: { lt: 2 } }),
          data: { sessionsUsed: { increment: 1 } },
        }),
      )
      expect(tx.session.update.mock.calls[0][0].data).toEqual({
        hostStudentId: studentUser.id,
        hostPublicKey: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      })
      // Until the president starts it, the professor's key is still the one in use.
      expect(result.teacherPublicKey).toBe('pk')
      expect(result.hostStudentId).toBe(studentUser.id)
    })

    it('rejects the creation when every allowed session was used', async () => {
      const tx = presidentTx({ id: 'perm-1', sessionLimit: 2, sessionsUsed: 2 })
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      await expect(service.create(dto, studentUser)).rejects.toThrow('used all the sessions')
      expect(tx.session.create).not.toHaveBeenCalled()
    })

    it('rejects the creation when another request took the last session', async () => {
      const tx = presidentTx({ id: 'perm-1', sessionLimit: 1, sessionsUsed: 0 }, 0)
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      await expect(service.create(dto, studentUser)).rejects.toThrow('active president session permission')
    })

    it('does not let a president create an online session', async () => {
      await expect(service.create({ ...dto, mode: 'online', geofence: undefined }, studentUser)).rejects.toThrow(
        'only create in-person sessions',
      )
      expect(prisma.$transaction).not.toHaveBeenCalled()
    })

    it('forbids student without president role or permission', async () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        section: { findUnique: jest.fn().mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } }) },
        enrollment: { findUnique: jest.fn().mockResolvedValue({ id: 'enrollment-1' }) },
        sectionRole: { findUnique: jest.fn().mockResolvedValue(null) },
        sessionPermission: { findFirst: jest.fn().mockResolvedValue(null) },
        session: { create: jest.fn() },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      await expect(service.create(dto, studentUser)).rejects.toThrow(ForbiddenException)
      expect(tx.session.create).not.toHaveBeenCalled()
    })

    it('forbids student with role but inactive permission', async () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        section: { findUnique: jest.fn().mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } }) },
        enrollment: { findUnique: jest.fn().mockResolvedValue({ id: 'enrollment-1' }) },
        sectionRole: { findUnique: jest.fn().mockResolvedValue({ id: 'role-1' }) },
        sessionPermission: { findFirst: jest.fn().mockResolvedValue(null) },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      await expect(service.create(dto, studentUser)).rejects.toThrow(ForbiddenException)
    })

    it('forbids a removed student even when stale president role and permission rows remain', async () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(0),
        section: { findUnique: jest.fn().mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } }) },
        enrollment: { findUnique: jest.fn().mockResolvedValue(null) },
        sectionRole: { findUnique: jest.fn().mockResolvedValue({ id: 'stale-role' }) },
        sessionPermission: { findFirst: jest.fn().mockResolvedValue({ id: 'stale-permission' }) },
        session: { create: jest.fn() },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      await expect(service.create(dto, studentUser)).rejects.toThrow('must be enrolled')
      expect(tx.session.create).not.toHaveBeenCalled()
    })
  })

  describe('activate', () => {
    const dto: ActivateSessionDto = { validityMinutes: 10, token: 'a'.repeat(80) }
    const issuedAt = Date.now() - 1000

    it('throws NotFoundException when session missing', async () => {
      prisma.session.findUnique.mockResolvedValue(null)
      await expect(service.activate('missing', dto, teacherUser)).rejects.toThrow(NotFoundException)
    })

    it('rejects activation timing above the hardened caps without changing persisted session values', async () => {
      await expect(service.activate('sess-1', { ...dto, validityMinutes: 16 }, teacherUser)).rejects.toThrow(
        BadRequestException,
      )
      await expect(service.activate('sess-1', { ...dto, gracePeriodMinutes: 61 }, teacherUser)).rejects.toThrow(
        BadRequestException,
      )
      expect(prisma.session.findUnique).not.toHaveBeenCalled()
    })

    it('forbids teacher who does not own the section', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession())
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-other', subject: { name: 'CS 101' } })
      await expect(service.activate('sess-1', dto, teacherUser)).rejects.toThrow(ForbiddenException)
    })

    it('throws BadRequest when teacher has no signing key', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession())
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: null })
      await expect(service.activate('sess-1', dto, teacherUser)).rejects.toThrow(BadRequestException)
    })

    it('throws BadRequest when token signature is invalid', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession())
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      mockedVerifyQRToken.mockReturnValue(null)
      await expect(service.activate('sess-1', dto, teacherUser)).rejects.toThrow(BadRequestException)
    })

    it('throws BadRequest when token does not match session', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession())
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      mockedVerifyQRToken.mockReturnValue({
        version: 1,
        sessionId: 'sess-other',
        sectionId: 'sec-1',
        teacherId: 'teacher-1',
        issuedAt,
        validityMinutes: 10,
        gracePeriodMinutes: 5,
        teacherName: '',
      } as any)
      await expect(service.activate('sess-1', dto, teacherUser)).rejects.toThrow(BadRequestException)
    })

    it('throws BadRequest when validity minutes mismatch', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession())
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      mockedVerifyQRToken.mockReturnValue({
        version: 1,
        sessionId: 'sess-1',
        sectionId: 'sec-1',
        teacherId: 'teacher-1',
        issuedAt,
        validityMinutes: 99,
        gracePeriodMinutes: 5,
        teacherName: '',
      } as any)
      await expect(service.activate('sess-1', dto, teacherUser)).rejects.toThrow(BadRequestException)
    })

    it('materializes an expired signed offline activation as ended with an absent roster', async () => {
      const session = makeSession()
      prisma.session.findUnique.mockResolvedValue(session)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      mockedVerifyQRToken.mockReturnValue({
        version: 1,
        sessionId: 'sess-1',
        sectionId: 'sec-1',
        teacherId: 'teacher-1',
        issuedAt: Date.now() - 20 * 60_000,
        validityMinutes: 10,
        gracePeriodMinutes: 5,
        teacherName: '',
      } as any)
      const ended = { ...session, isActive: false, endedAt: new Date() }
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(ended),
        },
        enrollment: {
          findMany: jest
            .fn()
            .mockResolvedValue([{ studentId: 'stu-1', student: { fullName: 'Jane Doe', program: 'BSIT' } }]),
        },
        attendanceRecord: {
          createMany: jest.fn().mockResolvedValue({ count: 1 }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      }
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx))

      const result = await service.activate('sess-1', dto, teacherUser)

      expect(tx.session.updateMany.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ isActive: false, qrToken: null, endedAt: expect.any(Date) }),
      )
      expect(tx.attendanceRecord.createMany.mock.calls[0][0].data[0].status).toBe('absent')
      expect(tx.attendanceRecord.updateMany).toHaveBeenCalledWith({
        where: { sessionId: 'sess-1', status: 'pending' },
        data: { status: 'absent', manuallySet: false },
      })
      expect(realtime.emitSessionState).toHaveBeenCalledWith(ended, 'ended')
      expect(redis.delete).toHaveBeenCalledWith('active-session:sess-1')
      expect(redis.setJson).not.toHaveBeenCalled()
      expect(result.isActive).toBe(false)
    })

    it('activates session, seeds pending attendance records, caches, and emits state', async () => {
      const session = makeSession()
      const activated = { ...session, isActive: true, qrToken: dto.token }
      prisma.session.findUnique.mockResolvedValueOnce(session).mockResolvedValue(activated)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      mockedVerifyQRToken.mockReturnValue({
        version: 1,
        sessionId: 'sess-1',
        sectionId: 'sec-1',
        teacherId: 'teacher-1',
        issuedAt,
        validityMinutes: 10,
        gracePeriodMinutes: 5,
        teacherName: '',
      } as any)

      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(activated),
        },
        enrollment: {
          findMany: jest.fn().mockResolvedValue([
            {
              studentId: 'stu-1',
              student: { fullName: 'Jane Doe', program: 'BSIT' },
            },
          ]),
        },
        attendanceRecord: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      }
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx))

      const result = await service.activate('sess-1', dto, teacherUser)
      expect(tx.session.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'sess-1', isActive: false, endedAt: null, qrToken: null } }),
      )
      expect(tx.attendanceRecord.createMany).toHaveBeenCalled()
      const createArgs = tx.attendanceRecord.createMany.mock.calls[0][0]?.data
      expect(createArgs[0].status).toBe('pending')
      expect(realtime.emitSessionState).toHaveBeenCalledWith(expect.anything(), 'activated')
      expect(redis.setJson).toHaveBeenCalled()
      expect(result.teacherPublicKey).toBe('pk')
    })

    it('returns a server-verifiable QR after a professor activates with offline proof enabled', async () => {
      const previousSecret = process.env.ATTENDANCE_QR_SIGNING_SECRET
      process.env.ATTENDANCE_QR_SIGNING_SECRET = 'test-issuer-secret-for-activation-proof'
      try {
        const session = makeSession()
        const payload = validPayload({ issuedAt })
        const teacher = createSigningKeyPair()
        const token = signQRToken(payload, teacher.secretKey)
        let persisted = session
        prisma.session.findUnique.mockImplementation(async () => persisted)
        prisma.session.updateMany.mockImplementation(async ({ data }: { data: object }) => {
          persisted = { ...persisted, ...data }
          return { count: 1 }
        })
        prisma.session.findUniqueOrThrow.mockImplementation(async () => persisted)
        prisma.$transaction.mockImplementation(async (callback: (tx: typeof prisma) => unknown) => callback(prisma))
        prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
        prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: teacher.publicKey, attendanceQrKeyVersion: 2 })
        prisma.enrollment.findMany.mockResolvedValue([])
        mockedVerifyQRToken.mockReturnValue(payload)

        const result = await service.activate('sess-1', { ...dto, token, offlineProof: true }, teacherUser)

        expect(mockedVerifyQRToken).toHaveBeenCalledWith(token, teacher.publicKey)
        expect(result.qrToken).toBe(persisted.qrToken)
        expect(result.qrToken).not.toBe(token)
        expect(verifyActivatedQrToken(result.qrToken!, result.qrIssuerPublicKey!)).toEqual({
          ...payload,
          allowCodeEntry: false,
        })
      } finally {
        if (previousSecret === undefined) delete process.env.ATTENDANCE_QR_SIGNING_SECRET
        else process.env.ATTENDANCE_QR_SIGNING_SECRET = previousSecret
      }
    })

    it('rejects a concurrent activation that loses the atomic claim', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession())
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      mockedVerifyQRToken.mockReturnValue({
        version: 1,
        sessionId: 'sess-1',
        sectionId: 'sec-1',
        teacherId: 'teacher-1',
        issuedAt,
        validityMinutes: 10,
        gracePeriodMinutes: 5,
        teacherName: '',
      } as any)
      const tx = {
        session: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), findUniqueOrThrow: jest.fn() },
        enrollment: { findMany: jest.fn() },
        attendanceRecord: { createMany: jest.fn() },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      await expect(service.activate('sess-1', dto, teacherUser)).rejects.toThrow(ConflictException)
      expect(tx.enrollment.findMany).not.toHaveBeenCalled()
      expect(realtime.emitSessionState).not.toHaveBeenCalled()
    })

    it('keeps an already-committed activation successful when the Redis cache write fails', async () => {
      prisma.session.findUnique.mockResolvedValueOnce(makeSession())
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      mockedVerifyQRToken.mockReturnValue({
        version: 1,
        sessionId: 'sess-1',
        sectionId: 'sec-1',
        teacherId: 'teacher-1',
        issuedAt,
        validityMinutes: 10,
        gracePeriodMinutes: 5,
        teacherName: '',
      } as any)
      const activated = { ...makeSession(), isActive: true, qrToken: dto.token }
      prisma.session.findUnique.mockResolvedValue(activated)
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(activated),
        },
        enrollment: { findMany: jest.fn().mockResolvedValue([]) },
        attendanceRecord: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      redis.setJson.mockRejectedValue(new Error('redis unavailable'))

      const result = await service.activate('sess-1', dto, teacherUser)
      expect(result.id).toBe('sess-1')
      expect(result.qrToken).toBe(dto.token)
    })

    it('publishes the current signing key to the cache when a rotation happened during activation', async () => {
      prisma.session.findUnique.mockResolvedValueOnce(makeSession())
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique
        .mockResolvedValueOnce({ teacherPublicKey: 'old-key' })
        .mockResolvedValueOnce({ teacherPublicKey: 'new-key' })
      mockedVerifyQRToken.mockReturnValue({
        version: 1,
        sessionId: 'sess-1',
        sectionId: 'sec-1',
        teacherId: 'teacher-1',
        issuedAt,
        validityMinutes: 10,
        gracePeriodMinutes: 5,
        teacherName: '',
      } as any)
      const activated = { ...makeSession(), isActive: true, qrToken: dto.token }
      prisma.session.findUnique.mockResolvedValue(activated)
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(activated),
        },
        enrollment: { findMany: jest.fn().mockResolvedValue([]) },
        attendanceRecord: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      await service.activate('sess-1', dto, teacherUser)
      expect(redis.setJson).toHaveBeenCalledWith(
        'active-session:sess-1',
        expect.objectContaining({ teacherPublicKey: 'new-key' }),
        expect.any(Number),
      )
    })

    it('does not publish active cache after a concurrent end commits', async () => {
      const initial = makeSession()
      const activated = makeSession({ isActive: true, qrToken: dto.token })
      const ended = makeSession({ isActive: false, endedAt: new Date(), qrToken: null })
      prisma.session.findUnique.mockResolvedValueOnce(initial).mockResolvedValue(ended)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      mockedVerifyQRToken.mockReturnValue({
        version: 1,
        sessionId: 'sess-1',
        sectionId: 'sec-1',
        teacherId: 'teacher-1',
        issuedAt,
        validityMinutes: 10,
        gracePeriodMinutes: 5,
        teacherName: '',
      } as any)
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(activated),
        },
        enrollment: { findMany: jest.fn().mockResolvedValue([]) },
        attendanceRecord: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      await service.activate('sess-1', dto, teacherUser)

      expect(redis.setJson).not.toHaveBeenCalledWith(
        'active-session:sess-1',
        expect.objectContaining({ isActive: true }),
        expect.any(Number),
      )
      expect(redis.delete).toHaveBeenCalledWith('active-session:sess-1')
    })

    it('skips the cache publish when a key rotation holds the rotation lock', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession())
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      mockedVerifyQRToken.mockReturnValue({
        version: 1,
        sessionId: 'sess-1',
        sectionId: 'sec-1',
        teacherId: 'teacher-1',
        issuedAt,
        validityMinutes: 10,
        gracePeriodMinutes: 5,
        teacherName: '',
      } as any)
      const activated = { ...makeSession(), isActive: true, qrToken: dto.token }
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(activated),
        },
        enrollment: { findMany: jest.fn().mockResolvedValue([]) },
        attendanceRecord: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      redis.acquireLock.mockResolvedValue(null)

      const result = await service.activate('sess-1', dto, teacherUser)
      expect(result.id).toBe('sess-1')
      expect(redis.setJson).not.toHaveBeenCalled()
    })

    it.each([
      ['an already active session', { isActive: true }],
      ['an ended session', { endedAt: new Date() }],
    ])('rejects reactivation of %s', async (_label, overrides) => {
      prisma.session.findUnique.mockResolvedValue(makeSession(overrides))
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })

      await expect(service.activate('sess-1', dto, teacherUser)).rejects.toThrow(ConflictException)
      expect(prisma.$transaction).not.toHaveBeenCalled()
    })
  })

  describe('activate — online checkpoints', () => {
    const PIN_HASH = 'p1$pbkdf2-sha256$10000$c2FsdA$aGFzaA'
    const onlineSession = (overrides: any = {}) =>
      makeSession({
        mode: 'online',
        qrToken: null,
        qrTokenExpiresAt: null,
        qrGeneratedAt: null,
        startQrValiditySeconds: 90,
        startGraceMinutes: 10,
        endQrValiditySeconds: 90,
        endGraceMinutes: 0,
        geofenceLatitude: null,
        geofenceLongitude: null,
        geofenceRadiusMeters: null,
        ...overrides,
      })
    const onlinePayload = (overrides: any = {}) => ({
      version: 1,
      sessionId: 'sess-1',
      sectionId: 'sec-1',
      teacherId: 'teacher-1',
      teacherName: 'T',
      issuedAt: Date.now() - 1_000,
      validityMinutes: 2,
      gracePeriodMinutes: 10,
      mode: 'online',
      checkpoint: 'start',
      pinRequired: true,
      pinHash: PIN_HASH,
      validitySeconds: 90,
      ...overrides,
    })
    const onlineDto: ActivateSessionDto = {
      checkpoint: 'start',
      validitySeconds: 90,
      token: 'a'.repeat(80),
    }

    beforeEach(() => {
      mockedDecodePinHash.mockReturnValue({ iterations: 10_000, salt: new Uint8Array(16), digest: new Uint8Array(32) })
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
    })

    it('arms the start checkpoint, seeds a zero-GPS roster, and stores the signed PIN hash', async () => {
      const session = onlineSession()
      prisma.session.findUnique.mockResolvedValue(session)
      mockedVerifyQRToken.mockReturnValue(onlinePayload() as never)
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({ ...session, isActive: true, startQrToken: 'token' }),
        },
        enrollment: {
          findMany: jest
            .fn()
            .mockResolvedValue([{ studentId: 'stu-1', student: { fullName: 'Jane', program: 'BSIT' } }]),
        },
        attendanceRecord: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      const result = await service.activate('sess-1', onlineDto, teacherUser)

      expect(result.isActive).toBe(true)
      const claim = tx.session.updateMany.mock.calls[0][0]
      expect(claim.where).toEqual({
        id: 'sess-1',
        mode: 'online',
        isActive: false,
        endedAt: null,
        startQrToken: null,
      })
      expect(claim.data.startPinHash).toBe(PIN_HASH)
      expect(claim.data.startGraceMinutes).toBe(10)
      expect(claim.data.autoEndAt).toBeInstanceOf(Date)
      const seeded = tx.attendanceRecord.createMany.mock.calls[0][0].data[0]
      expect(seeded.latitude).toBeNull()
      expect(seeded.longitude).toBeNull()
      expect(seeded.status).toBe('pending')
    })

    it('refuses an expired start-of-class window without ending the session', async () => {
      const session = onlineSession()
      prisma.session.findUnique.mockResolvedValue(session)
      mockedVerifyQRToken.mockReturnValue(onlinePayload({ issuedAt: Date.now() - 10 * 60_000 }) as never)

      await expect(service.activate('sess-1', onlineDto, teacherUser)).rejects.toThrow(BadRequestException)
      expect(prisma.$transaction).not.toHaveBeenCalled()
    })

    it('refuses an end checkpoint before the start checkpoint is armed', async () => {
      prisma.session.findUnique.mockResolvedValue(onlineSession({ isActive: false }))
      mockedVerifyQRToken.mockReturnValue(
        onlinePayload({ checkpoint: 'end', pinRequired: false, pinHash: undefined, gracePeriodMinutes: 0 }) as never,
      )

      await expect(
        service.activate('sess-1', { checkpoint: 'end', validitySeconds: 90, token: 'a'.repeat(80) }, teacherUser),
      ).rejects.toThrow(ConflictException)
      expect(prisma.$transaction).not.toHaveBeenCalled()
    })

    it('arms the end checkpoint with zero grace and an expiry-based auto-end deadline', async () => {
      const session = onlineSession({ isActive: true, startQrToken: 'start-token' })
      prisma.session.findUnique.mockResolvedValue(session)
      mockedVerifyQRToken.mockReturnValue(
        onlinePayload({ checkpoint: 'end', pinRequired: false, pinHash: undefined, gracePeriodMinutes: 0 }) as never,
      )
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({ ...session, endQrToken: 'end-token' }),
        },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      await service.activate('sess-1', { checkpoint: 'end', validitySeconds: 90, token: 'a'.repeat(80) }, teacherUser)

      const claim = tx.session.updateMany.mock.calls[0][0]
      expect(claim.where).toEqual({
        id: 'sess-1',
        mode: 'online',
        isActive: true,
        endedAt: null,
        endQrToken: null,
      })
      expect(claim.data.endGraceMinutes).toBe(0)
      expect(claim.data.endPinHash).toBeNull()
      expect(claim.data.autoEndAt).toEqual(claim.data.endTokenExpiresAt)
    })

    it('refuses regeneration once the checkpoint window is closed', async () => {
      prisma.session.findUnique.mockResolvedValue(
        onlineSession({
          isActive: true,
          startQrToken: 'old-token',
          startTokenExpiresAt: new Date(Date.now() - 30 * 60_000),
          startQrGeneratedAt: new Date(Date.now() - 40 * 60_000),
        }),
      )
      mockedVerifyQRToken.mockReturnValue(onlinePayload() as never)

      await expect(service.activate('sess-1', { ...onlineDto, regenerate: true }, teacherUser)).rejects.toThrow(
        'regenerate is no longer possible',
      )
    })
  })

  describe('activate — teacher location gate (V4)', () => {
    function inPersonTxHarness() {
      const session = makeSession({ isActive: false })
      // First read: the activate() pre-gate lookup. Second read: the
      // post-activation cache publish re-check (must observe the active row).
      prisma.session.findUnique
        .mockResolvedValueOnce(session)
        .mockResolvedValueOnce({ ...session, isActive: true, qrToken: 't-token' })
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({ ...session, isActive: true }),
        },
        enrollment: { findMany: jest.fn().mockResolvedValue([]) },
        attendanceRecord: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      }
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx))
      mockedVerifyQRToken.mockReturnValue(validPayloadForSession())
      return { session, tx }
    }

    // In-person token shape: legacy payload (validityMinutes path), issued now.
    function validPayloadForSession(overrides: Record<string, unknown> = {}): any {
      return {
        sessionId: 'sess-1',
        sectionId: 'sec-1',
        teacherId: 'teacher-1',
        issuedAt: Date.now(),
        validityMinutes: 10,
        gracePeriodMinutes: 5,
        mode: undefined,
        checkpoint: undefined,
        pinRequired: false,
        ...overrides,
      }
    }

    it('plans the gate only for in-person activations: online arms never consult a location', async () => {
      const session = makeSession({ isActive: false, mode: 'online' })
      prisma.session.findUnique.mockResolvedValue(session)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const onlineTx: any = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({ ...session, isActive: true, startQrToken: 't-online-arm' }),
        },
        enrollment: { findMany: jest.fn().mockResolvedValue([]) },
        attendanceRecord: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      }
      prisma.$transaction.mockImplementation(async (cb: any) => cb(onlineTx))
      mockedDecodePinHash.mockReturnValue({ salt: 's', digest: 'd', iterations: 1, format: 'p1' } as never)
      mockedVerifyQRToken.mockReturnValue(
        validPayloadForSession({
          mode: 'online',
          checkpoint: 'start',
          validitySeconds: 120,
          gracePeriodMinutes: 5,
          pinRequired: false,
          pinHash: undefined,
        }),
      )

      await service.activate(
        'sess-1',
        {
          token: 't-online-arm',
          checkpoint: 'start',
          validitySeconds: 120,
          gracePeriodMinutes: 5,
          latitude: -50,
          longitude: -100,
        } as unknown as ActivateSessionDto,
        teacherUser,
      )

      // The gate is mode-gated: an off-campus coordinate never rejected the
      // online arm (RA 10173) and no audit row was ever written.
      expect(prisma.auditLog.create).not.toHaveBeenCalled()
    })

    it('activates silently when the teacher fix is inside the tolerance floor', async () => {
      inPersonTxHarness()
      mockedHaversineDistance.mockReturnValue(20)

      await service.activate(
        'sess-1',
        {
          token: 't-in-person-inside',
          validityMinutes: 10,
          gracePeriodMinutes: 5,
          latitude: 14.6,
          longitude: 121,
        } as unknown as ActivateSessionDto,
        teacherUser,
      )

      expect(prisma.auditLog.create).not.toHaveBeenCalled()
      expect(redis.setJson).toHaveBeenCalledWith(
        'active-session:sess-1',
        expect.objectContaining({ isActive: true }),
        expect.anything(),
      )
    })

    it('rejects an off-campus fix with a typed 409 before claiming the session', async () => {
      inPersonTxHarness()
      mockedHaversineDistance.mockReturnValue(50_000)

      const promise = service.activate(
        'sess-1',
        {
          token: 't-in-person-away',
          validityMinutes: 10,
          gracePeriodMinutes: 5,
          latitude: 14.0,
          longitude: 120.5,
        } as unknown as ActivateSessionDto,
        teacherUser,
      )
      await expect(promise).rejects.toThrow(ConflictException)
      const error = (await promise.catch((caught: { getResponse?: () => unknown }) => caught)) as {
        getResponse?: () => unknown
      }
      expect(error.getResponse?.()).toMatchObject({
        code: 'teacher_location_outside_geofence',
        distanceMeters: 50_000,
        allowedDistanceMeters: 150,
        canRequestOverride: true,
      })
      expect(prisma.session.updateMany).not.toHaveBeenCalled()
      expect(prisma.attendanceRecord.createMany).not.toHaveBeenCalled()
    })

    it('honors a confirmed override, activates, and writes an audit row (fail-open)', async () => {
      inPersonTxHarness()
      mockedHaversineDistance.mockReturnValue(50_000)

      await service.activate(
        'sess-1',
        {
          token: 't-in-person-override',
          validityMinutes: 10,
          gracePeriodMinutes: 5,
          latitude: 14.0,
          longitude: 120.5,
          overrideTeacherLocation: true,
        } as unknown as ActivateSessionDto,
        teacherUser,
      )

      expect(redis.setJson).toHaveBeenCalledWith(
        'active-session:sess-1',
        expect.objectContaining({ isActive: true }),
        expect.anything(),
      )
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorId: 'teacher-1',
          action: 'session.activation_override',
          entityType: 'session',
          entityId: 'sess-1',
          metadata: expect.objectContaining({
            distanceMeters: 50_000,
            allowedDistanceMeters: 150,
            override: true,
          }),
        }),
      })
    })

    it('still activates when the audit insert fails (fail-open audit policy)', async () => {
      inPersonTxHarness()
      mockedHaversineDistance.mockReturnValue(50_000)
      prisma.auditLog.create.mockRejectedValueOnce(new Error('audit table unavailable'))

      await service.activate(
        'sess-1',
        {
          token: 't-in-person-audit-fail',
          validityMinutes: 10,
          gracePeriodMinutes: 5,
          latitude: 14.0,
          longitude: 120.5,
          overrideTeacherLocation: true,
        } as unknown as ActivateSessionDto,
        teacherUser,
      )

      expect(redis.setJson).toHaveBeenCalledWith(
        'active-session:sess-1',
        expect.objectContaining({ isActive: true }),
        expect.anything(),
      )
    })

    it('uses max(geofence radius, tolerance) so large-radius rooms never false-flag', async () => {
      // radius 300 ⇒ allowed 300; a 200 m fix is inside.
      const session = makeSession({ isActive: false, geofenceRadiusMeters: 300 })
      prisma.session.findUnique
        .mockResolvedValueOnce(session)
        .mockResolvedValueOnce({ ...session, isActive: true, qrToken: 't-token' })
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({ ...session, isActive: true }),
        },
        enrollment: { findMany: jest.fn().mockResolvedValue([]) },
        attendanceRecord: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      }
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx))
      mockedVerifyQRToken.mockReturnValue(validPayloadForSession())
      mockedHaversineDistance.mockReturnValue(200)

      await service.activate(
        'sess-1',
        {
          token: 't-in-person-large-room',
          validityMinutes: 10,
          gracePeriodMinutes: 5,
          latitude: 14.6,
          longitude: 121,
        } as unknown as ActivateSessionDto,
        teacherUser,
      )

      expect(redis.setJson).toHaveBeenCalled()
      expect(prisma.auditLog.create).not.toHaveBeenCalled()
    })

    it('skips the gate entirely when the activation carries no coordinates', async () => {
      inPersonTxHarness()
      mockedHaversineDistance.mockReturnValue(50_000)

      await service.activate(
        'sess-1',
        {
          token: 't-in-person-nofix',
          validityMinutes: 10,
          gracePeriodMinutes: 5,
        } as unknown as ActivateSessionDto,
        teacherUser,
      )

      // Absent fix = unchanged behavior (offline activation path).
      expect(redis.setJson).toHaveBeenCalledWith(
        'active-session:sess-1',
        expect.objectContaining({ isActive: true }),
        expect.anything(),
      )
      expect(prisma.auditLog.create).not.toHaveBeenCalled()
    })
  })

  describe('end', () => {
    it('throws NotFoundException when session missing', async () => {
      prisma.session.findUnique.mockResolvedValue(null)
      await expect(service.end('missing', teacherUser)).rejects.toThrow(NotFoundException)
    })

    it('forbids teacher who does not own the section', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession())
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-other', subject: { name: 'CS 101' } })
      await expect(service.end('sess-1', teacherUser)).rejects.toThrow(ForbiddenException)
    })

    it('ends session, marks pending records absent, deletes redis cache', async () => {
      const session = makeSession({ isActive: true })
      prisma.session.findUnique.mockResolvedValue(session)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      const tx = {
        attendanceRecord: {
          findMany: jest
            .fn()
            .mockResolvedValue([{ studentId: 'stu-1' }, { studentId: 'stu-2' }, { studentId: 'stu-3' }]),
          updateMany: jest.fn().mockResolvedValue({ count: 3 }),
        },
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({ ...session, isActive: false, endedAt: new Date() }),
        },
      }
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })

      const result = await service.end('sess-1', teacherUser)
      expect(tx.attendanceRecord.updateMany.mock.calls[0][0]?.where).toEqual({
        sessionId: 'sess-1',
        status: 'pending',
      })
      expect(tx.attendanceRecord.updateMany.mock.calls[0][0]?.data.status).toBe('absent')
      expect(tx.session.updateMany.mock.calls[0][0]?.where).toEqual({ id: 'sess-1', isActive: true })
      expect(realtime.emitSessionState).toHaveBeenCalledWith(expect.anything(), 'ended')
      expect(redis.delete).toHaveBeenCalledWith('active-session:sess-1')
      expect(result.isActive).toBe(false)
    })

    it('resolves never-armed online ends to check-in credit instead of missed_checkout (V1)', async () => {
      const session = makeSession({ mode: 'online', isActive: true, startQrToken: 's-tok' })
      prisma.session.findUnique.mockResolvedValue(session)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      const ended = { ...session, isActive: false, endedAt: new Date() }
      const tx = {
        attendanceRecord: {
          findMany: jest.fn().mockResolvedValue([
            { studentId: 'stu-1', checkInToken: 't1', checkOutToken: null, checkInStatus: 'present' },
            { studentId: 'stu-2', checkInToken: null, checkOutToken: null, checkInStatus: null },
          ]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(ended),
        },
      }
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })

      await service.end('sess-1', teacherUser)

      const updates = tx.attendanceRecord.updateMany.mock.calls.map((call: any[]) => call[0])
      expect(updates).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            where: expect.objectContaining({ sessionId: 'sess-1', studentId: { in: ['stu-1'] } }),
            data: expect.objectContaining({ status: 'present' }),
          }),
          expect.objectContaining({
            where: expect.objectContaining({ sessionId: 'sess-1', studentId: { in: ['stu-2'] } }),
            data: expect.objectContaining({ status: 'absent' }),
          }),
        ]),
      )
      // The derived endArmed flag must survive into the resolver: present rows
      // keep the leg value even though the claim nulls the stored token.
      const present = updates.find((update: any) => update.data.status === 'present')
      expect(Object.keys(present.where)).not.toContain('checkOutToken')
      expect(updates.some((update: any) => update.data.notes === 'missed_checkout')).toBe(false)
    })

    it('marks a missed checkout absent when the teacher did arm the end checkpoint', async () => {
      const session = makeSession({ mode: 'online', isActive: true, endQrToken: 'e-tok', startQrToken: 's-tok' })
      prisma.session.findUnique.mockResolvedValue(session)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      const ended = { ...session, isActive: false, endedAt: new Date() }
      const tx = {
        attendanceRecord: {
          findMany: jest
            .fn()
            .mockResolvedValue([
              { studentId: 'stu-1', checkInToken: 't1', checkOutToken: null, checkInStatus: 'present' },
            ]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(ended),
        },
      }
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })

      await service.end('sess-1', teacherUser)

      expect(tx.attendanceRecord.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ studentId: { in: ['stu-1'] }, checkOutToken: null }),
          data: expect.objectContaining({ status: 'absent', notes: 'missed_checkout' }),
        }),
      )
    })

    it('throws ConflictException when session is not active (optimistic concurrency guard)', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession({ isActive: false }))
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      const tx = {
        attendanceRecord: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          findUniqueOrThrow: jest.fn(),
        },
      }
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx))
      await expect(service.end('sess-1', teacherUser)).rejects.toThrow(ConflictException)
      expect(redis.delete).not.toHaveBeenCalled()
    })

    it('republishes the ended state to the cache when the cache delete fails', async () => {
      const session = makeSession({ isActive: true })
      prisma.session.findUnique.mockResolvedValue(session)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      const ended = { ...session, isActive: false, endedAt: new Date() }
      const tx = {
        attendanceRecord: {
          findMany: jest.fn().mockResolvedValue([]),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(ended),
        },
      }
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      redis.delete.mockRejectedValueOnce(new Error('redis unavailable'))

      const result = await service.end('sess-1', teacherUser)
      expect(result.isActive).toBe(false)
      expect(redis.setJson).toHaveBeenCalledWith(
        'active-session:sess-1',
        expect.objectContaining({ isActive: false, qrToken: null }),
        300,
      )
    })

    it('republishes the ended state when the Redis wrapper reports disconnection', async () => {
      const session = makeSession({ isActive: true })
      prisma.session.findUnique.mockResolvedValue(session)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      const ended = { ...session, isActive: false, endedAt: new Date() }
      const tx = {
        attendanceRecord: {
          findMany: jest.fn().mockResolvedValue([]),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(ended),
        },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      redis.delete.mockResolvedValue(false)

      await service.end('sess-1', teacherUser)

      expect(redis.setJson).toHaveBeenCalledWith(
        'active-session:sess-1',
        expect.objectContaining({ isActive: false, qrToken: null }),
        300,
      )
    })

    it('notifies only students whose pending records are marked absent', async () => {
      const session = makeSession({ isActive: true })
      prisma.session.findUnique.mockResolvedValue(session)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      const ended = { ...session, isActive: false, endedAt: new Date() }
      const tx = {
        attendanceRecord: {
          findMany: jest.fn().mockResolvedValue([{ studentId: 'stu-1' }, { studentId: 'stu-2' }]),
          updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        },
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(ended),
        },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const notifications = { notifyAttendanceAbsent: jest.fn().mockResolvedValue(true) }
      const serviceWithNotifications = new SessionsService(
        prisma as never,
        realtime as never,
        redis as never,
        roomsService as never,
        notifications as never,
      )

      await serviceWithNotifications.end('sess-1', teacherUser)

      expect(tx.attendanceRecord.findMany).toHaveBeenCalledWith({
        where: { sessionId: 'sess-1', status: 'pending' },
        select: { studentId: true },
      })
      expect(notifications.notifyAttendanceAbsent).toHaveBeenCalledTimes(2)
      expect(notifications.notifyAttendanceAbsent).toHaveBeenCalledWith('stu-1', {
        sessionId: 'sess-1',
        subjectName: 'CS 101',
        date: '2026-07-14',
      })
    })
  })

  describe('autoEndExpiredSessions', () => {
    it('skips the tick when another replica owns the lock', async () => {
      redis.acquireLock.mockResolvedValue(null)

      await service.autoEndExpiredSessions()

      expect(prisma.session.findMany).not.toHaveBeenCalled()
      expect(redis.releaseLock).not.toHaveBeenCalled()
    })

    it('mutates attendance and emits side effects only after winning the observed session claim', async () => {
      const autoEndAt = new Date(Date.now() - 10 * 60_000)
      const session = makeSession({ isActive: true, autoEndAt })
      prisma.session.findMany.mockResolvedValue([session])
      const ended = { ...session, isActive: false, endedAt: new Date() }
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(ended),
        },
        attendanceRecord: {
          findMany: jest.fn().mockResolvedValue([{ studentId: 'stu-1' }, { studentId: 'stu-2' }]),
          updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      await service.autoEndExpiredSessions()

      expect(tx.session.updateMany.mock.calls[0][0].where).toEqual({
        id: 'sess-1',
        isActive: true,
        autoEndAt,
      })
      expect(tx.attendanceRecord.updateMany).toHaveBeenCalledTimes(1)
      expect(realtime.emitSessionState).toHaveBeenCalledWith(ended, 'ended')
      expect(redis.delete).toHaveBeenCalledWith('active-session:sess-1')
      expect(redis.releaseLock).toHaveBeenCalledWith('sessions:auto-end-expired', 'owner-token')
    })

    it('does not mutate attendance or emit side effects when the observed session claim loses a race', async () => {
      const autoEndAt = new Date(Date.now() - 10 * 60_000)
      prisma.session.findMany.mockResolvedValue([makeSession({ isActive: true, autoEndAt })])
      const tx = {
        session: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), findUniqueOrThrow: jest.fn() },
        attendanceRecord: {
          findMany: jest.fn().mockResolvedValue([]),
          updateMany: jest.fn(),
        },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      await service.autoEndExpiredSessions()

      expect(tx.attendanceRecord.updateMany).not.toHaveBeenCalled()
      expect(tx.session.findUniqueOrThrow).not.toHaveBeenCalled()
      expect(realtime.emitSessionState).not.toHaveBeenCalled()
      expect(redis.delete).not.toHaveBeenCalled()
    })

    it('notifies students auto-marked absent without ever touching excused records', async () => {
      const autoEndAt = new Date(Date.now() - 10 * 60_000)
      const session = makeSession({ isActive: true, autoEndAt })
      prisma.session.findMany.mockResolvedValue([session])
      const ended = { ...session, isActive: false, endedAt: new Date() }
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(ended),
        },
        attendanceRecord: {
          findMany: jest.fn().mockResolvedValue([{ studentId: 'stu-1' }]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))
      const notifications = { notifyAttendanceAbsent: jest.fn().mockResolvedValue(true) }
      const serviceWithNotifications = new SessionsService(
        prisma as never,
        realtime as never,
        redis as never,
        roomsService as never,
        notifications as never,
      )

      await serviceWithNotifications.autoEndExpiredSessions()

      expect(tx.attendanceRecord.updateMany).toHaveBeenCalledWith({
        where: { sessionId: 'sess-1', status: 'pending' },
        data: { status: 'absent', manuallySet: false },
      })
      expect(notifications.notifyAttendanceAbsent).toHaveBeenCalledWith('stu-1', {
        sessionId: 'sess-1',
        subjectName: 'CS 101',
        date: '2026-07-14',
      })
    })

    it('auto-end resolves an online class without an armed end checkpoint by check-in status (V1)', async () => {
      const autoEndAt = new Date(Date.now() - 10 * 60_000)
      const session = makeSession({ mode: 'online', isActive: true, autoEndAt, startQrToken: 's-tok' })
      prisma.session.findMany.mockResolvedValue([session])
      const ended = { ...session, isActive: false, endedAt: new Date() }
      const tx = {
        session: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue(ended),
        },
        attendanceRecord: {
          findMany: jest
            .fn()
            .mockResolvedValue([
              { studentId: 'stu-1', checkInToken: 't1', checkOutToken: null, checkInStatus: 'present' },
            ]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(tx))

      await service.autoEndExpiredSessions()

      // The start-arm auto-end deadline fired with Checkpoint 2 never opened:
      // the checked-in student keeps present (fixture endArmed=false path).
      expect(tx.attendanceRecord.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ sessionId: 'sess-1', studentId: { in: ['stu-1'] } }),
          data: expect.objectContaining({ status: 'present' }),
        }),
      )
    })
  })

  describe('F1 session:finale broadcast', () => {
    const finaleTx = (ended: unknown, students = 2) => ({
      session: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(ended),
      },
      attendanceRecord: {
        findMany: jest
          .fn()
          .mockResolvedValue(Array.from({ length: students }, (_, index) => ({ studentId: `stu-${index + 1}` }))),
        updateMany: jest.fn().mockResolvedValue({ count: students }),
      },
    })

    const makeEndMocks = (session: unknown, ended: unknown) => {
      prisma.session.findUnique.mockResolvedValue(session)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.$transaction.mockImplementation(async (callback: any) => callback(finaleTx(ended)))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
    }

    it('emits session:finale from end() with resolved counts and roster capacity', async () => {
      const session = makeSession({ isActive: true })
      const ended = { ...session, isActive: false, endedAt: new Date('2026-11-02T03:30:00.000Z') }
      makeEndMocks(session, ended)
      prisma.attendanceRecord.groupBy.mockResolvedValue([
        { status: 'present', _count: { _all: 2 } },
        { status: 'late', _count: { _all: 1 } },
        { status: 'absent', _count: { _all: 1 } },
        { status: 'excused', _count: { _all: 0 } },
        { status: 'incomplete', _count: { _all: 0 } },
      ])

      await service.end('sess-1', teacherUser)

      expect(realtime.emitSessionFinale).toHaveBeenCalledWith(
        { id: 'sess-1' },
        {
          sessionId: 'sess-1',
          endedAt: ended.endedAt.toISOString(),
          counts: { present: 2, late: 1, absent: 1, excused: 0, incomplete: 0, disputed: 0, pending: 0 },
          capacity: 4,
        },
      )
      expect(prisma.attendanceRecord.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ by: ['status'], where: { sessionId: 'sess-1' } }),
      )
      expect(prisma.enrollment.count).toHaveBeenCalledWith({ where: { sectionId: 'sec-1' } })
    })

    it('emits session:finale from the auto-end cron only when the claim wins', async () => {
      const autoEndAt = new Date(Date.now() - 10 * 60_000)
      const session = makeSession({ isActive: true, autoEndAt })
      const ended = { ...session, isActive: false, endedAt: new Date() }
      prisma.session.findMany.mockResolvedValue([session])
      prisma.$transaction.mockImplementation(async (callback: any) => callback(finaleTx(ended)))
      prisma.attendanceRecord.groupBy.mockResolvedValue([{ status: 'absent', _count: { _all: 2 } }])

      await service.autoEndExpiredSessions()

      expect(realtime.emitSessionFinale).toHaveBeenCalledWith(
        { id: 'sess-1' },
        expect.objectContaining({
          sessionId: 'sess-1',
          counts: { present: 0, late: 0, absent: 2, excused: 0, incomplete: 0, disputed: 0, pending: 0 },
          capacity: 4,
        }),
      )

      // A lost claim never broadcasts.
      realtime.emitSessionFinale.mockClear()
      prisma.attendanceRecord.groupBy.mockClear()
      const lostTx = {
        session: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), findUniqueOrThrow: jest.fn() },
        attendanceRecord: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
      }
      prisma.$transaction.mockImplementation(async (callback: any) => callback(lostTx))

      await service.autoEndExpiredSessions()

      expect(realtime.emitSessionFinale).not.toHaveBeenCalled()
    })

    it('does not fail the end() flow when the finale metrics read is unavailable', async () => {
      const session = makeSession({ isActive: true })
      const ended = { ...session, isActive: false, endedAt: new Date() }
      makeEndMocks(session, ended)
      prisma.attendanceRecord.groupBy.mockRejectedValue(new Error('db busy'))

      const result = await service.end('sess-1', teacherUser)

      expect(result.isActive).toBe(false)
      expect(realtime.emitSessionState).toHaveBeenCalledWith(ended, 'ended')
      expect(realtime.emitSessionFinale).not.toHaveBeenCalled()
    })
  })

  describe('createBulk', () => {
    const dto: CreateBulkSessionsDto = {
      sectionId: 'sec-1',
      subjectName: 'CS 101',
      startDate: '2026-07-13',
      endDate: '2026-07-15',
      daysOfWeek: ['Mon'],
      startTime: '10:00',
      endTime: '11:00',
      qrValidityMinutes: 10,
      gracePeriodMinutes: 5,
      geofence: { latitude: 14.6, longitude: 121.0, radiusMeters: 50 },
    }

    it('throws BadRequestException when end date precedes start date', async () => {
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      await expect(
        service.createBulk({ ...dto, startDate: '2026-07-15', endDate: '2026-07-13' }, teacherUser),
      ).rejects.toThrow(BadRequestException)
    })

    it('throws BadRequestException for impossible bulk calendar dates', async () => {
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      await expect(service.createBulk({ ...dto, startDate: '2026-02-30' }, teacherUser)).rejects.toThrow(
        BadRequestException,
      )
      expect(prisma.session.findMany).not.toHaveBeenCalled()
    })

    it('throws BadRequestException when date range exceeds 366 days', async () => {
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      await expect(
        service.createBulk(
          { ...dto, startDate: '2026-01-01', endDate: '2028-01-01', daysOfWeek: ['Mon'] },
          teacherUser,
        ),
      ).rejects.toThrow(BadRequestException)
    })

    it('throws BadRequestException when no dates match selected daysOfWeek', async () => {
      // 2026-07-13..2026-07-15 spans Mon–Wed; asking for Sun yields no dates
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.session.findMany.mockResolvedValue([])
      await expect(service.createBulk({ ...dto, daysOfWeek: ['Sun'] }, teacherUser)).rejects.toThrow(
        BadRequestException,
      )
    })

    it('throws ConflictException when sessions already exist on matching dates', async () => {
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.session.findMany.mockResolvedValue([{ date: '2026-07-13' }])
      await expect(service.createBulk(dto, teacherUser)).rejects.toThrow(ConflictException)
    })

    it('creates one session per matching date and emits state per session', async () => {
      // Range Sun–Tue contains exactly one Monday (2026-07-14)
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.session.findMany.mockResolvedValue([])
      const sessions = [makeSession({ id: 's1', date: '2026-07-14' })]
      prisma.$transaction.mockImplementation(async (callback: any) => callback(prisma))
      prisma.session.create.mockResolvedValueOnce(sessions[0])
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })

      const result = await service.createBulk(dto, teacherUser)
      expect(Array.isArray(result)).toBe(true)
      expect(result.length).toBe(1)
      expect(realtime.emitSessionState).toHaveBeenCalledTimes(1)
    })

    it('checks every meeting of a catalog room, then audits the ones that share it', async () => {
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.session.findMany.mockResolvedValue([])
      prisma.session.create.mockResolvedValue(makeSession())
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      prisma.$transaction.mockImplementation(async (callback: any) => callback(prisma))
      roomsService.resolve.mockResolvedValue({ id: 'room-1', code: 'R-1' })

      await service.createBulk({ ...dto, endDate: '2026-07-22', roomId: 'room-1' }, teacherUser)

      expect(roomsService.assertAllAvailable).toHaveBeenCalledWith(
        prisma,
        { id: 'room-1', code: 'R-1' },
        [
          { date: '2026-07-13', startTime: '10:00', endTime: '11:00' },
          { date: '2026-07-20', startTime: '10:00', endTime: '11:00' },
        ],
        'sec-1',
        undefined,
      )
      expect(prisma.session.create.mock.calls.map((call: any) => 'roomReserved' in call[0].data)).toEqual([
        false,
        false,
      ])
      expect(roomsService.auditOverlap).not.toHaveBeenCalled()
    })

    it('refuses a request whose own meetings overlap on the same day', async () => {
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      await expect(
        service.createBulk(
          {
            ...dto,
            endDate: '2026-07-22',
            slots: [
              { day: 'Mon', startTime: '09:00', endTime: '10:30' },
              { day: 'Mon', startTime: '10:00', endTime: '11:00' },
            ],
          } as never,
          teacherUser,
        ),
      ).rejects.toThrow(/overlap on 2026-07-13/)
      expect(prisma.session.create).not.toHaveBeenCalled()
    })

    it('audits the meetings a confirmed bulk request shares with another class', async () => {
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.session.findMany.mockResolvedValue([])
      prisma.session.create.mockResolvedValue(makeSession())
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      prisma.$transaction.mockImplementation(async (callback: any) => callback(prisma))
      roomsService.resolve.mockResolvedValue({ id: 'room-1', code: 'R-1' })
      const overlaps = [{ date: '2026-07-13', startTime: '10:00', endTime: '11:00', teacherName: 'Prof. Other' }]
      roomsService.assertAllAvailable.mockResolvedValue(overlaps)

      await service.createBulk({ ...dto, endDate: '2026-07-22', roomId: 'room-1', allowRoomOverlap: true }, teacherUser)

      expect(roomsService.assertAllAvailable.mock.calls[0][4]).toBe(true)
      expect(roomsService.auditOverlap).toHaveBeenCalledWith(
        teacherUser,
        { id: 'room-1', code: 'R-1' },
        overlaps,
        expect.any(Array),
      )
    })

    it('saves nothing when a meeting falls on a room that is not confirmed', async () => {
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
      prisma.session.findMany.mockResolvedValue([])
      prisma.$transaction.mockImplementation(async (callback: any) => callback(prisma))
      roomsService.resolve.mockResolvedValue({ id: 'room-1', code: 'R-1' })
      roomsService.assertAllAvailable.mockRejectedValue(new ConflictException({ code: 'room_conflict' }))

      await expect(service.createBulk({ ...dto, allowRoomOverlap: true }, teacherUser)).rejects.toThrow(
        ConflictException,
      )
      expect(prisma.session.create).not.toHaveBeenCalled()
    })

    it('forbids teacher who does not own the section', async () => {
      prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-other', subject: { name: 'CS 101' } })
      await expect(service.createBulk(dto, teacherUser)).rejects.toThrow(ForbiddenException)
    })

    describe('slot-aware bulk creation (SL2)', () => {
      // 2026-07-13 is a Monday; the week runs through Sunday 2026-07-19.
      const weekRange = { startDate: '2026-07-13', endDate: '2026-07-19' }

      function mockSuccessfulCreation() {
        prisma.section.findUnique.mockResolvedValue({ teacherId: 'teacher-1', subject: { name: 'CS 101' } })
        prisma.session.findMany.mockResolvedValue([])
        prisma.$transaction.mockImplementation(async (callback: any) => callback(prisma))
        prisma.session.create.mockImplementation(async ({ data }: any) => makeSession(data))
        prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      }

      it('sweeps each slot weekday with its own start/end times', async () => {
        mockSuccessfulCreation()

        const result = await service.createBulk(
          {
            sectionId: 'sec-1',
            subjectName: 'CS 101',
            ...weekRange,
            geofence: dto.geofence,
            slots: [
              { day: 'Mon', startTime: '08:00', endTime: '10:30' },
              { day: 'Wed', startTime: '09:00', endTime: '12:30' },
            ],
          },
          teacherUser,
        )

        expect(result).toHaveLength(2)
        expect(prisma.session.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ date: '2026-07-13', startTime: '08:00', endTime: '10:30' }),
        })
        expect(prisma.session.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ date: '2026-07-15', startTime: '09:00', endTime: '12:30' }),
        })
      })

      it('lets slots win over contradictory legacy fields', async () => {
        mockSuccessfulCreation()

        const result = await service.createBulk(
          {
            sectionId: 'sec-1',
            subjectName: 'CS 101',
            ...weekRange,
            geofence: dto.geofence,
            daysOfWeek: ['Tue'],
            startTime: '13:00',
            endTime: '14:00',
            slots: [{ day: 'Mon', startTime: '08:00', endTime: '10:30' }],
          },
          teacherUser,
        )

        expect(result).toHaveLength(1)
        expect(prisma.session.findMany).toHaveBeenCalledWith({
          where: { sectionId: 'sec-1', date: { in: ['2026-07-13'] } },
          select: { date: true },
        })
        expect(prisma.session.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ date: '2026-07-13', startTime: '08:00', endTime: '10:30' }),
        })
      })

      it('rejects a payload with neither slots nor the legacy fields', async () => {
        await expect(
          service.createBulk(
            {
              sectionId: 'sec-1',
              subjectName: 'CS 101',
              ...weekRange,
              geofence: dto.geofence,
            },
            teacherUser,
          ),
        ).rejects.toThrow('Provide either class slots or daysOfWeek with startTime and endTime')
        expect(prisma.section.findUnique).not.toHaveBeenCalled()
      })

      it('rejects a slot whose end time is not after its start time', async () => {
        await expect(
          service.createBulk(
            {
              sectionId: 'sec-1',
              subjectName: 'CS 101',
              ...weekRange,
              geofence: dto.geofence,
              slots: [{ day: 'Mon', startTime: '11:00', endTime: '10:00' }],
            },
            teacherUser,
          ),
        ).rejects.toThrow('End time must be after start time')
        expect(prisma.section.findUnique).not.toHaveBeenCalled()
      })

      it('deduplicates identical slot rows within the request', async () => {
        mockSuccessfulCreation()

        const result = await service.createBulk(
          {
            sectionId: 'sec-1',
            subjectName: 'CS 101',
            ...weekRange,
            geofence: dto.geofence,
            slots: [
              { day: 'Mon', startTime: '08:00', endTime: '10:30' },
              { day: 'Mon', startTime: '08:00', endTime: '10:30' },
            ],
          },
          teacherUser,
        )

        expect(result).toHaveLength(1)
        expect(prisma.session.create).toHaveBeenCalledTimes(1)
      })
    })
  })

  describe('what a class reply shows', () => {
    const meeting = {
      meetingLink: 'https://zoom.us/j/1',
      onlinePlatform: 'Zoom',
      activities: 'Quiz',
      teachingStrategy: 'Lecture',
    }

    it('gives an enrolled student the link of an online class, and nothing else typed for the forms', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession({ mode: 'online', ...meeting }))
      prisma.enrollment.findUnique.mockResolvedValue({ id: 'enr-1' })
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const result = (await service.findOne('sess-1', studentUser)) as unknown as Record<string, unknown>
      expect(result.meetingLink).toBe('https://zoom.us/j/1')
      expect(result.onlinePlatform).toBe('Zoom')
      expect(result).not.toHaveProperty('activities')
      expect(result).not.toHaveProperty('teachingStrategy')
    })

    it('never sends a link for a face-to-face class', async () => {
      prisma.session.findUnique.mockResolvedValue(makeSession({ mode: 'in_person', ...meeting }))
      prisma.user.findUnique.mockResolvedValue({ teacherPublicKey: 'pk' })
      const result = await service.findOne('sess-1', adminUser)
      expect(result).not.toHaveProperty('meetingLink')
      expect(result).not.toHaveProperty('onlinePlatform')
    })
  })
})
