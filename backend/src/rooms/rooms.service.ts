import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { campusDateAndTime, type RoomBooking, type RoomStatusEntry } from '@polycheck/shared'
import { Prisma, Room as RoomModel } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { RequestUser } from '../auth/authenticated-principal'
import { catalogText, NOT_STARTED_SESSION } from '../common/catalog'
import { IN_ACTIVE_SUBJECT } from '../common/active-subject'
import {
  BOOKING_SELECT,
  lockRoom,
  presentBooking,
  roomStatusAt,
  sectionLabelOf,
  timesOverlap,
  type BookingRow,
} from './room-bookings'
import type { CreateRoomDto, RoomAvailabilityBatchDto, RoomAvailabilityQueryDto, UpdateRoomDto } from './dto/room.dto'

/** Candidate room for an occupancy check, resolved against the catalog. */
export interface ResolvedRoom {
  id: string
  code: string
  /** Other classes this one was confirmed to share the room with. */
  overlaps?: RoomConflict[]
}

export interface RoomConflict {
  roomId: string
  roomCode: string
  date: string
  startTime: string
  endTime: string
  subjectName: string
  sectionLabel: string
  teacherName: string
  live: boolean
  sectionId: string
}

type PrismaClientLike = Pick<PrismaService, 'room' | 'session'>
/** A transaction: the room lock only lasts as long as one. */
type RoomTransaction = PrismaClientLike & Pick<Prisma.TransactionClient, '$executeRaw'>

/**
 * Institution room catalog (plan/subject-catalog-rooms-plan.md).
 *
 * Reads are staff-wide (availability is cross-teacher by design, occupant
 * details per owner decision D-C); writes are institution-scope super admin
 * only, matching the institution-settings gate.
 */
@Injectable()
export class RoomsService {
  private readonly logger = new Logger(RoomsService.name)

  constructor(private readonly prisma: PrismaService) {}

  async list(user: RequestUser, includeInactive = false) {
    const showInactive = includeInactive && user.role === 'super_admin'
    const rooms = await this.prisma.room.findMany({
      where: showInactive ? {} : { isActive: true },
      orderBy: { code: 'asc' },
    })
    if (user.role !== 'super_admin') return rooms.map((room) => this.present(room))
    const counts = await this.prisma.section.groupBy({
      by: ['roomId'],
      where: { roomId: { not: null } },
      _count: { _all: true },
    })
    const countByRoom = new Map(counts.map((row) => [row.roomId as string, row._count._all]))
    return rooms.map((room) => this.present(room, countByRoom.get(room.id) ?? 0))
  }

  async availability(user: RequestUser, query: RoomAvailabilityQueryDto) {
    const [result] = await this.availabilityForWindows(
      [{ date: query.date, startTime: query.startTime, endTime: query.endTime }],
      query.roomId,
      query.excludeSectionId,
    )
    return result!.rooms
  }

  async availabilityBatch(_user: RequestUser, dto: RoomAvailabilityBatchDto) {
    return this.availabilityForWindows(dto.windows, dto.roomId, dto.excludeSectionId)
  }

  /** What every room is doing right now, for the room list. */
  async statuses(user: RequestUser, now: Date = new Date()): Promise<RoomStatusEntry[]> {
    const rooms = await this.prisma.room.findMany({
      where: user.role === 'super_admin' ? {} : { isActive: true },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, isActive: true },
    })
    const { date, time } = campusDateAndTime(now)
    const rows = await this.inPersonClasses(this.prisma, rooms, [date])
    return rooms.map((room) => {
      if (!room.isActive) return { roomId: room.id, status: 'inactive' as const, current: null, next: null }
      return {
        roomId: room.id,
        ...roomStatusAt(
          rows.filter((row) => usesRoom(row, room)),
          time,
        ),
      }
    })
  }

  /** Every class listed in a room on one day, in time order. */
  async schedule(roomId: string, date: string): Promise<RoomBooking[]> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Choose a date')
    const room = await this.prisma.room.findUnique({ where: { id: roomId }, select: { id: true, code: true } })
    if (!room) throw new NotFoundException('Room not found')
    const rows = await this.inPersonClasses(this.prisma, [room], [date])
    return rows
      .filter((row) => usesRoom(row, room))
      .sort((left, right) => left.startTime.localeCompare(right.startTime))
      .map(presentBooking)
  }

  async create(dto: CreateRoomDto, user: RequestUser) {
    this.assertCatalogAdmin(user)
    const code = catalogText(dto.code)
    if (!code) throw new BadRequestException('Enter a room code')
    await this.assertCodeFree(code)
    const room = await this.prisma.room.create({
      data: {
        code,
        ...(dto.name?.trim() ? { name: dto.name.trim() } : {}),
        ...(dto.building?.trim() ? { building: dto.building.trim() } : {}),
        ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
      },
    })
    this.audit(user, 'admin.room.created', room.id, { code: room.code })
    return this.present(room)
  }

  async update(id: string, dto: UpdateRoomDto, user: RequestUser) {
    this.assertCatalogAdmin(user)
    const room = await this.prisma.room.findUnique({ where: { id } })
    if (!room) throw new NotFoundException('Room not found')
    // A null field means "unchanged"; it is never trimmed or stored.
    const code = dto.code == null ? undefined : catalogText(dto.code)
    if (code && code.toLowerCase() !== room.code.toLowerCase()) {
      await this.assertCodeFree(code)
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.room.update({
        where: { id },
        data: {
          ...(code ? { code } : {}),
          // An empty value clears the name or building; for capacity, null does.
          ...(dto.name != null ? { name: dto.name.trim() || null } : {}),
          ...(dto.building != null ? { building: dto.building.trim() || null } : {}),
          ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
          ...(dto.isActive != null ? { isActive: dto.isActive } : {}),
        },
      })
      // Sections and classes keep a copy of the room's name. Without this, a renamed room would go on
      // printing its old name on schedules and forms.
      if (code && code !== room.code) {
        await tx.section.updateMany({ where: { roomId: id }, data: { room: code } })
        await tx.scheduleDay.updateMany({ where: { roomId: id }, data: { room: code } })
        await tx.session.updateMany({ where: { roomId: id, ...NOT_STARTED_SESSION }, data: { room: code } })
      }
      return saved
    })
    this.audit(user, 'admin.room.updated', updated.id, { code: updated.code })
    return this.present(updated)
  }

  async remove(id: string, user: RequestUser) {
    this.assertCatalogAdmin(user)
    const room = await this.prisma.room.findUnique({
      where: { id },
      include: {
        _count: { select: { sections: true, scheduleDays: true, sessions: true } },
      },
    })
    if (!room) throw new NotFoundException('Room not found')
    if (room._count.sections + room._count.scheduleDays + room._count.sessions > 0) {
      throw new ConflictException('This room is still used by sections or sessions. Deactivate it instead.')
    }
    await this.prisma.room.delete({ where: { id } })
    this.audit(user, 'admin.room.deleted', id, { code: room.code })
  }

  /**
   * Resolves a candidate room link against the catalog. A `roomId` must exist
   * (and be active); a bare `room` string resolves only against active rooms
   * by case-insensitive code match. Anything else stays free text (null).
   */
  async resolve(client: PrismaClientLike, roomId?: string | null, room?: string | null): Promise<ResolvedRoom | null> {
    if (roomId) {
      const found = await client.room.findUnique({ where: { id: roomId } })
      if (!found) throw new BadRequestException('The selected room no longer exists')
      if (!found.isActive) throw new BadRequestException('The selected room has been deactivated')
      return { id: found.id, code: found.code }
    }
    const code = room?.trim()
    if (!code) return null
    const found = await client.room.findFirst({
      where: { isActive: true, code: { equals: code, mode: 'insensitive' } },
      select: { id: true, code: true },
    })
    return found ?? null
  }

  /**
   * Rooms are monitored, not reserved. A class may be saved in a room another section already uses at that
   * time, but only after the professor confirms (`allowOverlap`); an unconfirmed clash is answered with a
   * 409 `room_conflict` listing who is there, so the screen can ask. A confirmed clash is returned in
   * `overlaps` for the caller to audit once the class is saved. The room is locked first, so the check and
   * the write cannot be split. Call it inside the transaction that writes the class.
   */
  async assertAvailable(
    tx: RoomTransaction,
    candidate: {
      roomId?: string | null
      room?: string | null
      date: string
      startTime: string
      endTime: string
      sectionId: string
      excludeSessionId?: string
      mode: string
      allowOverlap?: boolean
    },
  ): Promise<ResolvedRoom | null> {
    const resolved = await this.resolve(tx, candidate.roomId, candidate.room)
    if (!resolved || candidate.mode === 'online') return resolved
    await lockRoom(tx, resolved.id)
    const conflicts = await this.conflictsFor(tx, resolved, candidate)
    if (conflicts.length === 0) return resolved
    if (ROOM_CONFLICT_ENFORCEMENT && !candidate.allowOverlap) throw sharedRoomError(resolved, conflicts)
    return { ...resolved, overlaps: conflicts }
  }

  /** `assertAvailable` for many classes in one room, also counting clashes between the new rows. */
  async assertAllAvailable(
    tx: RoomTransaction,
    room: ResolvedRoom,
    rows: ReadonlyArray<{ date: string; startTime: string; endTime: string }>,
    sectionId: string,
    allowOverlap = false,
  ): Promise<RoomConflict[]> {
    await lockRoom(tx, room.id)
    const conflicts = await this.bulkConflicts(tx, room, rows, sectionId)
    if (conflicts.length === 0) return []
    if (ROOM_CONFLICT_ENFORCEMENT && !allowOverlap) {
      throw new ConflictException({
        message: `${room.code} is already scheduled for ${conflicts.length} of these class meetings. Confirm to use it anyway, or pick another room or time.`,
        code: 'room_conflict',
        conflicts: conflicts.slice(0, 20),
      })
    }
    return conflicts
  }

  /**
   * Notes that a professor used a room another class was already scheduled in. One entry per request, after
   * the classes are saved; it fails open because the classes are already there.
   */
  async auditOverlap(
    user: RequestUser,
    room: ResolvedRoom,
    overlaps: readonly RoomConflict[],
    sessionIds: readonly string[],
  ): Promise<void> {
    if (overlaps.length === 0) return
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          action: 'session.room_overlap_acknowledged',
          entityType: 'session',
          entityId: sessionIds[0] ?? room.id,
          metadata: {
            room: room.code,
            classes: sessionIds.length,
            clashes: overlaps.length,
            with: overlaps.slice(0, 5).map((other) => ({
              date: other.date,
              startTime: other.startTime,
              endTime: other.endTime,
              teacher: other.teacherName,
              subject: other.subjectName,
            })),
          },
        },
      })
    } catch (error) {
      this.logger.error(`Could not record the shared room ${room.code}: ${errorText(error)}`)
    }
  }

  /**
   * Bulk counterpart of `conflictsFor`: one DB read for all dates, then in-memory window math over every
   * generated row, plus overlaps between the request's own rows in the same room.
   */
  async bulkConflicts(
    client: PrismaClientLike,
    room: ResolvedRoom,
    rows: ReadonlyArray<{ date: string; startTime: string; endTime: string }>,
    sectionId: string,
  ): Promise<RoomConflict[]> {
    const dates = [...new Set(rows.map((row) => row.date))].sort()
    if (dates.length === 0) return []
    const held = await this.reservations(client, room, dates, sectionId)
    const conflicts: RoomConflict[] = []
    for (const row of rows) {
      for (const other of held) {
        if (other.date !== row.date || !timesOverlap(other, row)) continue
        // The reservation's own hours: the dialog lists who has the room and when.
        conflicts.push(toConflict(room, other))
      }
      // Two meeting times on the same date can collide with each other.
      for (const other of rows) {
        if (other === row || other.date !== row.date || !timesOverlap(other, row)) continue
        conflicts.push({
          roomId: room.id,
          roomCode: room.code,
          date: row.date,
          startTime: row.startTime,
          endTime: row.endTime,
          subjectName: '',
          sectionLabel: 'This bulk request',
          teacherName: '',
          live: false,
          sectionId,
        })
      }
    }
    return conflicts
  }

  /** Other sections' reservations that overlap one time (no exceptions thrown). */
  async conflictsFor(
    client: PrismaClientLike,
    room: ResolvedRoom,
    candidate: { date: string; startTime: string; endTime: string; sectionId: string; excludeSessionId?: string },
  ): Promise<RoomConflict[]> {
    const held = await this.reservations(
      client,
      room,
      [candidate.date],
      candidate.sectionId,
      candidate.excludeSessionId,
    )
    return held.filter((other) => timesOverlap(other, candidate)).map((other) => toConflict(room, other))
  }

  /** The other classes listed in one room on the given dates (linked or typed by name), not the caller's section. */
  private async reservations(
    client: PrismaClientLike,
    room: ResolvedRoom,
    dates: string[],
    sectionId: string,
    excludeSessionId?: string,
  ): Promise<BookingRow[]> {
    const rows = await this.inPersonClasses(client, [room], dates, sectionId)
    return rows
      .filter((row) => row.id !== excludeSessionId && usesRoom(row, room))
      .sort((left, right) => left.date.localeCompare(right.date) || left.startTime.localeCompare(right.startTime))
  }

  /** Face-to-face classes listed in any of these rooms, by catalog link or by the same typed name. */
  private inPersonClasses(
    client: PrismaClientLike,
    rooms: ReadonlyArray<{ id: string; code: string }>,
    dates: string[],
    excludeSectionId?: string,
  ): Promise<BookingRow[]> {
    if (rooms.length === 0 || dates.length === 0) return Promise.resolve([])
    return client.session.findMany({
      where: {
        date: { in: dates },
        mode: 'in_person',
        ...(excludeSectionId ? { sectionId: { not: excludeSectionId } } : {}),
        section: IN_ACTIVE_SUBJECT,
        OR: [
          { roomId: { in: rooms.map((room) => room.id) } },
          { roomId: null, room: { in: rooms.map((room) => room.code), mode: 'insensitive' } },
        ],
      },
      select: BOOKING_SELECT,
    })
  }

  /**
   * Availability for every active room across the requested windows. `occupied` means another class is
   * listed then. `blocked` (kept for older apps) only means "ask first": the room can still be used.
   */
  private async availabilityForWindows(
    windows: Array<{ date: string; startTime: string; endTime: string }>,
    roomId: string | undefined,
    excludeSectionId: string | undefined,
  ) {
    for (const window of windows) {
      if (window.endTime <= window.startTime) throw new BadRequestException('End time must be after start time')
    }
    return this.prisma.$transaction(async (client) => {
      const rooms = roomId
        ? await client.room.findMany({ where: { id: roomId, isActive: true } })
        : await client.room.findMany({ where: { isActive: true }, orderBy: { code: 'asc' } })
      if (roomId && rooms.length === 0) throw new NotFoundException('Room not found')
      const dates = [...new Set(windows.map((window) => window.date))].sort()
      const classes = await this.inPersonClasses(client, rooms, dates, excludeSectionId)
      return windows.map((window) => ({
        date: window.date,
        startTime: window.startTime,
        endTime: window.endTime,
        rooms: rooms.map((room) => {
          const occupants = classes
            .filter((row) => row.date === window.date && usesRoom(row, room) && timesOverlap(row, window))
            .sort((left, right) => left.startTime.localeCompare(right.startTime))
            .map((row) => ({
              startTime: row.startTime,
              endTime: row.endTime,
              subjectName: row.section.subject.name,
              sectionLabel: sectionLabelOf(row.section),
              teacherName: row.section.teacher.fullName,
              live: Boolean(row.isActive),
              sectionId: row.sectionId,
              reserved: false,
              // Rooms are not reserved. Any class already there is something to confirm before sharing.
              blocking: true,
            }))
          return {
            roomId: room.id,
            code: room.code,
            ...(room.name ? { name: room.name } : {}),
            status: occupants.length > 0 ? ('occupied' as const) : ('available' as const),
            blocked: occupants.length > 0,
            ...(occupants.length > 0 ? { occupants } : {}),
          }
        }),
      }))
    })
  }

  private async assertCodeFree(code: string) {
    const existing = await this.prisma.room.findFirst({
      where: { code: { equals: code, mode: 'insensitive' } },
      select: { id: true },
    })
    if (existing) throw new ConflictException('A room with this code already exists')
  }

  private assertCatalogAdmin(user: RequestUser) {
    if (user.role !== 'super_admin' || user.scope !== 'institution') {
      throw new ForbiddenException('Only the institution super admin can manage the room catalog')
    }
  }

  private present(room: RoomModel, sectionCount?: number) {
    return {
      id: room.id,
      code: room.code,
      ...(room.name ? { name: room.name } : {}),
      ...(room.building ? { building: room.building } : {}),
      ...(room.capacity != null ? { capacity: room.capacity } : {}),
      isActive: room.isActive,
      ...(sectionCount !== undefined ? { sectionCount } : {}),
      createdAt: room.createdAt.toISOString(),
      updatedAt: room.updatedAt.toISOString(),
    }
  }

  private audit(user: RequestUser, action: string, entityId: string, metadata: Prisma.InputJsonObject) {
    void this.prisma.auditLog
      .create({
        data: { actorId: user.id, actorRole: user.role, action, entityType: 'room', entityId, metadata },
      })
      .catch((error: unknown) => {
        this.logger.error(`Could not write the audit entry ${action} for room ${entityId}: ${errorText(error)}`)
      })
  }
}

/** A catalog-linked class belongs to its linked room; a typed one matches a room of the same name. */
function usesRoom(row: { roomId: string | null; room: string | null }, room: { id: string; code: string }): boolean {
  return row.roomId ? row.roomId === room.id : (row.room ?? '').trim().toLowerCase() === room.code.toLowerCase()
}

function toConflict(room: ResolvedRoom, row: BookingRow): RoomConflict {
  return {
    roomId: room.id,
    roomCode: room.code,
    date: row.date,
    startTime: row.startTime,
    endTime: row.endTime,
    subjectName: row.section.subject.name,
    sectionLabel: sectionLabelOf(row.section),
    teacherName: row.section.teacher.fullName,
    live: Boolean(row.isActive),
    sectionId: row.sectionId,
  }
}

/** Older apps show only this message, so it names who is there and when. */
function sharedRoomError(room: ResolvedRoom, conflicts: RoomConflict[]): ConflictException {
  const [first] = conflicts as [RoomConflict, ...RoomConflict[]]
  return new ConflictException({
    message: `${room.code} is already scheduled for ${first.teacherName} (${first.subjectName}) from ${first.startTime} to ${first.endTime}. Confirm to use it anyway, or pick another room or time.`,
    code: 'room_conflict',
    conflicts,
  })
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// Env-tunable kill switch (D-B). Parsed once at module load, mirroring the
// CONCURRENT_SESSION_CONFLICT_DETECTION pattern.
const ROOM_CONFLICT_ENFORCEMENT = (() => {
  const raw = process.env.ROOM_CONFLICT_ENFORCEMENT
  if (raw === undefined || raw === '') return true
  return raw.toLowerCase() !== 'false'
})()
