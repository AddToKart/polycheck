import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { Prisma, Room as RoomModel } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { RequestUser } from '../auth/authenticated-principal'
import { catalogText, NOT_STARTED_SESSION } from '../common/catalog'
import type { CreateRoomDto, RoomAvailabilityBatchDto, RoomAvailabilityQueryDto, UpdateRoomDto } from './dto/room.dto'

/** Candidate room for an occupancy check, resolved against the catalog. */
export interface ResolvedRoom {
  id: string
  code: string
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

type PrismaClientLike = Pick<PrismaService, 'room' | 'session' | 'auditLog'>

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
   * Occupancy gate for session writes (D-B). Throws `409 room_conflict` with
   * the occupying classes unless the caller explicitly acknowledges the
   * overlap (`allowRoomOverlap`, audited). Returns the resolved room so the
   * caller can persist `roomId` + the canonical `room` snapshot.
   */
  async assertAvailable(
    client: PrismaClientLike,
    candidate: {
      roomId?: string | null
      room?: string | null
      date: string
      startTime: string
      endTime: string
      sectionId: string
      excludeSessionId?: string
      mode: string
    },
    allowRoomOverlap: boolean,
    actor: RequestUser,
  ): Promise<ResolvedRoom | null> {
    const resolved = await this.resolve(client, candidate.roomId, candidate.room)
    if (!resolved || candidate.mode === 'online') return resolved
    const conflicts = await this.conflictsFor(client, resolved, candidate)
    if (conflicts.length === 0) return resolved
    if (!ROOM_CONFLICT_ENFORCEMENT) return resolved
    if (!allowRoomOverlap) {
      throw new ConflictException({
        message: `${resolved.code} is already occupied at that time. Use another room, free the slot, or confirm the overlap.`,
        code: 'room_conflict',
        conflicts,
      })
    }
    // Acknowledged overlap: audited, fail-open like every audit write.
    try {
      await client.auditLog.create({
        data: {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'session.room_overlap_acknowledged',
          entityType: 'session',
          entityId: candidate.excludeSessionId ?? candidate.sectionId,
          metadata: {
            roomCode: resolved.code,
            date: candidate.date,
            startTime: candidate.startTime,
            endTime: candidate.endTime,
            conflicts: conflicts.map((conflict) => conflict.sectionId),
          },
        },
      })
    } catch (error) {
      this.logger.error(
        `Could not write the room-overlap audit entry for ${candidate.sectionId}: ${errorText(error)}`,
      )
    }
    return resolved
  }

  /**
   * Bulk counterpart of `conflictsFor`: one DB read per distinct date, then
   * in-memory window math over every generated row, plus overlaps between the
   * request's own rows in the same room.
   */
  async bulkConflicts(
    client: PrismaClientLike,
    room: ResolvedRoom,
    rows: ReadonlyArray<{ date: string; startTime: string; endTime: string }>,
    sectionId: string,
  ): Promise<RoomConflict[]> {
    const dates = [...new Set(rows.map((row) => row.date))].sort()
    if (dates.length === 0) return []
    const sessions = await client.session.findMany({
      where: {
        date: { in: dates },
        mode: 'in_person',
        endedAt: null,
        sectionId: { not: sectionId },
        OR: [
          { roomId: room.id },
          { roomId: null, room: { equals: room.code, mode: 'insensitive' } },
        ],
      },
      select: {
        id: true,
        date: true,
        startTime: true,
        endTime: true,
        isActive: true,
        sectionId: true,
        section: {
          select: {
            section: true,
            course: true,
            teacher: { select: { fullName: true } },
            subject: { select: { name: true } },
          },
        },
      },
    })
    const conflicts: RoomConflict[] = []
    for (const row of rows) {
      for (const session of sessions) {
        if (
          session.date === row.date &&
          session.startTime < row.endTime &&
          row.startTime < session.endTime
        ) {
          conflicts.push({
            roomId: room.id,
            roomCode: room.code,
            date: row.date,
            startTime: row.startTime,
            endTime: row.endTime,
            subjectName: session.section.subject.name,
            sectionLabel: formatSectionLabel(session.section),
            teacherName: session.section.teacher.fullName,
            live: session.isActive,
            sectionId: session.sectionId,
          })
        }
      }
      // Overlaps between the request's own generated rows (two slots on the
      // same date can share a room and collide).
      for (const other of rows) {
        if (other === row) continue
        if (
          other.date === row.date &&
          other.startTime < row.endTime &&
          row.startTime < other.endTime
        ) {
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
    }
    return conflicts
  }

  /** Best-effort audit row for an explicitly acknowledged room overlap. */
  async auditOverlapAcknowledgement(
    user: RequestUser,
    room: ResolvedRoom,
    sectionId: string,
    conflictCount: number,
  ): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          action: 'session.room_overlap_acknowledged',
          entityType: 'section',
          entityId: sectionId,
          metadata: { roomCode: room.code, conflictCount },
        },
      })
    } catch (error) {
      this.logger.error(
        `Could not write the room-overlap audit entry for ${sectionId}: ${errorText(error)}`,
      )
    }
  }

  /** Occupancy conflicts for one resolved room and window (no exceptions). */
  async conflictsFor(
    client: PrismaClientLike,
    room: ResolvedRoom,
    candidate: { date: string; startTime: string; endTime: string; sectionId: string; excludeSessionId?: string },
  ): Promise<RoomConflict[]> {
    const sessions = await client.session.findMany({
      where: {
        date: candidate.date,
        mode: 'in_person',
        endedAt: null,
        sectionId: { not: candidate.sectionId },
        ...(candidate.excludeSessionId ? { id: { not: candidate.excludeSessionId } } : {}),
        OR: [
          { roomId: room.id },
          { roomId: null, room: { equals: room.code, mode: 'insensitive' } },
        ],
      },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        isActive: true,
        sectionId: true,
        section: {
          select: {
            section: true,
            course: true,
            teacher: { select: { fullName: true } },
            subject: { select: { name: true } },
          },
        },
      },
    })
    return sessions
      .filter((session) => session.startTime < candidate.endTime && candidate.startTime < session.endTime)
      .map((session) => ({
        roomId: room.id,
        roomCode: room.code,
        date: candidate.date,
        startTime: session.startTime,
        endTime: session.endTime,
        subjectName: session.section.subject.name,
        sectionLabel: formatSectionLabel(session.section),
        teacherName: session.section.teacher.fullName,
        live: session.isActive,
        sectionId: session.sectionId,
      }))
      .sort((left, right) => left.startTime.localeCompare(right.startTime))
  }

  /**
   * Availability for every active room across the requested windows. One DB
   * read per distinct date, then in-memory window math.
   */
  private async availabilityForWindows(
    windows: Array<{ date: string; startTime: string; endTime: string }>,
    roomId: string | undefined,
    excludeSectionId: string | undefined,
  ) {
    const times = windows.map((window) => {
      if (window.endTime <= window.startTime) {
        throw new BadRequestException('End time must be after start time')
      }
      return window
    })
    return this.prisma.$transaction(async (client) => {
      const rooms = roomId
        ? await client.room.findMany({ where: { id: roomId, isActive: true } })
        : await client.room.findMany({ where: { isActive: true }, orderBy: { code: 'asc' } })
      if (roomId && rooms.length === 0) throw new NotFoundException('Room not found')
      const resolvedRooms = rooms.map((room) => ({ id: room.id, code: room.code, name: room.name ?? undefined }))
      const dates = [...new Set(times.map((window) => window.date))].sort()
      const sessionRows = dates.length
        ? await client.session.findMany({
            where: {
              date: { in: dates },
              mode: 'in_person',
              endedAt: null,
              ...(excludeSectionId ? { sectionId: { not: excludeSectionId } } : {}),
              OR: [
                { roomId: { in: resolvedRooms.map((room) => room.id) } },
                { roomId: null, room: { in: resolvedRooms.map((room) => room.code), mode: 'insensitive' } },
              ],
            },
            select: {
              roomId: true,
              room: true,
              date: true,
              startTime: true,
              endTime: true,
              isActive: true,
              sectionId: true,
              section: {
                select: {
                  section: true,
                  course: true,
                  teacher: { select: { fullName: true } },
                  subject: { select: { name: true } },
                },
              },
            },
          })
        : []
      return times.map((window) => ({
        date: window.date,
        startTime: window.startTime,
        endTime: window.endTime,
        rooms: resolvedRooms.map((room) => {
          const occupants = sessionRows
            .filter(
              (session) =>
                session.date === window.date &&
                (session.roomId
                  ? session.roomId === room.id
                  : (session.room ?? '').trim().toLowerCase() === room.code.toLowerCase()) &&
                session.startTime < window.endTime &&
                window.startTime < session.endTime,
            )
            .map((session) => ({
              startTime: session.startTime,
              endTime: session.endTime,
              subjectName: session.section.subject.name,
              sectionLabel: formatSectionLabel(session.section),
              teacherName: session.section.teacher.fullName,
              live: session.isActive,
              sectionId: session.sectionId,
            }))
            .sort((left, right) => left.startTime.localeCompare(right.startTime))
          return {
            roomId: room.id,
            code: room.code,
            ...(room.name ? { name: room.name } : {}),
            status: occupants.length > 0 ? ('occupied' as const) : ('available' as const),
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

  private present(
    room: RoomModel,
    sectionCount?: number,
  ) {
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

function formatSectionLabel(section: { section: string; course: string | null }): string {
  // Mirrors `formatSectionHeading` from @polycheck/shared without the import
  // cycle risk; degrade to the bare section label when no course is set.
  return section.course ? `${section.course} ${section.section}` : section.section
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

/** Exposed for the sessions service' bulk gate. */
export function ROOM_CONFLICT_ENFORCEMENT_ACTIVE(): boolean {
  return ROOM_CONFLICT_ENFORCEMENT
}
