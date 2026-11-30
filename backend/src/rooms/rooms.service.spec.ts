import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common'
import { RoomsService } from './rooms.service'
import type { RequestUser } from '../auth/authenticated-principal'

const teacher: RequestUser = { id: 'teacher-1', role: 'teacher' }
const institutionAdmin: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }
const departmentAdmin: RequestUser = { id: 'admin-2', role: 'super_admin', scope: 'department', department: 'CCIS' }

function room(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'room-1',
    code: 'CCIS Lab 3',
    name: 'CCIS Lab 3',
    building: null,
    capacity: null,
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  }
}

/** A session occupying room-1 on `date` from `start` to `end`. */
function occupant(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'sess-other',
    date: '2099-03-02',
    startTime: '09:00',
    endTime: '10:30',
    isActive: false,
    endedAt: null,
    roomId: 'room-1',
    room: 'CCIS Lab 3',
    sectionId: 'sec-2',
    section: {
      section: 'B',
      course: 'BSIT',
      teacher: { fullName: 'Prof. Other' },
      subject: { name: 'Software Engineering' },
    },
    ...overrides,
  }
}

function build(overrides: Record<string, unknown> = {}) {
  const prisma = {
    room: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    session: { findMany: jest.fn().mockResolvedValue([]) },
    section: {
      groupBy: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    scheduleDay: { count: jest.fn().mockResolvedValue(0), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }) },
    $transaction: jest.fn(),
    ...overrides,
  }
  prisma.$transaction.mockImplementation(async (work: unknown) =>
    typeof work === 'function' ? (work as (tx: typeof prisma) => unknown)(prisma) : Promise.all(work as unknown[]),
  )
  const service = new RoomsService(prisma as never)
  return { service, prisma }
}

describe('RoomsService — catalog CRUD', () => {
  it('teachers cannot manage the catalog', async () => {
    const { service } = build()
    await expect(service.create({ code: 'R1' } as never, teacher)).rejects.toThrow(ForbiddenException)
    await expect(service.update('room-1', {} as never, teacher)).rejects.toThrow(ForbiddenException)
    await expect(service.remove('room-1', teacher)).rejects.toThrow(ForbiddenException)
  })

  it('department-scoped admins cannot manage the catalog', async () => {
    const { service } = build()
    await expect(service.create({ code: 'R1' } as never, departmentAdmin)).rejects.toThrow(ForbiddenException)
  })

  it('the institution admin creates a room with a trimmed code', async () => {
    const { service, prisma } = build()
    prisma.room.create.mockResolvedValue(room())
    const created = await service.create({ code: '  R2  ', name: 'Room 2' } as never, institutionAdmin)
    expect(prisma.room.create).toHaveBeenCalledWith({ data: { code: 'R2', name: 'Room 2' } })
    expect(created.code).toBe('CCIS Lab 3')
  })

  it('a duplicate code (case-insensitive) is a conflict', async () => {
    const { service, prisma } = build()
    prisma.room.findFirst.mockResolvedValue({ id: 'room-9' })
    await expect(service.create({ code: 'ccis lab 3' } as never, institutionAdmin)).rejects.toThrow(ConflictException)
  })

  it('renaming to an existing code is a conflict; renaming to itself is fine', async () => {
    const { service, prisma } = build()
    prisma.room.findUnique.mockResolvedValue(room())
    prisma.room.update.mockResolvedValue(room())
    prisma.room.findFirst.mockResolvedValue({ id: 'room-9' })
    await expect(service.update('room-1', { code: 'Other' } as never, institutionAdmin)).rejects.toThrow(ConflictException)
    prisma.room.findFirst.mockResolvedValue(null)
    await service.update('room-1', { code: 'CCIS Lab 3' } as never, institutionAdmin)
  })

  it('renaming a room updates sections, schedules and classes not yet held', async () => {
    const sessions = { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() }
    const { service, prisma } = build({ session: sessions })
    prisma.room.findUnique.mockResolvedValue(room())
    prisma.room.update.mockResolvedValue(room())
    prisma.room.findFirst.mockResolvedValue(null)

    await service.update('room-1', { code: '  New   Lab ' } as never, institutionAdmin)

    const renamed = { where: { roomId: 'room-1' }, data: { room: 'New Lab' } }
    expect(prisma.section.updateMany).toHaveBeenCalledWith(renamed)
    expect(prisma.scheduleDay.updateMany).toHaveBeenCalledWith(renamed)
    // Classes already held keep the room they were taught in.
    expect(sessions.updateMany).toHaveBeenCalledWith({
      where: {
        roomId: 'room-1',
        isActive: false,
        endedAt: null,
        qrToken: null,
        startQrToken: null,
        endQrToken: null,
        attendanceRecords: { none: {} },
      },
      data: { room: 'New Lab' },
    })
  })

  // Neither app sends nulls, but a request that did used to end in a server error.
  it('treats null fields as unchanged', async () => {
    const { service, prisma } = build()
    prisma.room.findUnique.mockResolvedValue(room())
    prisma.room.update.mockResolvedValue(room())

    await service.update(
      'room-1',
      { code: null, name: null, building: null, isActive: false } as never,
      institutionAdmin,
    )

    expect(prisma.room.update).toHaveBeenCalledWith({ where: { id: 'room-1' }, data: { isActive: false } })
  })

  it('an empty name or building, or a null capacity, clears it', async () => {
    const { service, prisma } = build()
    prisma.room.findUnique.mockResolvedValue(room())
    prisma.room.update.mockResolvedValue(room())

    await service.update('room-1', { name: '', building: ' ', capacity: null } as never, institutionAdmin)

    expect(prisma.room.update).toHaveBeenCalledWith({
      where: { id: 'room-1' },
      data: { name: null, building: null, capacity: null },
    })
  })

  it('changing anything but the code renames nothing', async () => {
    const { service, prisma } = build()
    prisma.room.findUnique.mockResolvedValue(room())
    prisma.room.update.mockResolvedValue(room())
    await service.update('room-1', { capacity: 40 } as never, institutionAdmin)
    expect(prisma.section.updateMany).not.toHaveBeenCalled()
    expect(prisma.scheduleDay.updateMany).not.toHaveBeenCalled()
  })

  it('a room still used by sections or sessions cannot be deleted', async () => {
    const { service, prisma } = build()
    prisma.room.findUnique.mockResolvedValue({
      ...room(),
      _count: { sections: 2, scheduleDays: 1, sessions: 0 },
    })
    await expect(service.remove('room-1', institutionAdmin)).rejects.toThrow(/Deactivate it instead/)
    expect(prisma.room.delete).not.toHaveBeenCalled()
  })

  it('an unreferenced room can be deleted', async () => {
    const { service, prisma } = build()
    prisma.room.findUnique.mockResolvedValue({
      ...room(),
      _count: { sections: 0, scheduleDays: 0, sessions: 0 },
    })
    await service.remove('room-1', institutionAdmin)
    expect(prisma.room.delete).toHaveBeenCalledWith({ where: { id: 'room-1' } })
  })
})

describe('RoomsService — availability', () => {
  it('overlapping sessions mark a room occupied with occupant details (D-C)', async () => {
    const { service, prisma } = build()
    prisma.room.findMany.mockResolvedValue([room()])
    prisma.session.findMany.mockResolvedValue([
      occupant(),
      // Ended classes never occupy.
      occupant({ id: 'sess-ended', endedAt: new Date() }),
      // Online classes never occupy.
      occupant({ id: 'sess-online', startTime: '11:00', endTime: '12:00' }),
    ])
    // The mode filter is part of the query; simulate it by only returning in-person rows above.
    prisma.session.findMany.mockImplementation(async (args: { where: { mode?: string; endedAt?: unknown } }) => {
      expect(args.where.mode).toBe('in_person')
      expect(args.where.endedAt).toBeNull()
      return [occupant()]
    })
    prisma.$transaction.mockImplementation(async (work: unknown) => (work as (tx: typeof prisma) => unknown)(prisma))

    const result = await service.availability(teacher, {
      date: '2099-03-02',
      startTime: '10:00',
      endTime: '11:00',
    } as never)

    expect(result).toHaveLength(1)
    expect(result[0].status).toBe('occupied')
    expect(result[0].occupants).toEqual([
      {
        startTime: '09:00',
        endTime: '10:30',
        subjectName: 'Software Engineering',
        sectionLabel: 'BSIT B',
        teacherName: 'Prof. Other',
        live: false,
        sectionId: 'sec-2',
      },
    ])
  })

  it('touching windows and disjoint windows are available', async () => {
    const { service, prisma } = build()
    prisma.room.findMany.mockResolvedValue([room()])
    prisma.$transaction.mockImplementation(async (work: unknown) => (work as (tx: typeof prisma) => unknown)(prisma))
    // 09:00-10:30 vs candidate 10:30-11:00 → touching, available.
    prisma.session.findMany.mockResolvedValue([occupant()])
    const touching = await service.availability(teacher, {
      date: '2099-03-02',
      startTime: '10:30',
      endTime: '11:30',
    } as never)
    expect(touching[0].status).toBe('available')

    // 09:00-10:30 vs candidate 11:00-12:00 → disjoint, available.
    prisma.session.findMany.mockResolvedValue([occupant()])
    const disjoint = await service.availability(teacher, {
      date: '2099-03-02',
      startTime: '11:00',
      endTime: '12:00',
    } as never)
    expect(disjoint[0].status).toBe('available')
  })

  it('legacy free-text rooms match by code (case-insensitive)', async () => {
    const { service, prisma } = build()
    prisma.room.findMany.mockResolvedValue([room()])
    prisma.$transaction.mockImplementation(async (work: unknown) => (work as (tx: typeof prisma) => unknown)(prisma))
    prisma.session.findMany.mockResolvedValue([
      occupant({ roomId: null, room: 'ccis lab 3' }),
    ])
    const result = await service.availability(teacher, {
      date: '2099-03-02',
      startTime: '09:00',
      endTime: '10:00',
    } as never)
    expect(result[0].status).toBe('occupied')
  })

  it('the caller can exclude its own section', async () => {
    const { service, prisma } = build()
    prisma.room.findMany.mockResolvedValue([room()])
    prisma.$transaction.mockImplementation(async (work: unknown) => (work as (tx: typeof prisma) => unknown)(prisma))
    prisma.session.findMany.mockImplementation(async (args: { where: { sectionId?: unknown } }) => {
      expect(args.where.sectionId).toEqual({ not: 'sec-2' })
      return []
    })
    const result = await service.availability(teacher, {
      date: '2099-03-02',
      startTime: '09:00',
      endTime: '10:00',
      excludeSectionId: 'sec-2',
    } as never)
    expect(result[0].status).toBe('available')
  })

  it('an inverted window is rejected', async () => {
    const { service } = build()
    await expect(
      service.availability(teacher, { date: '2099-03-02', startTime: '11:00', endTime: '10:00' } as never),
    ).rejects.toThrow(BadRequestException)
  })
})

describe('RoomsService — resolve + assertAvailable', () => {
  it('resolve prefers roomId and validates it', async () => {
    const { service, prisma } = build()
    prisma.room.findUnique.mockResolvedValue(room())
    const resolved = await service.resolve(prisma as never, 'room-1', 'ignored')
    expect(resolved).toEqual({ id: 'room-1', code: 'CCIS Lab 3' })

    prisma.room.findUnique.mockResolvedValue(null)
    await expect(service.resolve(prisma as never, 'room-404')).rejects.toThrow(BadRequestException)
    prisma.room.findUnique.mockResolvedValue(room({ isActive: false }))
    await expect(service.resolve(prisma as never, 'room-1')).rejects.toThrow(/deactivated/)
  })

  it('resolve matches an active room by code and ignores unmatched free text', async () => {
    const { service, prisma } = build()
    prisma.room.findFirst.mockResolvedValue({ id: 'room-1', code: 'CCIS Lab 3' })
    const resolved = await service.resolve(prisma as never, undefined, 'ccis lab 3')
    expect(resolved?.id).toBe('room-1')
    prisma.room.findFirst.mockResolvedValue(null)
    expect(await service.resolve(prisma as never, undefined, 'Mystery Room')).toBeNull()
    expect(await service.resolve(prisma as never, undefined, '   ')).toBeNull()
  })

  it('assertAvailable throws 409 room_conflict with the occupants unless acknowledged', async () => {
    const { service, prisma } = build()
    prisma.room.findFirst.mockResolvedValue({ id: 'room-1', code: 'CCIS Lab 3' })
    prisma.session.findMany.mockResolvedValue([occupant()])
    const candidate = {
      roomId: undefined,
      room: 'CCIS Lab 3',
      date: '2099-03-02',
      startTime: '09:30',
      endTime: '10:30',
      sectionId: 'sec-1',
      mode: 'in_person',
    }
    await expect(
      service.assertAvailable(prisma as never, candidate, false, teacher),
    ).rejects.toMatchObject({ response: { code: 'room_conflict' } })
    expect(prisma.auditLog.create).not.toHaveBeenCalled()

    await service.assertAvailable(prisma as never, candidate, true, teacher)
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'session.room_overlap_acknowledged' }),
    })
  })

  it('online sessions never consult the room', async () => {
    const { service, prisma } = build()
    prisma.room.findFirst.mockResolvedValue({ id: 'room-1', code: 'CCIS Lab 3' })
    prisma.session.findMany.mockResolvedValue([occupant()])
    const resolved = await service.assertAvailable(
      prisma as never,
      {
        room: 'CCIS Lab 3',
        date: '2099-03-02',
        startTime: '09:30',
        endTime: '10:30',
        sectionId: 'sec-1',
        mode: 'online',
      },
      false,
      teacher,
    )
    expect(resolved).toEqual({ id: 'room-1', code: 'CCIS Lab 3' })
    expect(prisma.session.findMany).not.toHaveBeenCalled()
  })

  it('bulkConflicts reports DB overlaps and batch-internal overlaps', async () => {
    const { service, prisma } = build()
    prisma.session.findMany.mockResolvedValue([occupant()])
    const rows = [
      { date: '2099-03-02', startTime: '09:30', endTime: '10:30' },
      { date: '2099-03-04', startTime: '13:00', endTime: '14:00' },
      { date: '2099-03-04', startTime: '13:30', endTime: '14:30' },
    ]
    const conflicts = await service.bulkConflicts(prisma as never, { id: 'room-1', code: 'CCIS Lab 3' }, rows, 'sec-1')
    expect(conflicts.map((conflict) => `${conflict.date} ${conflict.startTime} ${conflict.sectionLabel}`)).toEqual([
      '2099-03-02 09:30 BSIT B',
      '2099-03-04 13:00 This bulk request',
      '2099-03-04 13:30 This bulk request',
    ])
  })
})
