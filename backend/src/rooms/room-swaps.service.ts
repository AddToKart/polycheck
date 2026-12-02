import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common'
import {
  formatDisplayDate,
  isClassTimeOver,
  type RoomSwapCandidate,
  type RoomSwapRequest,
  type RoomSwapSide,
  type RoomSwapStatus,
} from '@polycheck/shared'
import { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { RequestUser } from '../auth/authenticated-principal'
import { IN_ACTIVE_SUBJECT } from '../common/active-subject'
import { NotificationsService } from '../notifications/notifications.service'
import { lockRoom, timesOverlap } from './room-bookings'
import { RoomsService } from './rooms.service'

const SWAP_SELECT = {
  id: true,
  date: true,
  startTime: true,
  endTime: true,
  mode: true,
  roomId: true,
  room: true,
  sectionId: true,
  teacherId: true,
  subjectName: true,
  isActive: true,
  endedAt: true,
  qrToken: true,
  startQrToken: true,
  endQrToken: true,
  autoEndAt: true,
  section: {
    select: {
      section: true,
      course: true,
      subject: { select: { archivedAt: true } },
      teacher: { select: { fullName: true } },
    },
  },
  _count: { select: { attendanceRecords: true, scanAttempts: true, proofsOfClass: true } },
} satisfies Prisma.SessionSelect

type SwapSession = Prisma.SessionGetPayload<{ select: typeof SWAP_SELECT }>

/** How long a request waits for an answer, at most. It also lapses when the first class starts. */
const REQUEST_LIFETIME_HOURS = 72
const RECENT_ANSWER_DAYS = 2

const closed = (message: string) => new ConflictException({ message, code: 'room_swap_closed' })

/** A class is swappable only while it is face to face, in a listed room, and has not started. */
function swapProblem(row: SwapSession, now: Date): string | null {
  if (row.mode !== 'in_person' || !row.roomId) return 'Only face-to-face classes in a listed room can swap rooms.'
  if (row.section.subject.archivedAt) return 'This subject is archived.'
  const begun =
    row.isActive ||
    row.endedAt ||
    row.qrToken ||
    row.startQrToken ||
    row.endQrToken ||
    row.autoEndAt ||
    row._count.attendanceRecords > 0 ||
    row._count.scanAttempts > 0 ||
    row._count.proofsOfClass > 0
  if (begun) return 'A class that has already started cannot swap rooms.'
  if (isClassTimeOver({ date: row.date, endTime: row.endTime }, now)) return 'This class time is already over.'
  return null
}

const sectionLabel = (row: SwapSession) =>
  row.section.course ? `${row.section.course} ${row.section.section}` : row.section.section

const campusStart = (row: Pick<SwapSession, 'date' | 'startTime'>) => new Date(`${row.date}T${row.startTime}:00+08:00`)

function sideOf(row: SwapSession): RoomSwapSide {
  return {
    sessionId: row.id,
    subjectName: row.subjectName,
    sectionLabel: sectionLabel(row),
    teacherName: row.section.teacher.fullName,
    date: row.date,
    startTime: row.startTime,
    endTime: row.endTime,
    roomId: row.roomId ?? '',
    room: row.room ?? '',
  }
}

/**
 * Two professors exchanging the rooms of two classes held at overlapping times. A swap is a request until the
 * other professor accepts; then both rooms change in one transaction (after locking both rooms, so a third
 * class cannot be saved into either in between) and the swap is written to the audit log. Nothing here ever
 * touches a class that has started.
 */
@Injectable()
export class RoomSwapsService {
  private readonly logger = new Logger(RoomSwapsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly rooms: RoomsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  /** Other professors' classes at an overlapping time in a different room: who this class could swap with. */
  async candidates(user: RequestUser, sessionId: string, now: Date = new Date()): Promise<RoomSwapCandidate[]> {
    this.assertTeacher(user)
    const mine = await this.ownClass(user, sessionId)
    const problem = swapProblem(mine, now)
    if (problem) throw new BadRequestException(problem)
    const others = await this.prisma.session.findMany({
      where: {
        date: mine.date,
        mode: 'in_person',
        roomId: { not: mine.roomId },
        teacherId: { not: user.id },
        isActive: false,
        endedAt: null,
        qrToken: null,
        startQrToken: null,
        endQrToken: null,
        autoEndAt: null,
        section: IN_ACTIVE_SUBJECT,
      },
      select: SWAP_SELECT,
      orderBy: { startTime: 'asc' },
      take: 100,
    })
    const open = others.filter((row) => timesOverlap(row, mine) && swapProblem(row, now) === null)
    if (open.length === 0) return []
    const taken = await this.prisma.roomSwapRequest.findMany({
      where: {
        status: 'pending',
        expiresAt: { gt: now },
        OR: [
          { requesterSessionId: { in: open.map((row) => row.id) } },
          { targetSessionId: { in: open.map((row) => row.id) } },
        ],
      },
      select: { requesterSessionId: true, targetSessionId: true },
    })
    const busy = new Set(taken.flatMap((row) => [row.requesterSessionId, row.targetSessionId]))
    return open.filter((row) => !busy.has(row.id)).map(sideOf)
  }

  async request(user: RequestUser, sessionId: string, targetSessionId: string, now: Date = new Date()) {
    this.assertTeacher(user)
    if (sessionId === targetSessionId) throw new BadRequestException('Pick another professor’s class to swap with.')
    const mine = await this.ownClass(user, sessionId)
    const theirs = await this.prisma.session.findUnique({ where: { id: targetSessionId }, select: SWAP_SELECT })
    if (!theirs) throw new NotFoundException('That class was not found')
    if (theirs.teacherId === user.id) {
      throw new BadRequestException('That is your own class. To change its room, reschedule it instead.')
    }
    const problem = swapProblem(mine, now) ?? swapProblem(theirs, now)
    if (problem) throw new BadRequestException(problem)
    if (mine.date !== theirs.date || !timesOverlap(mine, theirs)) {
      throw new BadRequestException('The two classes must be held on the same day at overlapping times.')
    }
    if (mine.roomId === theirs.roomId) throw new BadRequestException('Both classes are already in the same room.')

    const pending = await this.prisma.roomSwapRequest.findFirst({
      where: {
        status: 'pending',
        expiresAt: { gt: now },
        OR: [{ requesterSessionId: { in: [mine.id, theirs.id] } }, { targetSessionId: { in: [mine.id, theirs.id] } }],
      },
      select: { id: true },
    })
    if (pending) {
      throw new ConflictException({
        message: 'One of these classes already has a room swap waiting for an answer.',
        code: 'room_swap_pending',
      })
    }

    const firstStart = new Date(Math.min(campusStart(mine).getTime(), campusStart(theirs).getTime()))
    const expiresAt = new Date(Math.min(now.getTime() + REQUEST_LIFETIME_HOURS * 3_600_000, firstStart.getTime()))
    if (expiresAt <= now)
      throw new BadRequestException('It is too late to ask for a swap: one of the classes is starting.')

    const created = await this.prisma.roomSwapRequest.create({
      data: {
        requesterId: user.id,
        targetTeacherId: theirs.teacherId,
        requesterSessionId: mine.id,
        targetSessionId: theirs.id,
        requesterRoomId: mine.roomId as string,
        targetRoomId: theirs.roomId as string,
        expiresAt,
      },
    })
    const requester = await this.prisma.user.findUnique({ where: { id: user.id }, select: { fullName: true } })
    await this.notifications?.notify(theirs.teacherId, {
      type: 'room_swap_requested',
      title: 'Room swap requested',
      body: `${requester?.fullName ?? 'A professor'} asks to swap rooms on ${formatDisplayDate(mine.date)}: your ${theirs.subjectName} (${theirs.room}) with their ${mine.subjectName} (${mine.room}).`,
      link: '/faculty/sessions',
    })
    return this.present(created.id, 'outgoing', created, mine, theirs, 'pending')
  }

  /** Pending requests (asked and received) plus the ones answered in the last couple of days. */
  async list(user: RequestUser, now: Date = new Date()): Promise<RoomSwapRequest[]> {
    this.assertTeacher(user)
    const involved = { OR: [{ requesterId: user.id }, { targetTeacherId: user.id }] }
    await this.prisma.roomSwapRequest.updateMany({
      where: { ...involved, status: 'pending', expiresAt: { lte: now } },
      data: { status: 'expired', respondedAt: now },
    })
    const recent = new Date(now.getTime() - RECENT_ANSWER_DAYS * 86_400_000)
    const rows = await this.prisma.roomSwapRequest.findMany({
      where: { ...involved, OR: [{ status: 'pending' }, { respondedAt: { gt: recent } }] },
      include: {
        requesterSession: { select: SWAP_SELECT },
        targetSession: { select: SWAP_SELECT },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    })
    return rows.map((row) => {
      const outgoing = row.requesterId === user.id
      return this.present(
        row.id,
        outgoing ? 'outgoing' : 'incoming',
        row,
        outgoing ? row.requesterSession : row.targetSession,
        outgoing ? row.targetSession : row.requesterSession,
        row.status as RoomSwapStatus,
      )
    })
  }

  async accept(user: RequestUser, id: string, now: Date = new Date()) {
    this.assertTeacher(user)
    const request = await this.prisma.roomSwapRequest.findUnique({ where: { id } })
    if (!request) throw new NotFoundException('Room swap request not found')
    if (request.targetTeacherId !== user.id) throw new ForbiddenException('Only the professor who was asked can accept')
    if (request.status !== 'pending') throw closed(`This request was already ${request.status}.`)
    if (request.expiresAt <= now) {
      await this.prisma.roomSwapRequest.updateMany({
        where: { id, status: 'pending' },
        data: { status: 'expired', respondedAt: now },
      })
      throw closed('This request has expired.')
    }

    const done = await this.prisma.$transaction(async (tx) => {
      // Both rooms are locked, in a fixed order, so nobody can be saved into either while they change hands.
      for (const roomId of [request.requesterRoomId, request.targetRoomId].sort()) await lockRoom(tx, roomId)
      const claimed = await tx.roomSwapRequest.updateMany({
        where: { id, status: 'pending', expiresAt: { gt: now } },
        data: { status: 'accepted', respondedAt: now },
      })
      if (claimed.count !== 1) throw closed('This request is no longer open.')

      const rows = await tx.session.findMany({
        where: { id: { in: [request.requesterSessionId, request.targetSessionId] } },
        select: SWAP_SELECT,
      })
      const first = rows.find((row) => row.id === request.requesterSessionId)
      const second = rows.find((row) => row.id === request.targetSessionId)
      if (!first || !second) throw closed('One of the classes no longer exists.')
      const problem = swapProblem(first, now) ?? swapProblem(second, now)
      if (problem) throw closed(problem)
      if (first.roomId !== request.requesterRoomId || second.roomId !== request.targetRoomId) {
        throw closed('One of the classes changed rooms since this was asked.')
      }
      const roomRows = await tx.room.findMany({
        where: { id: { in: [request.requesterRoomId, request.targetRoomId] } },
        select: { id: true, code: true, isActive: true },
      })
      const firstRoom = roomRows.find((room) => room.id === request.requesterRoomId)
      const secondRoom = roomRows.find((room) => room.id === request.targetRoomId)
      if (!firstRoom?.isActive || !secondRoom?.isActive) throw closed('One of the rooms is no longer available.')

      // Each class lands in a room that may hold a third class at that time: that would be a new clash.
      const intoSecond = await this.rooms.conflictsFor(tx, secondRoom, {
        date: first.date,
        startTime: first.startTime,
        endTime: first.endTime,
        sectionId: first.sectionId,
        excludeSessionId: second.id,
      })
      const intoFirst = await this.rooms.conflictsFor(tx, firstRoom, {
        date: second.date,
        startTime: second.startTime,
        endTime: second.endTime,
        sectionId: second.sectionId,
        excludeSessionId: first.id,
      })
      const clashes = [...intoSecond, ...intoFirst]
      if (clashes.length > 0) {
        throw new ConflictException({
          message: 'Another class is also listed in one of these rooms at that time, so the swap would double-book it.',
          code: 'room_swap_conflict',
          conflicts: clashes,
        })
      }

      const unstarted = {
        isActive: false,
        endedAt: null,
        qrToken: null,
        startQrToken: null,
        endQrToken: null,
        autoEndAt: null,
      }
      const movedFirst = await tx.session.updateMany({
        where: { id: first.id, roomId: firstRoom.id, ...unstarted },
        data: { roomId: secondRoom.id, room: secondRoom.code },
      })
      const movedSecond = await tx.session.updateMany({
        where: { id: second.id, roomId: secondRoom.id, ...unstarted },
        data: { roomId: firstRoom.id, room: firstRoom.code },
      })
      if (movedFirst.count !== 1 || movedSecond.count !== 1) throw closed('One of the classes has just started.')

      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          action: 'session.rooms_swapped',
          entityType: 'session',
          entityId: first.id,
          metadata: {
            requestId: id,
            requesterId: request.requesterId,
            first: { ...sideOf(first), toRoom: secondRoom.code },
            second: { ...sideOf(second), toRoom: firstRoom.code },
          },
        },
      })
      return { first, second, firstRoom, secondRoom }
    })

    await this.notifySwapped(request.requesterId, user.id, done)
    return this.presentById(id, user.id, now)
  }

  async decline(user: RequestUser, id: string, now: Date = new Date()) {
    this.assertTeacher(user)
    const request = await this.prisma.roomSwapRequest.findUnique({ where: { id } })
    if (!request) throw new NotFoundException('Room swap request not found')
    if (request.targetTeacherId !== user.id)
      throw new ForbiddenException('Only the professor who was asked can decline')
    await this.closeRequest(id, 'declined', now)
    const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { fullName: true } })
    await this.notifications?.notify(request.requesterId, {
      type: 'room_swap_answered',
      title: 'Room swap declined',
      body: `${me?.fullName ?? 'The other professor'} declined to swap rooms. Your class stays where it is.`,
      link: '/faculty/sessions',
    })
    return this.presentById(id, user.id, now)
  }

  async cancel(user: RequestUser, id: string, now: Date = new Date()) {
    this.assertTeacher(user)
    const request = await this.prisma.roomSwapRequest.findUnique({ where: { id } })
    if (!request) throw new NotFoundException('Room swap request not found')
    if (request.requesterId !== user.id)
      throw new ForbiddenException('Only the professor who asked can withdraw the request')
    await this.closeRequest(id, 'cancelled', now)
    return this.presentById(id, user.id, now)
  }

  /** Moves an open request to its final state, once. */
  private async closeRequest(id: string, status: 'declined' | 'cancelled', now: Date) {
    const result = await this.prisma.roomSwapRequest.updateMany({
      where: { id, status: 'pending', expiresAt: { gt: now } },
      data: { status, respondedAt: now },
    })
    if (result.count !== 1) throw closed('This request is no longer open.')
  }

  private async presentById(id: string, viewerId: string, now: Date) {
    const list = await this.list({ id: viewerId, role: 'teacher' } as RequestUser, now)
    const found = list.find((row) => row.id === id)
    if (!found) throw new NotFoundException('Room swap request not found')
    return found
  }

  private present(
    id: string,
    direction: 'incoming' | 'outgoing',
    row: { expiresAt: Date; createdAt: Date; respondedAt?: Date | null },
    mine: SwapSession,
    theirs: SwapSession,
    status: RoomSwapStatus,
  ): RoomSwapRequest {
    return {
      id,
      status,
      direction,
      mine: sideOf(mine),
      theirs: sideOf(theirs),
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      ...(row.respondedAt ? { respondedAt: row.respondedAt.toISOString() } : {}),
    }
  }

  private async ownClass(user: RequestUser, sessionId: string): Promise<SwapSession> {
    const row = await this.prisma.session.findUnique({ where: { id: sessionId }, select: SWAP_SELECT })
    if (!row) throw new NotFoundException('Session not found')
    if (row.teacherId !== user.id) throw new ForbiddenException('You can only swap rooms for your own classes')
    return row
  }

  private assertTeacher(user: RequestUser) {
    if (user.role !== 'teacher') throw new ForbiddenException('Only professors can swap rooms')
  }

  /** Both professors' students are told, and the professor who asked is told it was accepted. Best effort. */
  private async notifySwapped(
    requesterId: string,
    accepterId: string,
    done: {
      first: SwapSession
      second: SwapSession
      firstRoom: { code: string }
      secondRoom: { code: string }
    },
  ) {
    if (!this.notifications) return
    try {
      await this.notifications.notify(requesterId, {
        type: 'room_swap_answered',
        title: 'Room swap accepted',
        body: `Your ${done.first.subjectName} on ${formatDisplayDate(done.first.date)} is now in ${done.secondRoom.code}.`,
        link: '/faculty/sessions',
      })
      void accepterId
      const sides = [
        { row: done.first, room: done.secondRoom.code },
        { row: done.second, room: done.firstRoom.code },
      ]
      for (const { row, room } of sides) {
        const enrolled = await this.prisma.enrollment.findMany({
          where: { sectionId: row.sectionId },
          select: { studentId: true },
          take: 1000,
        })
        await Promise.all(
          enrolled.map((entry) =>
            this.notifications!.notify(entry.studentId, {
              type: 'room_swapped',
              title: 'Room changed',
              body: `${row.subjectName} on ${formatDisplayDate(row.date)}, ${row.startTime}–${row.endTime} now meets in ${room}.`,
              link: '/student/schedule',
            }),
          ),
        )
      }
    } catch (error) {
      this.logger.warn(
        `Could not tell everyone about a room swap: ${error instanceof Error ? error.message : 'unknown'}`,
      )
    }
  }
}
