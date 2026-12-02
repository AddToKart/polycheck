import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common'
import { RoomSwapsService } from './room-swaps.service'

// 01:00 UTC the day before: the classes below start at 09:00 campus time on 2099-03-02 (01:00 UTC).
const now = new Date('2099-03-01T00:00:00Z')
const teacherA = { id: 'teacher-a', role: 'teacher' } as never
const teacherB = { id: 'teacher-b', role: 'teacher' } as never

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'sess-a',
  date: '2099-03-02',
  startTime: '09:00',
  endTime: '10:30',
  mode: 'in_person',
  roomId: 'room-x',
  room: 'Lab X',
  sectionId: 'sec-a',
  teacherId: 'teacher-a',
  subjectName: 'Networks',
  isActive: false,
  endedAt: null,
  qrToken: null,
  startQrToken: null,
  endQrToken: null,
  autoEndAt: null,
  section: { section: '3-1', course: 'BSIT', subject: { archivedAt: null }, teacher: { fullName: 'Prof. A' } },
  _count: { attendanceRecords: 0, scanAttempts: 0, proofsOfClass: 0 },
  ...overrides,
})
const mineRow = (overrides = {}) => row(overrides)
const theirRow = (overrides = {}) =>
  row({
    id: 'sess-b',
    roomId: 'room-y',
    room: 'Lab Y',
    sectionId: 'sec-b',
    teacherId: 'teacher-b',
    subjectName: 'Databases',
    startTime: '10:00',
    endTime: '11:30',
    section: { section: '2-2', course: 'BSCS', subject: { archivedAt: null }, teacher: { fullName: 'Prof. B' } },
    ...overrides,
  })

function build() {
  const prisma: any = {
    session: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    roomSwapRequest: {
      create: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    room: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'room-x', code: 'Lab X', isActive: true },
        { id: 'room-y', code: 'Lab Y', isActive: true },
      ]),
    },
    user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Prof. A' }) },
    enrollment: { findMany: jest.fn().mockResolvedValue([{ studentId: 'stu-1' }]) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    $executeRaw: jest.fn().mockResolvedValue(0),
    $transaction: jest.fn(),
  }
  prisma.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback(prisma))
  const rooms = { conflictsFor: jest.fn().mockResolvedValue([]) }
  const notifications = { notify: jest.fn().mockResolvedValue(undefined) }
  const service = new RoomSwapsService(prisma, rooms as never, notifications as never)
  return { service, prisma, rooms, notifications }
}

describe('RoomSwapsService.request', () => {
  const ready = () => {
    const ctx = build()
    ctx.prisma.session.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === 'sess-a' ? mineRow() : where.id === 'sess-b' ? theirRow() : null,
    )
    ctx.prisma.roomSwapRequest.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'swap-1',
      ...data,
      createdAt: now,
      respondedAt: null,
    }))
    return ctx
  }

  it('asks the other professor and tells them what is being asked', async () => {
    const { service, prisma, notifications } = ready()
    const result = await service.request(teacherA, 'sess-a', 'sess-b', now)

    expect(prisma.roomSwapRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        requesterId: 'teacher-a',
        targetTeacherId: 'teacher-b',
        requesterSessionId: 'sess-a',
        targetSessionId: 'sess-b',
        requesterRoomId: 'room-x',
        targetRoomId: 'room-y',
      }),
    })
    // It lapses when the first class starts (09:00 campus time), well inside the 72-hour limit.
    expect(result.expiresAt).toBe('2099-03-02T01:00:00.000Z')
    expect(result).toMatchObject({ direction: 'outgoing', status: 'pending' })
    expect(result.mine.room).toBe('Lab X')
    expect(result.theirs.teacherName).toBe('Prof. B')
    expect(notifications.notify).toHaveBeenCalledWith(
      'teacher-b',
      expect.objectContaining({ type: 'room_swap_requested', body: expect.stringContaining('Prof. A') }),
    )
  })

  it('changes nothing about the rooms until the other professor answers', async () => {
    const { service, prisma } = ready()
    await service.request(teacherA, 'sess-a', 'sess-b', now)
    expect(prisma.session.updateMany).not.toHaveBeenCalled()
  })

  it.each([
    ['their own class as the target', 'sess-a', 'sess-a', BadRequestException],
    ['a class that is not theirs as their own', 'sess-b', 'sess-a', ForbiddenException],
    ['a class that does not exist', 'sess-a', 'sess-zzz', NotFoundException],
  ])('refuses %s', async (_label, sessionId, targetId, error) => {
    const { service, prisma } = ready()
    await expect(service.request(teacherA, sessionId, targetId, now)).rejects.toThrow(error)
    expect(prisma.roomSwapRequest.create).not.toHaveBeenCalled()
  })

  it('refuses to swap with a class of the same professor', async () => {
    const { service, prisma } = ready()
    prisma.session.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === 'sess-a' ? mineRow() : theirRow({ teacherId: 'teacher-a' }),
    )
    await expect(service.request(teacherA, 'sess-a', 'sess-b', now)).rejects.toThrow(/reschedule/)
  })

  it.each([
    ['an online class', { mode: 'online' }],
    ['a class without a listed room', { roomId: null }],
    ['a class that is running', { isActive: true }],
    ['a class that was started and closed', { autoEndAt: new Date() }],
    ['a class with attendance', { _count: { attendanceRecords: 2, scanAttempts: 0, proofsOfClass: 0 } }],
    [
      'a class of an archived subject',
      {
        section: {
          section: '2-2',
          course: 'BSCS',
          subject: { archivedAt: new Date() },
          teacher: { fullName: 'Prof. B' },
        },
      },
    ],
  ])('refuses %s on the other side', async (_label, overrides) => {
    const { service, prisma } = ready()
    prisma.session.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === 'sess-a' ? mineRow() : theirRow(overrides),
    )
    await expect(service.request(teacherA, 'sess-a', 'sess-b', now)).rejects.toThrow(BadRequestException)
    expect(prisma.roomSwapRequest.create).not.toHaveBeenCalled()
  })

  it('refuses classes on different days or at times that do not overlap', async () => {
    const { service, prisma } = ready()
    prisma.session.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === 'sess-a' ? mineRow() : theirRow({ date: '2099-03-03' }),
    )
    await expect(service.request(teacherA, 'sess-a', 'sess-b', now)).rejects.toThrow(/same day/)

    prisma.session.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === 'sess-a' ? mineRow() : theirRow({ startTime: '10:30', endTime: '12:00' }),
    )
    await expect(service.request(teacherA, 'sess-a', 'sess-b', now)).rejects.toThrow(/overlapping/)
  })

  it('refuses two classes already in the same room', async () => {
    const { service, prisma } = ready()
    prisma.session.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === 'sess-a' ? mineRow() : theirRow({ roomId: 'room-x', room: 'Lab X' }),
    )
    await expect(service.request(teacherA, 'sess-a', 'sess-b', now)).rejects.toThrow(/same room/)
  })

  it('allows only one open request per class', async () => {
    const { service, prisma } = ready()
    prisma.roomSwapRequest.findFirst.mockResolvedValue({ id: 'swap-0' })
    await expect(service.request(teacherA, 'sess-a', 'sess-b', now)).rejects.toMatchObject({
      response: { code: 'room_swap_pending' },
    })
    expect(prisma.roomSwapRequest.create).not.toHaveBeenCalled()
  })

  it('refuses when a class is about to start and there is no time to answer', async () => {
    const { service } = ready()
    await expect(service.request(teacherA, 'sess-a', 'sess-b', new Date('2099-03-02T01:30:00Z'))).rejects.toThrow(
      BadRequestException,
    )
  })

  it('is only for professors', async () => {
    const { service } = ready()
    await expect(service.request({ id: 'stu-1', role: 'student' } as never, 'sess-a', 'sess-b', now)).rejects.toThrow(
      ForbiddenException,
    )
  })
})

describe('RoomSwapsService.candidates', () => {
  it('lists other professors’ open classes at overlapping times in other rooms, minus those already asked', async () => {
    const { service, prisma } = build()
    prisma.session.findUnique.mockResolvedValue(mineRow())
    prisma.session.findMany.mockResolvedValue([
      theirRow(),
      theirRow({ id: 'sess-c', startTime: '12:00', endTime: '13:00' }),
      theirRow({ id: 'sess-d', mode: 'online' }),
      theirRow({ id: 'sess-e' }),
    ])
    prisma.roomSwapRequest.findMany.mockResolvedValue([{ requesterSessionId: 'x', targetSessionId: 'sess-e' }])

    const found = await service.candidates(teacherA, 'sess-a', now)

    expect(found.map((side) => side.sessionId)).toEqual(['sess-b'])
    expect(prisma.session.findMany.mock.calls[0][0].where).toMatchObject({
      date: '2099-03-02',
      teacherId: { not: 'teacher-a' },
      roomId: { not: 'room-x' },
      isActive: false,
    })
  })

  it('says why a class that cannot swap has no candidates', async () => {
    const { service, prisma } = build()
    prisma.session.findUnique.mockResolvedValue(mineRow({ isActive: true }))
    await expect(service.candidates(teacherA, 'sess-a', now)).rejects.toThrow(/already started/)
  })
})

describe('RoomSwapsService.accept', () => {
  const pending = (overrides: Record<string, unknown> = {}) => ({
    id: 'swap-1',
    requesterId: 'teacher-a',
    targetTeacherId: 'teacher-b',
    requesterSessionId: 'sess-a',
    targetSessionId: 'sess-b',
    requesterRoomId: 'room-x',
    targetRoomId: 'room-y',
    status: 'pending',
    expiresAt: new Date('2099-03-02T01:00:00Z'),
    createdAt: now,
    respondedAt: null,
    ...overrides,
  })

  const ready = (request = pending()) => {
    const ctx = build()
    ctx.prisma.roomSwapRequest.findUnique.mockResolvedValue(request)
    ctx.prisma.session.findMany.mockImplementation(async (args: { where: { id?: { in: string[] } } }) =>
      args.where.id ? [mineRow(), theirRow()] : [],
    )
    // After the swap the list is read again for the reply.
    ctx.prisma.roomSwapRequest.findMany.mockResolvedValue([
      {
        ...request,
        status: 'accepted',
        respondedAt: now,
        requesterSession: mineRow({ roomId: 'room-y', room: 'Lab Y' }),
        targetSession: theirRow({ roomId: 'room-x', room: 'Lab X' }),
      },
    ])
    return ctx
  }

  it('exchanges both rooms, locks both rooms first, and writes the swap to the audit log', async () => {
    const { service, prisma } = ready()
    const result = await service.accept(teacherB, 'swap-1', now)

    const moves = prisma.session.updateMany.mock.calls.map((call: any[]) => [call[0].where.id, call[0].data])
    expect(moves).toEqual([
      ['sess-a', { roomId: 'room-y', room: 'Lab Y' }],
      ['sess-b', { roomId: 'room-x', room: 'Lab X' }],
    ])
    // The room is only moved while its class has not started.
    expect(prisma.session.updateMany.mock.calls[0][0].where).toMatchObject({
      roomId: 'room-x',
      isActive: false,
      endedAt: null,
    })
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2)
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'session.rooms_swapped',
        actorId: 'teacher-b',
        metadata: expect.objectContaining({
          requesterId: 'teacher-a',
          first: expect.objectContaining({ room: 'Lab X', toRoom: 'Lab Y' }),
          second: expect.objectContaining({ room: 'Lab Y', toRoom: 'Lab X' }),
        }),
      }),
    })
    expect(result).toMatchObject({ status: 'accepted', direction: 'incoming' })
  })

  it('tells the professor who asked, and the students of both classes', async () => {
    const { service, notifications } = ready()
    await service.accept(teacherB, 'swap-1', now)
    const sent = notifications.notify.mock.calls.map((call: any[]) => [call[0], call[1].type])
    expect(sent).toContainEqual(['teacher-a', 'room_swap_answered'])
    expect(sent.filter(([, type]: string[]) => type === 'room_swapped')).toHaveLength(2)
    expect(notifications.notify).toHaveBeenCalledWith(
      'stu-1',
      expect.objectContaining({ type: 'room_swapped', body: expect.stringContaining('Lab Y') }),
    )
  })

  it('only the professor who was asked may accept', async () => {
    const { service, prisma } = ready()
    await expect(service.accept(teacherA, 'swap-1', now)).rejects.toThrow(ForbiddenException)
    expect(prisma.session.updateMany).not.toHaveBeenCalled()
  })

  it.each([
    ['already accepted', { status: 'accepted' }],
    ['declined', { status: 'declined' }],
    ['withdrawn', { status: 'cancelled' }],
  ])('refuses a request that was %s', async (_label, overrides) => {
    const { service, prisma } = ready(pending(overrides))
    await expect(service.accept(teacherB, 'swap-1', now)).rejects.toMatchObject({
      response: { code: 'room_swap_closed' },
    })
    expect(prisma.session.updateMany).not.toHaveBeenCalled()
  })

  it('refuses, and marks it expired, once the time has passed', async () => {
    const { service, prisma } = ready()
    await expect(service.accept(teacherB, 'swap-1', new Date('2099-03-02T02:00:00Z'))).rejects.toMatchObject({
      response: { code: 'room_swap_closed' },
    })
    expect(prisma.roomSwapRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'swap-1', status: 'pending' },
      data: { status: 'expired', respondedAt: expect.any(Date) },
    })
    expect(prisma.session.updateMany).not.toHaveBeenCalled()
  })

  it('refuses when one class changed rooms after the request was made', async () => {
    const { service, prisma } = ready()
    prisma.session.findMany.mockImplementation(async () => [mineRow({ roomId: 'room-z', room: 'Lab Z' }), theirRow()])
    await expect(service.accept(teacherB, 'swap-1', now)).rejects.toThrow(/changed rooms/)
    expect(prisma.session.updateMany).not.toHaveBeenCalled()
    expect(prisma.auditLog.create).not.toHaveBeenCalled()
  })

  it('refuses when one class has started since', async () => {
    const { service, prisma } = ready()
    prisma.session.findMany.mockImplementation(async () => [mineRow(), theirRow({ isActive: true })])
    await expect(service.accept(teacherB, 'swap-1', now)).rejects.toThrow(/already started/)
    expect(prisma.session.updateMany).not.toHaveBeenCalled()
  })

  it('refuses when a swapped class would land on a third class in that room', async () => {
    const { service, prisma, rooms } = ready()
    rooms.conflictsFor.mockResolvedValueOnce([{ roomCode: 'Lab Y', startTime: '09:00', endTime: '10:30' }])
    await expect(service.accept(teacherB, 'swap-1', now)).rejects.toMatchObject({
      response: { code: 'room_swap_conflict' },
    })
    expect(prisma.session.updateMany).not.toHaveBeenCalled()
    // Each class is checked against the room it would go into, ignoring the class it is trading with.
    expect(rooms.conflictsFor.mock.calls[0][2]).toMatchObject({ sectionId: 'sec-a', excludeSessionId: 'sess-b' })
    expect(rooms.conflictsFor.mock.calls[1][2]).toMatchObject({ sectionId: 'sec-b', excludeSessionId: 'sess-a' })
  })

  it('refuses when a room has been switched off', async () => {
    const { service, prisma } = ready()
    prisma.room.findMany.mockResolvedValue([
      { id: 'room-x', code: 'Lab X', isActive: true },
      { id: 'room-y', code: 'Lab Y', isActive: false },
    ])
    await expect(service.accept(teacherB, 'swap-1', now)).rejects.toThrow(/no longer available/)
  })

  it('refuses when someone else answered first', async () => {
    const { service, prisma } = ready()
    prisma.roomSwapRequest.updateMany.mockResolvedValue({ count: 0 })
    await expect(service.accept(teacherB, 'swap-1', now)).rejects.toThrow(ConflictException)
    expect(prisma.session.updateMany).not.toHaveBeenCalled()
  })

  it('does not swap when its audit entry cannot be written', async () => {
    const { service, prisma } = ready()
    prisma.auditLog.create.mockRejectedValueOnce(new Error('audit table down'))
    await expect(service.accept(teacherB, 'swap-1', now)).rejects.toThrow('audit table down')
  })

  it('still swaps when the students cannot be told', async () => {
    const { service, notifications } = ready()
    notifications.notify.mockRejectedValue(new Error('push down'))
    await expect(service.accept(teacherB, 'swap-1', now)).resolves.toMatchObject({ status: 'accepted' })
  })
})

describe('RoomSwapsService.decline and cancel', () => {
  const open = {
    id: 'swap-1',
    requesterId: 'teacher-a',
    targetTeacherId: 'teacher-b',
    requesterSessionId: 'sess-a',
    targetSessionId: 'sess-b',
    status: 'pending',
    expiresAt: new Date('2099-03-02T01:00:00Z'),
    createdAt: now,
    respondedAt: now,
  }
  const ready = (status: string) => {
    const ctx = build()
    ctx.prisma.roomSwapRequest.findUnique.mockResolvedValue(open)
    ctx.prisma.roomSwapRequest.findMany.mockResolvedValue([
      { ...open, status, requesterSession: mineRow(), targetSession: theirRow() },
    ])
    return ctx
  }

  it('the professor asked can decline, and the requester is told; no room changes', async () => {
    const { service, prisma, notifications } = ready('declined')
    const result = await service.decline(teacherB, 'swap-1', now)
    expect(prisma.roomSwapRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'swap-1', status: 'pending', expiresAt: { gt: now } },
      data: { status: 'declined', respondedAt: now },
    })
    expect(prisma.session.updateMany).not.toHaveBeenCalled()
    expect(notifications.notify).toHaveBeenCalledWith(
      'teacher-a',
      expect.objectContaining({ type: 'room_swap_answered' }),
    )
    expect(result.status).toBe('declined')
  })

  it('only the professor asked can decline, and only the requester can withdraw', async () => {
    const { service } = ready('declined')
    await expect(service.decline(teacherA, 'swap-1', now)).rejects.toThrow(ForbiddenException)
    await expect(service.cancel(teacherB, 'swap-1', now)).rejects.toThrow(ForbiddenException)
  })

  it('the requester can withdraw an open request', async () => {
    const { service, prisma } = ready('cancelled')
    const result = await service.cancel(teacherA, 'swap-1', now)
    expect(prisma.roomSwapRequest.updateMany.mock.calls[0][0].data).toMatchObject({ status: 'cancelled' })
    expect(result).toMatchObject({ status: 'cancelled', direction: 'outgoing' })
  })

  it('a request that is no longer open cannot be answered again', async () => {
    const { service, prisma } = ready('declined')
    prisma.roomSwapRequest.updateMany.mockResolvedValue({ count: 0 })
    await expect(service.decline(teacherB, 'swap-1', now)).rejects.toMatchObject({
      response: { code: 'room_swap_closed' },
    })
  })
})

describe('RoomSwapsService.list', () => {
  it('lets old requests lapse first, then shows open and recently answered ones from my side', async () => {
    const { service, prisma } = build()
    prisma.roomSwapRequest.findMany.mockResolvedValue([
      {
        id: 'swap-1',
        requesterId: 'teacher-a',
        targetTeacherId: 'teacher-b',
        status: 'pending',
        expiresAt: new Date('2099-03-02T01:00:00Z'),
        createdAt: now,
        respondedAt: null,
        requesterSession: mineRow(),
        targetSession: theirRow(),
      },
    ])
    const asRequester = await service.list(teacherA, now)
    const asTarget = await service.list(teacherB, now)

    expect(prisma.roomSwapRequest.updateMany.mock.calls[0][0]).toMatchObject({
      where: { status: 'pending', expiresAt: { lte: now } },
      data: { status: 'expired' },
    })
    expect(asRequester[0]).toMatchObject({
      direction: 'outgoing',
      mine: { sessionId: 'sess-a' },
      theirs: { sessionId: 'sess-b' },
    })
    expect(asTarget[0]).toMatchObject({
      direction: 'incoming',
      mine: { sessionId: 'sess-b' },
      theirs: { sessionId: 'sess-a' },
    })
  })
})
