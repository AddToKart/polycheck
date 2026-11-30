import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common'
import type { RequestUser } from '../auth/authenticated-principal'
import { assertProfessorsEditSchedules } from '../common/schedule-policy'
import { ClassSchedulesService } from './class-schedules.service'

const institution: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }
const department: RequestUser = { id: 'admin-2', role: 'super_admin', scope: 'department', department: 'CCIS' }
const professor: RequestUser = { id: 'prof-1', role: 'teacher' }

const request = {
  teacherId: 'prof-1',
  term: { schoolYear: '2026-2027', semester: '1st Semester' },
  rows: [
    {
      row: 10,
      subjectCode: 'NEW 101',
      subjectTitle: 'Brand New',
      courseSection: 'BSIT-SM 4-1',
      meetings: [{ day: 'Monday', startTime: '08:00', endTime: '10:00' }],
    },
  ],
}

function build() {
  const db = {
    $executeRaw: jest.fn(),
    user: { findFirst: jest.fn().mockResolvedValue({ id: 'prof-1', fullName: 'Prof. Sample', email: null }) },
    subject: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({ id: 'subject-new' }),
      updateMany: jest.fn(),
    },
    section: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
    room: { findMany: jest.fn().mockResolvedValue([]) },
    auditLog: { create: jest.fn() },
    institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
    scheduleDay: { deleteMany: jest.fn() },
    enrollment: { deleteMany: jest.fn() },
    sectionRole: { deleteMany: jest.fn() },
    sessionPermission: { deleteMany: jest.fn() },
    proofOfClass: { deleteMany: jest.fn() },
  }
  const prisma = { ...db, $transaction: jest.fn((work: (tx: typeof db) => unknown) => work(db)) }
  const settings = { getInteger: jest.fn().mockResolvedValue(14) }
  return { db, prisma, service: new ClassSchedulesService(prisma as never, settings as never) }
}

describe('ClassSchedulesService', () => {
  it('lets only the institution administrator preview and change schedules', async () => {
    const { service, db } = build()

    for (const user of [department, professor]) {
      await expect(service.preview(user, request)).rejects.toBeInstanceOf(ForbiddenException)
      await expect(service.save(user, { ...request, checksum: 'x' })).rejects.toBeInstanceOf(ForbiddenException)
      await expect(service.removeClass(user, 'section-1')).rejects.toBeInstanceOf(ForbiddenException)
    }
    await expect(service.professorSchedule(professor, 'prof-1')).rejects.toBeInstanceOf(ForbiddenException)
    expect(db.section.create).not.toHaveBeenCalled()
  })

  it('saves exactly what was previewed, under a lock for the term, and audits it', async () => {
    const { service, db } = build()
    const preview = await service.preview(institution, request)
    expect(db.section.create).not.toHaveBeenCalled()

    const result = await service.save(institution, { ...request, checksum: preview.checksum })

    expect(result).toEqual({ added: 1, changed: 0, unchanged: 0, newSubjects: 1 })
    expect(db.$executeRaw).toHaveBeenCalled()
    expect(db.subject.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ code: 'NEW 101', approvedById: 'admin-1' }) }),
    )
    const created = db.section.create.mock.calls[0][0].data
    expect(created).toMatchObject({
      subjectId: 'subject-new',
      teacherId: 'prof-1',
      course: 'BSIT',
      section: '4-1',
      semester: '1st Semester AY 2026-2027',
      room: '',
    })
    expect(created.enrollmentCode).toHaveLength(7)
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'schedule.saved', entityId: 'prof-1' }),
    })
  })

  it('saves nothing when something changed after the preview', async () => {
    const { service, db } = build()
    const preview = await service.preview(institution, request)
    db.subject.findMany.mockResolvedValue([{ id: 'subject-1', code: 'NEW 101', name: 'Brand New', approvedAt: null }])

    await expect(service.save(institution, { ...request, checksum: preview.checksum })).rejects.toBeInstanceOf(
      ConflictException,
    )
    expect(db.section.create).not.toHaveBeenCalled()
  })

  it('saves nothing while any row is blocked', async () => {
    const { service, db } = build()
    const broken = { ...request, rows: [{ ...request.rows[0], courseSection: 'nonsense' }] }
    const preview = await service.preview(institution, broken)

    await expect(service.save(institution, { ...broken, checksum: preview.checksum })).rejects.toBeInstanceOf(
      BadRequestException,
    )
    expect(db.section.create).not.toHaveBeenCalled()
  })

  it('keeps a class that has meetings on record', async () => {
    const { service, db } = build()
    db.section.findFirst.mockResolvedValue({
      id: 'section-1',
      subject: { code: 'A 1', name: 'A' },
      teacher: { fullName: 'Prof. Sample' },
      schedule: [],
      section: '1-1',
      teacherId: 'prof-1',
      _count: { sessions: 3, attendanceRecords: 0 },
    })

    await expect(service.removeClass(institution, 'section-1')).rejects.toThrow(/cannot be removed/)
    expect(db.section.delete).not.toHaveBeenCalled()
  })
})

describe('assertProfessorsEditSchedules', () => {
  const prisma = (value: string | null) =>
    ({ institutionSetting: { findUnique: jest.fn().mockResolvedValue(value === null ? null : { value }) } }) as never

  it('refuses professors only while the office manages schedules', async () => {
    await expect(assertProfessorsEditSchedules(prisma('true'), 'teacher')).rejects.toMatchObject({
      response: { code: 'schedules_managed_by_admin' },
    })
    await expect(assertProfessorsEditSchedules(prisma('false'), 'teacher')).resolves.toBeUndefined()
    await expect(assertProfessorsEditSchedules(prisma(null), 'teacher')).resolves.toBeUndefined()
    await expect(assertProfessorsEditSchedules(prisma('true'), 'super_admin')).resolves.toBeUndefined()
  })
})
