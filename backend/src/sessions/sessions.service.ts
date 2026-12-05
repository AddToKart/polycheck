import { assertInPersonTimingAllowed, assertOnlineTimingAllowed, readQrTimingPolicy } from '../common/qr-timing-policy'
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'
import {
  decodePinHashRecord,
  formatCampusDate,
  formatDisplayDate,
  parseTerm,
  sessionTimeIssue,
} from '@polycheck/shared'
import type { RescheduleSessionDto } from './dto/reschedule-session.dto'
import type { CancelSessionDto } from './dto/cancel-session.dto'
import { verifyQRTokenNative } from '@polycheck/shared/token-node'
import { attestActivatedQr, qrIssuerPublicKey } from '../attendance/qr-activation-proof'
import { IN_ACTIVE_SUBJECT } from '../common/active-subject'
import { PrismaService } from '../prisma/prisma.service'
import type { RequestUser } from '../auth/authenticated-principal'
import type { ActivateSessionDto, CreateBulkSessionsDto, CreateSessionDto } from './dto/create-session.dto'
import { AttendanceGateway } from '../realtime/attendance.gateway'
import { RedisService } from '../infrastructure/redis.service'
import { Prisma, type Session, type SessionMode } from '../prisma/client'
import { ErrorCode } from '../common/constants/error-codes'
import { defaultCampus, haversineDistance } from '@polycheck/shared'
import type { FinaleCountStatus } from '@polycheck/shared'
import { parseIsoDate } from '../common/utils/iso-date'
import { sessionDurationMinutes } from '../common/utils/session-time'
import { adminSessionWhere, assertSectionInAdminScope } from '../common/admin-scope'
import { lockStudentSection } from '../common/student-section-lock'
import { NotificationsService } from '../notifications/notifications.service'
import { RoomsService, type ResolvedRoom, type RoomConflict } from '../rooms/rooms.service'
import { meetingForNewClass, notifyOnlineClassLink } from '../common/meeting'
import { resolveSessionAttendance } from '../attendance/resolution'
import { presidentSigningKey } from '../attendance/session-signing-key'
import { presidentSessionKeyPair } from './president-signer'

const AUTO_END_LOCK_TTL_SECONDS = 5 * 60
const MAX_QR_VALIDITY_MINUTES = 15
const MAX_QR_GRACE_MINUTES = 60
const MIN_ONLINE_QR_VALIDITY_SECONDS = 60
// Online checkpoints run on a timer the professor picks (1 to 60 minutes); a start-of-class grace is optional.
const MAX_ONLINE_QR_VALIDITY_SECONDS = 60 * 60
const DEFAULT_ONLINE_START_VALIDITY_SECONDS = 10 * 60
const DEFAULT_ONLINE_START_GRACE_MINUTES = 0
const DEFAULT_ONLINE_END_VALIDITY_SECONDS = 10 * 60
const ONLINE_AUTO_END_BUFFER_MINUTES = 15
const ABSENT_NOTIFICATION_BATCH_SIZE = 10
// A year of weekly classes is saved in one transaction, so the room check and the inserts cannot be split.
const BULK_TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 60_000 }
// Cache-hygiene lease only. Scan authorization always re-reads PostgreSQL, so
// lease expiry cannot make a stale cached key or session state authoritative.
const KEY_ROTATION_LOCK_TTL_SECONDS = 10

// V4 anti-ghost-professor policy (see plan/vulnerability-hardening-plan.md):
// in-person activations may carry the teacher's current fix; the class only
// proceeds when they are inside the geofence floor. Absent coordinates keep
// today's behavior (offline-first activation), and online sessions never
// consult a location (RA 10173).
const TEACHER_ACTIVATION_LOCATION_ENFORCEMENT = envFlag(process.env.TEACHER_ACTIVATION_LOCATION_ENFORCEMENT, true)
const TEACHER_ACTIVATION_TOLERANCE_METERS = positiveInt(process.env.TEACHER_ACTIVATION_TOLERANCE_METERS, 150)

function positiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function envFlag(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw === '') return fallback
  if (raw.toLowerCase() === 'true') return true
  if (raw.toLowerCase() === 'false') return false
  return fallback
}

export interface ActivationHooks {
  /** Extra columns written by the same claim that activates the session. */
  claimData?: Prisma.SessionUpdateManyMutationInput
  beforeClaim?: (tx: Prisma.TransactionClient) => Promise<void>
  /** Runs after the roster rows exist, before the transaction commits. */
  afterSeed?: (tx: Prisma.TransactionClient) => Promise<void>
}

/** A class area centred farther than this from the campus is not on campus. */
const CAMPUS_AREA_METERS = 500
/** A classroom needs 30 to 50 metres; anything past this is unusually generous. */
const USUAL_CLASS_RADIUS_METERS = 150

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: AttendanceGateway,
    private readonly redis: RedisService,
    private readonly rooms: RoomsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async findAll(user: RequestUser, sectionId?: string, term?: string) {
    const scope = await this.listScope(user, sectionId)
    const where = term && term !== 'all' ? await this.inTerm(scope, term) : scope
    const sessions = await this.prisma.session.findMany({
      where,
      orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
    })
    return this.presentMany(sessions, user)
  }

  /**
   * Narrows a class list to one term, by its section's semester (the same reading as the websites' term filter).
   * The list used to come whole and be filtered on the device, which grew every week.
   */
  private async inTerm(scope: Prisma.SessionWhereInput, term: string): Promise<Prisma.SessionWhereInput> {
    const sections = await this.prisma.section.findMany({
      where: { sessions: { some: scope } },
      select: { id: true, semester: true },
    })
    const ids = sections.filter((section) => parseTerm(section.semester)?.key === term).map((section) => section.id)
    return { AND: [scope, { sectionId: { in: ids } }] }
  }

  async findPage(user: RequestUser, sectionId: string | undefined, pagination: { limit: number; offset: number }) {
    const where = await this.listScope(user, sectionId)
    const [sessions, total] = await Promise.all([
      this.prisma.session.findMany({
        where,
        orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
        take: pagination.limit,
        skip: pagination.offset,
      }),
      this.prisma.session.count({ where }),
    ])
    return {
      data: await this.presentMany(sessions, user),
      total,
      limit: pagination.limit,
      offset: pagination.offset,
      hasMore: pagination.offset + sessions.length < total,
    }
  }

  async findOne(id: string, user: RequestUser) {
    const session = await this.prisma.session.findUnique({ where: { id } })
    if (!session) throw new NotFoundException('Session not found')
    await this.assertAccess(session.sectionId, user, session.teacherId)
    return this.present(session, await this.teacherPublicKey(session.teacherId), user.role === 'teacher')
  }

  async create(dto: CreateSessionDto, user: RequestUser) {
    this.assertDate(dto.date, 'date')
    if (dto.rescheduledFromDate) this.assertDate(dto.rescheduledFromDate, 'rescheduledFromDate')
    this.assertClassWindow(dto.startTime, dto.endTime)
    const mode: SessionMode = dto.mode ?? 'in_person'
    this.assertModeShape(mode, dto.geofence)
    this.assertOnlineTimingDefaults(dto)
    const {
      geofence,
      subjectName: _ignoredSubjectName,
      qrValidityMinutes,
      gracePeriodMinutes,
      startQrValiditySeconds,
      startGraceMinutes,
      endQrValiditySeconds,
      mode: _mode,
      // Not a column (saved as one, the class failed to save). It only confirms sharing a busy room.
      allowRoomOverlap,
      // Older apps still send it; rooms are no longer reserved.
      reserveRoom: _reserveRoom,
      onlinePlatform,
      meetingLink,
      ...data
    } = dto
    const meeting = meetingForNewClass(mode, { onlinePlatform, meetingLink })
    const timing = await readQrTimingPolicy(this.prisma)
    const onlineDefaults = this.onlineTimingColumns(mode, {
      startQrValiditySeconds,
      startGraceMinutes,
      endQrValiditySeconds,
    })
    // Authorization and creation share one transaction so a concurrent removal
    // or permission revocation cannot slip between the authorization reads and
    // the session insert.
    // A president's session is marked present by location when they start it,
    // so it needs a class area.
    if (user.role === 'student' && mode !== 'in_person') {
      throw new BadRequestException('A section president can only create in-person sessions')
    }
    // Two classes of one section cannot overlap on the same day: students would have two attendance
    // windows open for the same class. An exact duplicate is still refused by the database itself.
    await this.assertNoOverlapInSection(dto.sectionId, dto.date, dto.startTime, dto.endTime)
    let sharedRoom: ResolvedRoom | null = null
    const { session, teacherId } = await this.prisma.$transaction(async (tx) => {
      if (user.role === 'student') await lockStudentSection(tx, user.id, dto.sectionId)
      const authorized = await this.authorizeCreator(dto.sectionId, user, tx)
      // Room catalog link. A room another section already uses then is shared only after the professor
      // confirms, and that is audited. The room stays locked until this class is saved. Online sessions
      // never consult the room.
      const resolvedRoom = await this.rooms.assertAvailable(tx, {
        roomId: dto.roomId,
        room: dto.room,
        date: dto.date,
        startTime: dto.startTime,
        endTime: dto.endTime,
        sectionId: dto.sectionId,
        mode,
        allowOverlap: allowRoomOverlap,
      })
      sharedRoom = resolvedRoom
      let created = await this.createSessionOrThrowConflict(tx, {
        ...data,
        mode,
        subjectName: authorized.subjectName,
        teacherId: authorized.teacherId,
        ...(resolvedRoom ? { roomId: resolvedRoom.id, room: resolvedRoom.code } : { roomId: null }),
        ...meeting,
        // Timing defaults — the authoritative values are set at QR generation time
        qrValidityMinutes: timing.locked ? timing.validityMinutes : (qrValidityMinutes ?? timing.validityMinutes),
        gracePeriodMinutes: timing.locked ? timing.graceMinutes : (gracePeriodMinutes ?? timing.graceMinutes),
        ...onlineDefaults,
        geofenceLatitude: geofence?.latitude ?? null,
        geofenceLongitude: geofence?.longitude ?? null,
        geofenceRadiusMeters: geofence?.radiusMeters ?? null,
      })
      if (user.role === 'student' && authorized.permission) {
        // Take one of the allowed sessions; the condition makes it atomic.
        const used = await tx.sessionPermission.updateMany({
          where: {
            id: authorized.permission.id,
            isActive: true,
            expiresAt: { gt: new Date() },
            sessionsUsed: { lt: authorized.permission.sessionLimit },
          },
          data: { sessionsUsed: { increment: 1 } },
        })
        if (used.count !== 1) throw new ForbiddenException('An active president session permission is required')
        created = await tx.session.update({
          where: { id: created.id },
          data: { hostStudentId: user.id, hostPublicKey: presidentSessionKeyPair(created.id).publicKey },
        })
      }
      return { session: created, teacherId: authorized.teacherId }
    })
    this.realtime.emitSessionState(session, 'created')
    const shared = sharedRoom as ResolvedRoom | null
    if (shared?.overlaps?.length) await this.rooms.auditOverlap(user, shared, shared.overlaps, [session.id])
    await this.reportUnusualClassArea([session], user)
    await notifyOnlineClassLink(this.prisma, this.notifications, [session], (message) =>
      Logger.warn(message, 'SessionsService'),
    )
    return this.present(session, await this.teacherPublicKey(teacherId), user.role !== 'student')
  }

  async createBulk(dto: CreateBulkSessionsDto, user: RequestUser) {
    const mode: SessionMode = dto.mode ?? 'in_person'
    this.assertModeShape(mode, dto.geofence)
    this.assertOnlineTimingDefaults(dto)
    const meeting = meetingForNewClass(mode, dto)
    const bulkWindows = this.resolveBulkWindows(dto)
    const section = await this.assertTeacherOwnsSection(dto.sectionId, user.id)
    const start = this.assertDate(dto.startDate, 'startDate')
    const end = this.assertDate(dto.endDate, 'endDate')
    if (end < start) throw new BadRequestException('End date must be on or after start date')
    if ((end.getTime() - start.getTime()) / 86_400_000 > 366) {
      throw new BadRequestException('Bulk creation is limited to one year')
    }

    const rows = this.expandBulkWindows(bulkWindows, start, end)
    this.assertBulkRowsDoNotOverlap(rows)
    const dates = [...new Set(rows.map((row) => row.date))].sort()

    const existing = await this.prisma.session.findMany({
      where: { sectionId: dto.sectionId, date: { in: dates } },
      select: { date: true },
    })
    if (existing.length) {
      const conflictDates = existing
        .map((session) => session.date)
        .slice(0, 10)
        .join(', ')
      const suffix = existing.length > 10 ? ` and ${existing.length - 10} more` : ''
      throw new ConflictException(`Sessions already exist on ${conflictDates}${suffix}`)
    }

    const timing = await readQrTimingPolicy(this.prisma)
    const onlineDefaults = this.onlineTimingColumns(mode, {
      startQrValiditySeconds: dto.startQrValiditySeconds,
      startGraceMinutes: dto.startGraceMinutes,
      endQrValiditySeconds: dto.endQrValiditySeconds,
    })
    let sessions: Session[]
    let bulkRoom: ResolvedRoom | null = null
    let bulkOverlaps: RoomConflict[] = []
    try {
      sessions = await this.prisma.$transaction(async (tx) => {
        const resolvedRoom = await this.rooms.resolve(tx, dto.roomId, dto.room)
        // Every meeting is checked before any is saved: classes other sections have in the room, and the
        // request's own meeting times against each other. A clash needs the professor's confirmation.
        if (resolvedRoom && mode !== 'online') {
          bulkRoom = resolvedRoom
          bulkOverlaps = await this.rooms.assertAllAvailable(
            tx,
            resolvedRoom,
            rows,
            dto.sectionId,
            dto.allowRoomOverlap,
          )
        }
        const created: Session[] = []
        for (const row of rows) {
          created.push(
            await tx.session.create({
              data: {
                sectionId: dto.sectionId,
                subjectName: section.subject.name,
                mode,
                date: row.date,
                startTime: row.startTime,
                endTime: row.endTime,
                ...(resolvedRoom
                  ? { roomId: resolvedRoom.id, room: resolvedRoom.code }
                  : { roomId: null, room: dto.room }),
                ...meeting,
                // Timing defaults — the authoritative values are set at QR generation time
                qrValidityMinutes: timing.locked
                  ? timing.validityMinutes
                  : (dto.qrValidityMinutes ?? timing.validityMinutes),
                gracePeriodMinutes: timing.locked
                  ? timing.graceMinutes
                  : (dto.gracePeriodMinutes ?? timing.graceMinutes),
                ...onlineDefaults,
                teacherId: user.id,
                geofenceLatitude: dto.geofence?.latitude ?? null,
                geofenceLongitude: dto.geofence?.longitude ?? null,
                geofenceRadiusMeters: dto.geofence?.radiusMeters ?? null,
              },
            }),
          )
        }
        return created
      }, BULK_TRANSACTION_OPTIONS)
    } catch (error) {
      if (this.isUniqueConflict(error)) {
        throw new ConflictException('One or more sessions already exist for the selected date and time')
      }
      throw error
    }
    for (const session of sessions) this.realtime.emitSessionState(session, 'created')
    const sharedBulk = bulkRoom as ResolvedRoom | null
    if (sharedBulk && bulkOverlaps.length > 0) {
      await this.rooms.auditOverlap(
        user,
        sharedBulk,
        bulkOverlaps,
        sessions.map((created) => created.id),
      )
    }
    await this.reportUnusualClassArea(sessions, user)
    await notifyOnlineClassLink(this.prisma, this.notifications, sessions, (message) =>
      Logger.warn(message, 'SessionsService'),
    )
    const publicKey = await this.teacherPublicKey(user.id)
    return sessions.map((session) => this.present(session, publicKey, true))
  }

  /**
   * Bulk creation accepts two shapes. The slot-aware shape (one entry per
   * class meeting, each with its own weekday and times) wins whenever it is
   * present and non-empty — legacy `daysOfWeek` / `startTime` / `endTime` are
   * then ignored even if sent. Without slots the legacy single-pair shape is
   * required and behaves exactly as before (the Android composer still sends
   * it). Shape validation runs before any database read.
   */
  private resolveBulkWindows(dto: CreateBulkSessionsDto) {
    if (dto.slots?.length) {
      for (const slot of dto.slots) this.assertClassWindow(slot.startTime, slot.endTime)
      return dto.slots.map((slot) => ({
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
      }))
    }

    if (!dto.daysOfWeek?.length || !dto.startTime || !dto.endTime) {
      throw new BadRequestException('Provide either class slots or daysOfWeek with startTime and endTime')
    }
    this.assertClassWindow(dto.startTime, dto.endTime)
    return dto.daysOfWeek.map((day) => ({
      day,
      startTime: dto.startTime as string,
      endTime: dto.endTime as string,
    }))
  }

  /**
   * Sweeps each window's weekday over [start, end], keeping the slot's own
   * times. Identical (date, startTime, endTime) rows are emitted once so two
   * overlapping slots cannot insert duplicates within the same request.
   */
  private expandBulkWindows(
    windows: Array<{ day: string; startTime: string; endTime: string }>,
    start: Date,
    end: Date,
  ) {
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    const rows: Array<{ date: string; startTime: string; endTime: string }> = []
    const seen = new Set<string>()
    for (const window of windows) {
      for (const cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
        if (dayNames[cursor.getUTCDay()] !== window.day) continue
        const date = cursor.toISOString().slice(0, 10)
        const key = `${date}|${window.startTime}|${window.endTime}`
        if (seen.has(key)) continue
        seen.add(key)
        rows.push({ date, startTime: window.startTime, endTime: window.endTime })
      }
    }
    if (rows.length === 0) throw new BadRequestException('No session dates match the selected days')
    return rows
  }

  /** The generated meetings of one request must not overlap each other on the same date. */
  private assertBulkRowsDoNotOverlap(rows: Array<{ date: string; startTime: string; endTime: string }>) {
    for (let first = 0; first < rows.length; first++) {
      for (let second = first + 1; second < rows.length; second++) {
        const left = rows[first]!
        const right = rows[second]!
        if (left.date === right.date && left.startTime < right.endTime && right.startTime < left.endTime) {
          throw new BadRequestException(
            `Two of these class meetings overlap on ${left.date} (${left.startTime}–${left.endTime} and ${right.startTime}–${right.endTime})`,
          )
        }
      }
    }
  }

  /** Refuses a class that overlaps another of the same section on the same day. */
  private async assertNoOverlapInSection(
    sectionId: string,
    date: string,
    startTime: string,
    endTime: string,
    excludeSessionId?: string,
  ) {
    const others = await this.prisma.session.findMany({
      where: { sectionId, date, ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}) },
      select: { startTime: true, endTime: true },
    })
    const clash = others.find((other) => other.startTime < endTime && startTime < other.endTime)
    if (clash) {
      throw new ConflictException({
        message: `This section already has a class from ${clash.startTime} to ${clash.endTime} on ${date}, which overlaps this time.`,
        code: 'section_session_overlap',
      })
    }
  }

  /**
   * Moves a class that has not started. The first date, time and room it had are kept so every screen
   * can label it Rescheduled; putting those back removes the label.
   */
  async reschedule(id: string, dto: RescheduleSessionDto, user: RequestUser) {
    this.assertDate(dto.date, 'date')
    this.assertClassWindow(dto.startTime, dto.endTime)
    const session = await this.prisma.session.findUnique({
      where: { id },
      include: { _count: { select: { attendanceRecords: true } } },
    })
    if (!session) throw new NotFoundException('Session not found')
    if (user.role !== 'teacher' || session.teacherId !== user.id) {
      throw new ForbiddenException('You can only reschedule your own sessions')
    }
    const { _count, ...current } = session
    const started = Boolean(
      current.isActive ||
      current.endedAt ||
      current.qrToken ||
      current.startQrToken ||
      current.endQrToken ||
      current.autoEndAt ||
      _count.attendanceRecords > 0,
    )
    if (started) {
      throw new ConflictException({
        message: 'This class already has attendance or has been started, so it can no longer be moved.',
        code: 'session_already_started',
      })
    }

    const requestedRoom = dto.room === undefined ? current.room : dto.room.trim() || null
    await this.assertNoOverlapInSection(current.sectionId, dto.date, dto.startTime, dto.endTime, id)
    let sharedRoom: ResolvedRoom | null = null
    try {
      await this.prisma.$transaction(async (tx) => {
        // Another section's class in the moved room and time needs confirming; the class never clashes with itself.
        const resolvedRoom = await this.rooms.assertAvailable(tx, {
          roomId: dto.roomId,
          room: requestedRoom,
          date: dto.date,
          startTime: dto.startTime,
          endTime: dto.endTime,
          sectionId: current.sectionId,
          excludeSessionId: id,
          mode: current.mode,
          allowOverlap: dto.allowRoomOverlap,
        })
        sharedRoom = resolvedRoom
        const room = resolvedRoom ? resolvedRoom.code : requestedRoom
        const moved =
          dto.date !== current.date || dto.startTime !== current.startTime || dto.endTime !== current.endTime
        if (!moved && room === current.room) {
          throw new BadRequestException('Change the date, time or room first')
        }
        // A new date cannot be in the past. Fixing the room of an older, unused class stays possible.
        if (moved && dto.date < formatCampusDate()) {
          throw new BadRequestException('A class cannot be moved to a past date')
        }

        const [originalStart, originalEnd] = current.originalScheduleTime?.split(' - ') ?? [
          current.startTime,
          current.endTime,
        ]
        const originalDate = current.rescheduledFromDate ?? current.date
        const originalRoom = current.rescheduledFromDate ? current.originalRoom : current.room
        const backToOriginal =
          dto.date === originalDate &&
          dto.startTime === originalStart &&
          dto.endTime === originalEnd &&
          (room ?? '') === (originalRoom ?? '')

        // The same conditions again in the write, so a class started a moment ago is not moved.
        const updated = await tx.session.updateMany({
          where: { id, isActive: false, endedAt: null, qrToken: null, startQrToken: null, endQrToken: null },
          data: {
            date: dto.date,
            startTime: dto.startTime,
            endTime: dto.endTime,
            room,
            roomId: resolvedRoom?.id ?? null,
            isRescheduled: !backToOriginal,
            rescheduledFromDate: backToOriginal ? null : originalDate,
            originalScheduleTime: backToOriginal ? null : `${originalStart} - ${originalEnd}`,
            originalRoom: backToOriginal ? null : originalRoom,
          },
        })
        if (updated.count !== 1) throw new ConflictException('This class has just started and can no longer be moved')
        // Moving a class is written down with where it was and where it went, in the same transaction: a
        // class cannot move without leaving a trace the administrator can read.
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            action: 'session.rescheduled',
            entityType: 'session',
            entityId: id,
            metadata: {
              subject: current.subjectName,
              from: { date: current.date, startTime: current.startTime, endTime: current.endTime, room: current.room },
              to: { date: dto.date, startTime: dto.startTime, endTime: dto.endTime, room },
            },
          },
        })
      })
    } catch (error) {
      if (this.isUniqueConflict(error)) {
        throw new ConflictException('This section already has a session on that date and time')
      }
      throw error
    }
    const saved = await this.prisma.session.findUniqueOrThrow({ where: { id } })
    const shared = sharedRoom as ResolvedRoom | null
    if (shared?.overlaps?.length) await this.rooms.auditOverlap(user, shared, shared.overlaps, [id])
    await this.notifyEnrolledStudents(saved.sectionId, {
      type: 'session_rescheduled',
      title: 'Class moved',
      body: `${saved.subjectName} now meets on ${formatDisplayDate(saved.date)}, ${saved.startTime}–${saved.endTime}${
        saved.room ? ` in ${saved.room}` : ''
      }.`,
      link: '/student/schedule',
    })
    this.realtime.emitSessionState(saved, 'rescheduled')
    return this.present(saved, await this.teacherPublicKey(saved.teacherId), true)
  }

  /**
   * Cancels a class that has not started. Only its professor may, a reason is required, and nothing is
   * left behind but the audit entry (written in the same transaction, so a class cannot disappear
   * without it) that the institution administrator reads. A class with attendance, photos or scans is
   * refused: it happened, and its records stay.
   */
  async cancel(id: string, dto: CancelSessionDto, user: RequestUser) {
    const session = await this.prisma.session.findUnique({
      where: { id },
      include: {
        section: { select: { section: true, course: true } },
        _count: { select: { attendanceRecords: true, scanAttempts: true, proofsOfClass: true } },
      },
    })
    if (!session) throw new NotFoundException('Session not found')
    if (user.role !== 'teacher' || session.teacherId !== user.id) {
      throw new ForbiddenException('You can only cancel your own sessions')
    }
    const { _count } = session
    const begun = Boolean(
      session.isActive ||
      session.endedAt ||
      session.qrToken ||
      session.startQrToken ||
      session.endQrToken ||
      session.autoEndAt ||
      _count.attendanceRecords > 0 ||
      _count.scanAttempts > 0 ||
      _count.proofsOfClass > 0,
    )
    if (begun) {
      throw new ConflictException({
        message: 'This class has attendance or has been started, so it cannot be cancelled.',
        code: 'session_already_started',
      })
    }
    const sectionLabel = session.section.course
      ? `${session.section.course} ${session.section.section}`
      : session.section.section
    await this.prisma.$transaction(async (tx) => {
      // The same conditions again in the delete, so a class started a moment ago is not removed.
      const removed = await tx.session.deleteMany({
        where: {
          id,
          teacherId: user.id,
          isActive: false,
          endedAt: null,
          qrToken: null,
          startQrToken: null,
          endQrToken: null,
          autoEndAt: null,
          attendanceRecords: { none: {} },
          scanAttempts: { none: {} },
          proofsOfClass: { none: {} },
        },
      })
      if (removed.count !== 1) {
        throw new ConflictException({
          message: 'This class has just started and can no longer be cancelled.',
          code: 'session_already_started',
        })
      }
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          action: 'session.cancelled',
          entityType: 'session',
          entityId: id,
          metadata: {
            subject: session.subjectName,
            section: sectionLabel,
            date: session.date,
            startTime: session.startTime,
            endTime: session.endTime,
            room: session.room,
            mode: session.mode,
            reason: dto.reason,
          },
        },
      })
    })
    await this.notifyEnrolledStudents(session.sectionId, {
      type: 'session_cancelled',
      title: 'Class cancelled',
      body: `${session.subjectName} on ${formatDisplayDate(session.date)}, ${session.startTime}–${session.endTime} is cancelled. Reason: ${dto.reason}`,
      link: '/student/schedule',
    })
    this.realtime.emitSessionState(session, 'updated')
    return { id, cancelled: true }
  }

  /** Tells every enrolled student. Best effort: the class is already changed, and a missed note must not undo it. */
  private async notifyEnrolledStudents(
    sectionId: string,
    input: { type: 'session_cancelled' | 'session_rescheduled'; title: string; body: string; link: string },
  ) {
    if (!this.notifications) return
    try {
      const enrollments = await this.prisma.enrollment.findMany({
        where: { sectionId },
        select: { studentId: true },
        take: 1000,
      })
      await Promise.all(enrollments.map((row) => this.notifications!.notify(row.studentId, input)))
    } catch (error) {
      Logger.warn(
        `Could not tell the students of section ${sectionId}: ${error instanceof Error ? error.message : 'unknown'}`,
        'SessionsService',
      )
    }
  }

  /**
   * Notes a class whose attendance area is away from campus, or much wider than a classroom needs.
   * Nothing is refused: the administrator sees it highlighted in the Audit Log. One entry per
   * request, and it fails open because the classes are already saved.
   */
  private async reportUnusualClassArea(sessions: Session[], user: RequestUser) {
    const session = sessions[0]
    if (!session || session.mode === 'online') return
    const { geofenceLatitude: latitude, geofenceLongitude: longitude, geofenceRadiusMeters } = session
    if (latitude == null || longitude == null) return
    try {
      const [campusLongitude, campusLatitude] = defaultCampus.center
      const distanceMeters = Math.round(haversineDistance(latitude, longitude, campusLatitude, campusLongitude))
      const radiusMeters = geofenceRadiusMeters ?? 0
      const action =
        distanceMeters > CAMPUS_AREA_METERS
          ? 'session.geofence_off_campus'
          : radiusMeters > USUAL_CLASS_RADIUS_METERS
            ? 'session.geofence_wide'
            : null
      if (!action) return
      await this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          action,
          entityType: 'session',
          entityId: session.id,
          metadata: { distanceMeters, radiusMeters, meetings: sessions.length, sectionId: session.sectionId },
        },
      })
    } catch (error) {
      Logger.error(
        `Could not note the class area of session ${session.id}: ${error instanceof Error ? error.message : 'unknown'}`,
        'SessionsService',
      )
    }
  }

  async activate(id: string, dto: ActivateSessionDto, user: RequestUser) {
    // Numeric caps are mode-independent and guarded before any database read so
    // an invalid activation can never touch persisted session state.
    if (
      (dto.validityMinutes !== undefined && dto.validityMinutes > MAX_QR_VALIDITY_MINUTES) ||
      (dto.gracePeriodMinutes ?? 0) > MAX_QR_GRACE_MINUTES
    ) {
      throw new BadRequestException('QR validity is limited to 15 minutes and grace to 60 minutes')
    }
    const session = await this.prisma.session.findUnique({ where: { id } })
    if (!session) throw new NotFoundException('Session not found')
    await this.assertTeacherOwnsSection(session.sectionId, user.id)
    if (session.mode !== 'online') {
      if (dto.checkpoint === 'end') {
        throw new BadRequestException('End-of-class checkpoints are only available for online sessions')
      }
      if (session.isActive || session.endedAt || session.qrToken) {
        throw new ConflictException('Session is already active or was already ended')
      }
    }
    const teacher = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { teacherPublicKey: true, attendanceQrKeyVersion: true },
    })
    if (!teacher?.teacherPublicKey)
      throw new BadRequestException('Provision a teacher signing key before activating a session')
    // V4: in-person activations may carry the teacher's fix; off-campus
    // activations must be explicitly overridden and are audited. Online
    // sessions are zero-GPS (RA 10173) and never consult a location.
    if (session.mode === 'in_person') {
      await this.assertTeacherAtClassroom(session, dto, user)
    }
    const proofKeyVersion = dto.offlineProof === true ? teacher.attendanceQrKeyVersion : undefined
    if (session.mode === 'online') {
      return this.activateOnlineCheckpoint(session, dto, user, teacher.teacherPublicKey, proofKeyVersion)
    }
    return this.activateInPerson(session, dto, user, teacher.teacherPublicKey, {}, proofKeyVersion)
  }

  /**
   * V4 anti-ghost-professor gate. Only runs for in-person sessions: an absent
   * fix (offline activation, permission denied) keeps today's behavior, and a
   * fix inside the geofence floor proceeds silently. An off-campus fix is
   * refused with a typed 409 unless the teacher explicitly overrides — the
   * override is recorded in the audit log (fail-open).
   */
  private async assertTeacherAtClassroom(session: Session, dto: ActivateSessionDto, user: RequestUser) {
    if (!TEACHER_ACTIVATION_LOCATION_ENFORCEMENT) return
    if (dto.latitude === undefined || dto.longitude === undefined) return
    if (session.geofenceLatitude === null || session.geofenceLongitude === null) return
    const radius = session.geofenceRadiusMeters ?? 0
    const allowedDistanceMeters = Math.max(radius, TEACHER_ACTIVATION_TOLERANCE_METERS)
    const distanceMeters = haversineDistance(
      dto.latitude,
      dto.longitude,
      session.geofenceLatitude,
      session.geofenceLongitude,
    )
    if (distanceMeters <= allowedDistanceMeters) return

    if (dto.overrideTeacherLocation === true) {
      try {
        await this.prisma.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            action: 'session.activation_override',
            entityType: 'session',
            entityId: session.id,
            metadata: {
              subjectName: session.subjectName,
              date: session.date,
              distanceMeters: Math.round(distanceMeters),
              allowedDistanceMeters,
              geofenceRadiusMeters: radius,
              override: true,
            },
          },
        })
      } catch (error) {
        // Fail-open audit policy: the confirmed activation must still proceed;
        // the audit miss is observable in logs.
        Logger.error(
          `Could not write activation-override audit for session ${session.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
          'SessionsService',
        )
      }
      return
    }

    throw new ConflictException({
      message: 'Your location is far outside the classroom geofence. Confirm in-person activation to proceed.',
      code: ErrorCode.TEACHER_LOCATION_OUTSIDE_GEOFENCE,
      distanceMeters: Math.round(distanceMeters),
      allowedDistanceMeters,
      geofenceRadiusMeters: radius,
      canRequestOverride: true,
    })
  }

  /**
   * Also used by `PresidentHostService`, which passes `hooks` to record the
   * president's signing key and attendance in the same transaction. A
   * professor's activation passes none.
   */
  async activateInPerson(
    session: Session,
    dto: ActivateSessionDto,
    user: RequestUser,
    teacherPublicKey: string,
    hooks: ActivationHooks = {},
    proofKeyVersion?: number,
  ) {
    if (dto.validityMinutes === undefined) {
      throw new BadRequestException('validityMinutes is required for in-person sessions')
    }
    if (dto.checkpoint === 'end') {
      throw new BadRequestException('End-of-class checkpoints are only available for online sessions')
    }
    if (dto.validityMinutes > MAX_QR_VALIDITY_MINUTES || (dto.gracePeriodMinutes ?? 0) > MAX_QR_GRACE_MINUTES) {
      throw new BadRequestException('QR validity is limited to 15 minutes and grace to 60 minutes')
    }
    if (session.isActive || session.endedAt || session.qrToken) {
      throw new ConflictException('Session is already active or was already ended')
    }
    const payload = verifyQRTokenNative(dto.token, teacherPublicKey)
    if (!payload) throw new BadRequestException('QR token signature is invalid')
    if (payload.mode === 'online' || payload.checkpoint) {
      throw new BadRequestException('QR token does not belong to an in-person session')
    }
    if (payload.sessionId !== session.id || payload.sectionId !== session.sectionId || payload.teacherId !== user.id) {
      throw new BadRequestException('QR token does not belong to this session')
    }
    // Grace period is configurable at generation time; fall back to the session default
    const gracePeriodMinutes = dto.gracePeriodMinutes ?? session.gracePeriodMinutes
    if (gracePeriodMinutes > MAX_QR_GRACE_MINUTES)
      throw new BadRequestException('QR grace period is limited to 60 minutes')
    if (payload.validityMinutes !== dto.validityMinutes || payload.gracePeriodMinutes !== gracePeriodMinutes) {
      throw new BadRequestException('QR token timing does not match the session')
    }
    assertInPersonTimingAllowed(await readQrTimingPolicy(this.prisma), dto.validityMinutes, gracePeriodMinutes)
    if (!Number.isFinite(payload.issuedAt) || payload.issuedAt > Date.now() + 5 * 60_000) {
      throw new BadRequestException('QR token issuedAt is invalid')
    }
    const receivedAt = new Date()
    const expired = receivedAt.getTime() > payload.issuedAt + (dto.validityMinutes + gracePeriodMinutes) * 60_000
    const issuedAt = new Date(payload.issuedAt)
    const expiresAt = new Date(issuedAt.getTime() + dto.validityMinutes * 60_000)
    const qrToken = proofKeyVersion === undefined ? dto.token : attestActivatedQr(dto.token, proofKeyVersion)

    const activated = await this.prisma.$transaction(async (tx) => {
      await hooks.beforeClaim?.(tx)
      const claim = await tx.session.updateMany({
        where: { id: session.id, isActive: false, endedAt: null, qrToken: null },
        data: {
          ...hooks.claimData,
          isActive: !expired,
          endedAt: expired ? receivedAt : null,
          qrToken: expired ? null : qrToken,
          qrGeneratedAt: expired ? null : issuedAt,
          qrTokenExpiresAt: expired ? null : expiresAt,
          qrValidityMinutes: dto.validityMinutes!,
          gracePeriodMinutes,
          autoEndAt: expired ? receivedAt : new Date(expiresAt.getTime() + gracePeriodMinutes * 60_000),
        },
      })
      if (claim.count === 0) {
        throw new ConflictException('Session is already active or was already ended')
      }
      const enrollments = await tx.enrollment.findMany({
        where: { sectionId: session.sectionId },
        include: { student: { select: { fullName: true, program: true } } },
      })
      await tx.attendanceRecord.createMany({
        data: enrollments.map((enrollment) => ({
          sessionId: session.id,
          sectionId: session.sectionId,
          studentId: enrollment.studentId,
          studentName: enrollment.student.fullName,
          studentProgram: enrollment.student.program,
          timestamp: expired ? receivedAt : issuedAt,
          status: expired ? 'absent' : 'pending',
          latitude: session.geofenceLatitude,
          longitude: session.geofenceLongitude,
          isSynced: true,
          syncedAt: expired ? receivedAt : issuedAt,
        })),
        skipDuplicates: true,
      })
      if (expired) {
        await tx.attendanceRecord.updateMany({
          where: { sessionId: session.id, status: 'pending' },
          // The rows were just materialized with their scan-moment timestamp and
          // that value is hashed, so never rewrite it here (ledger invariant).
          // When `expired`, `createMany` already wrote them as `absent`.
          data: { status: 'absent', manuallySet: false },
        })
      }
      await hooks.afterSeed?.(tx)
      return tx.session.findUniqueOrThrow({ where: { id: session.id } })
    })
    this.realtime.emitSessionState(activated, expired ? 'ended' : 'activated')
    await this.publishActivationCache(activated, expired)
    return this.present(activated, teacherPublicKey, true)
  }

  private async activateOnlineCheckpoint(
    session: Session,
    dto: ActivateSessionDto,
    user: RequestUser,
    teacherPublicKey: string,
    proofKeyVersion?: number,
  ) {
    const checkpoint = dto.checkpoint ?? 'start'
    const payload = verifyQRTokenNative(dto.token, teacherPublicKey)
    if (!payload) throw new BadRequestException('QR token signature is invalid')
    if (payload.mode !== 'online') throw new BadRequestException('QR token does not belong to an online session')
    if (payload.checkpoint !== checkpoint)
      throw new BadRequestException('QR token does not match the requested checkpoint')
    if (payload.sessionId !== session.id || payload.sectionId !== session.sectionId || payload.teacherId !== user.id) {
      throw new BadRequestException('QR token does not belong to this session')
    }
    if (!Number.isFinite(payload.issuedAt) || payload.issuedAt > Date.now() + 5 * 60_000) {
      throw new BadRequestException('QR token issuedAt is invalid')
    }
    const validitySeconds = payload.validitySeconds
    if (
      validitySeconds === undefined ||
      !Number.isInteger(validitySeconds) ||
      validitySeconds < MIN_ONLINE_QR_VALIDITY_SECONDS ||
      validitySeconds > MAX_ONLINE_QR_VALIDITY_SECONDS
    ) {
      throw new BadRequestException('An online QR timer runs for 1 to 60 minutes')
    }
    if (dto.validitySeconds !== undefined && dto.validitySeconds !== validitySeconds) {
      throw new BadRequestException('QR token timing does not match the request')
    }
    const graceMinutes = checkpoint === 'start' ? (payload.gracePeriodMinutes ?? 0) : 0
    if (checkpoint === 'start') {
      if (!Number.isInteger(graceMinutes) || graceMinutes < 0 || graceMinutes > MAX_QR_GRACE_MINUTES) {
        throw new BadRequestException('QR grace period is limited to 60 minutes')
      }
    } else if (payload.gracePeriodMinutes !== 0) {
      throw new BadRequestException('End-of-class QR codes have no grace period')
    }
    assertOnlineTimingAllowed(await readQrTimingPolicy(this.prisma), checkpoint, validitySeconds, graceMinutes)

    const pinRequired = payload.pinRequired === true
    const pinHash = pinRequired ? payload.pinHash : undefined
    if (pinRequired && (!pinHash || !decodePinHashRecord(pinHash))) {
      throw new BadRequestException('PIN-protected QR token is missing a valid PIN hash')
    }
    if (!pinRequired && pinHash) {
      throw new BadRequestException('QR token PIN state is inconsistent')
    }

    const issuedAt = new Date(payload.issuedAt)
    const expiresAt = new Date(issuedAt.getTime() + validitySeconds * 1000)
    const receivedAt = new Date()
    if (receivedAt.getTime() > expiresAt.getTime()) {
      throw new BadRequestException('The QR attendance window has already expired')
    }

    const qrToken = proofKeyVersion === undefined ? dto.token : attestActivatedQr(dto.token, proofKeyVersion)
    if (checkpoint === 'start') {
      if (dto.regenerate) {
        if (!session.startQrToken || !session.startTokenExpiresAt) {
          throw new ConflictException('The start-of-class QR has not been generated yet')
        }
        const graceEnd = session.startTokenExpiresAt.getTime() + (session.startGraceMinutes ?? 0) * 60_000
        if (receivedAt.getTime() > graceEnd) {
          throw new BadRequestException('The start-of-class QR window is closed; regenerate is no longer possible')
        }
        const regenerated = await this.prisma.$transaction(async (tx) => {
          const claim = await tx.session.updateMany({
            where: {
              id: session.id,
              mode: 'online',
              isActive: true,
              endedAt: null,
              startQrToken: session.startQrToken,
            },
            data: {
              startQrToken: qrToken,
              startQrGeneratedAt: issuedAt,
              startTokenExpiresAt: expiresAt,
              startQrValiditySeconds: validitySeconds,
              startGraceMinutes: graceMinutes,
              startPinHash: pinHash ?? null,
            },
          })
          if (!claim.count) {
            throw new ConflictException('The start-of-class QR changed while regenerating; try again')
          }
          return tx.session.findUniqueOrThrow({ where: { id: session.id } })
        })
        this.realtime.emitSessionState(regenerated, 'activated')
        await this.publishActivationCache(regenerated, false)
        return this.present(regenerated, teacherPublicKey, true)
      }

      if (session.isActive || session.endedAt || session.startQrToken) {
        throw new ConflictException('Session is already active or was already ended')
      }
      const autoEndAt = this.onlineAutoEndAt(issuedAt, session.startTime, session.endTime)
      const activated = await this.prisma.$transaction(async (tx) => {
        const claim = await tx.session.updateMany({
          where: { id: session.id, mode: 'online', isActive: false, endedAt: null, startQrToken: null },
          data: {
            isActive: true,
            startQrToken: qrToken,
            startQrGeneratedAt: issuedAt,
            startTokenExpiresAt: expiresAt,
            startQrValiditySeconds: validitySeconds,
            startGraceMinutes: graceMinutes,
            startPinHash: pinHash ?? null,
            autoEndAt,
          },
        })
        if (!claim.count) throw new ConflictException('Session is already active or was already ended')
        const enrollments = await tx.enrollment.findMany({
          where: { sectionId: session.sectionId },
          include: { student: { select: { fullName: true, program: true } } },
        })
        await tx.attendanceRecord.createMany({
          data: enrollments.map((enrollment) => ({
            sessionId: session.id,
            sectionId: session.sectionId,
            studentId: enrollment.studentId,
            studentName: enrollment.student.fullName,
            studentProgram: enrollment.student.program,
            timestamp: issuedAt,
            status: 'pending',
            // Zero-GPS (RA 10173): online rosters never carry coordinates.
            latitude: null,
            longitude: null,
            isSynced: true,
            syncedAt: issuedAt,
          })),
          skipDuplicates: true,
        })
        return tx.session.findUniqueOrThrow({ where: { id: session.id } })
      })
      this.realtime.emitSessionState(activated, 'activated')
      await this.publishActivationCache(activated, false)
      return this.present(activated, teacherPublicKey, true)
    }

    if (!session.isActive || session.endedAt) throw new ConflictException('Session is not active')
    if (dto.regenerate) {
      if (!session.endQrToken || !session.endTokenExpiresAt) {
        throw new ConflictException('The end-of-class QR has not been generated yet')
      }
      if (receivedAt.getTime() > session.endTokenExpiresAt.getTime()) {
        throw new BadRequestException('The end-of-class QR window is closed; regenerate is no longer possible')
      }
      const regenerated = await this.prisma.$transaction(async (tx) => {
        const claim = await tx.session.updateMany({
          where: {
            id: session.id,
            mode: 'online',
            isActive: true,
            endedAt: null,
            endQrToken: session.endQrToken,
          },
          data: {
            endQrToken: qrToken,
            endQrGeneratedAt: issuedAt,
            endTokenExpiresAt: expiresAt,
            endQrValiditySeconds: validitySeconds,
            endGraceMinutes: 0,
            endPinHash: pinHash ?? null,
            autoEndAt: expiresAt,
          },
        })
        if (!claim.count) {
          throw new ConflictException('The end-of-class QR changed while regenerating; try again')
        }
        return tx.session.findUniqueOrThrow({ where: { id: session.id } })
      })
      this.realtime.emitSessionState(regenerated, 'activated')
      await this.publishActivationCache(regenerated, false)
      return this.present(regenerated, teacherPublicKey, true)
    }
    if (session.endQrToken) throw new ConflictException('End-of-class QR was already generated')

    const armed = await this.prisma.$transaction(async (tx) => {
      const claim = await tx.session.updateMany({
        where: { id: session.id, mode: 'online', isActive: true, endedAt: null, endQrToken: null },
        data: {
          endQrToken: qrToken,
          endQrGeneratedAt: issuedAt,
          endTokenExpiresAt: expiresAt,
          endQrValiditySeconds: validitySeconds,
          endGraceMinutes: 0,
          endPinHash: pinHash ?? null,
          autoEndAt: expiresAt,
        },
      })
      if (!claim.count) throw new ConflictException('End-of-class QR was already generated')
      return tx.session.findUniqueOrThrow({ where: { id: session.id } })
    })
    this.realtime.emitSessionState(armed, 'activated')
    await this.publishActivationCache(armed, false)
    return this.present(armed, teacherPublicKey, true)
  }

  async end(id: string, user: RequestUser) {
    const session = await this.prisma.session.findUnique({ where: { id } })
    if (!session) throw new NotFoundException('Session not found')
    await this.assertTeacherOwnsSection(session.sectionId, user.id)
    return this.closeSession(session)
  }

  /** Ends a running session. The caller must have authorized it already. */
  async closeSession(session: Session) {
    const id = session.id
    // Derive BEFORE the ledger claim below nulls endQrToken: the resolver must
    // know whether the teacher ever opened the Checkpoint-2 window.
    const endArmed = Boolean(session.endQrToken ?? session.endQrGeneratedAt)
    const { ended, absentStudentIds } = await this.prisma.$transaction(async (tx) => {
      const sessionResult = await tx.session.updateMany({
        where: { id, isActive: true },
        data: {
          isActive: false,
          endedAt: new Date(),
          qrToken: null,
          qrTokenExpiresAt: null,
          qrGeneratedAt: null,
          startQrToken: null,
          endQrToken: null,
        },
      })
      if (sessionResult.count === 0) throw new ConflictException('Session is not active or was already ended')
      const resolved = await resolveSessionAttendance(tx, { ...session, endArmed })
      return {
        ended: await tx.session.findUniqueOrThrow({ where: { id } }),
        absentStudentIds: resolved.absentStudentIds,
      }
    })
    this.realtime.emitSessionState(ended, 'ended')
    await this.invalidateActiveSessionCache(ended)
    await this.notifyAbsentStudents(ended, absentStudentIds)
    await this.emitSessionFinale(ended)
    return this.present(ended, await this.teacherPublicKey(session.teacherId), true)
  }

  @Cron(CronExpression.EVERY_MINUTE, { waitForCompletion: true })
  async autoEndExpiredSessions() {
    const lockKey = 'sessions:auto-end-expired'
    let ownershipToken: string | null = null
    try {
      ownershipToken = await this.redis.acquireLock(lockKey, AUTO_END_LOCK_TTL_SECONDS)
      if (!ownershipToken) return

      const candidates = await this.prisma.session.findMany({
        where: { isActive: true, autoEndAt: { not: null } },
      })

      const now = new Date()
      const expired = candidates.filter((session) => session.autoEndAt && now > session.autoEndAt)

      for (const session of expired) {
        try {
          // Derive BEFORE the ledger claim nulls the token columns (V1: the
          // resolver must know whether Checkpoint 2 was ever armed).
          const endArmed = Boolean(session.endQrToken ?? session.endQrGeneratedAt)
          const result = await this.prisma.$transaction(async (tx) => {
            const claim = await tx.session.updateMany({
              where: {
                id: session.id,
                isActive: true,
                autoEndAt: session.autoEndAt,
              },
              data: {
                isActive: false,
                endedAt: now,
                qrToken: null,
                qrTokenExpiresAt: null,
                qrGeneratedAt: null,
                startQrToken: null,
                endQrToken: null,
              },
            })
            if (claim.count === 0) return null
            const resolved = await resolveSessionAttendance(tx, { ...session, endArmed })
            return {
              ended: await tx.session.findUniqueOrThrow({ where: { id: session.id } }),
              absentStudentIds: resolved.absentStudentIds,
            }
          })
          if (!result) continue
          const { ended, absentStudentIds } = result

          this.realtime.emitSessionState(ended, 'ended')
          await this.invalidateActiveSessionCache(ended)
          await this.notifyAbsentStudents(ended, absentStudentIds)
          await this.emitSessionFinale(ended)
          Logger.log(`Automatically ended expired session ${session.id} (${session.subjectName})`, 'SessionsService')
        } catch (error) {
          Logger.error(
            `Failed to auto-end session ${session.id}: ${error instanceof Error ? error.message : 'unknown'}`,
            'SessionsService',
          )
        }
      }
    } catch (error) {
      Logger.error(
        `Failed to auto-end expired sessions: ${error instanceof Error ? error.message : 'unknown'}`,
        'SessionsService',
      )
    } finally {
      if (ownershipToken) {
        try {
          await this.redis.releaseLock(lockKey, ownershipToken)
        } catch (error) {
          Logger.error(
            `Failed to release auto-end lock: ${error instanceof Error ? error.message : 'unknown'}`,
            'SessionsService',
          )
        }
      }
    }
  }

  /**
   * F1: the session:finale broadcast following the claim+resolution commit.
   * Counts come from the resolved records and capacity from the section's
   * roster, so the projector recap can never disagree with the report the
   * registrar will read. Best-effort: a slow/unavailable metrics read only
   * skips the broadcast.
   */
  private async emitSessionFinale(ended: Pick<Session, 'id' | 'sectionId' | 'endedAt'>) {
    try {
      const [grouped, capacity] = await Promise.all([
        this.prisma.attendanceRecord.groupBy({
          by: ['status'],
          where: { sessionId: ended.id },
          _count: { _all: true },
        }),
        this.prisma.enrollment.count({ where: { sectionId: ended.sectionId } }),
      ])
      const counts: Record<FinaleCountStatus, number> = {
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
        incomplete: 0,
        disputed: 0,
        pending: 0,
      }
      for (const group of grouped) {
        if (group.status in counts) counts[group.status] = group._count._all
      }
      this.realtime.emitSessionFinale(
        { id: ended.id },
        {
          sessionId: ended.id,
          endedAt: ended.endedAt?.toISOString() ?? new Date().toISOString(),
          counts,
          capacity,
        },
      )
    } catch (error) {
      Logger.error(
        `Failed to emit session finale for ${ended.id}: ${error instanceof Error ? error.message : 'unknown'}`,
        'SessionsService',
      )
    }
  }

  private async notifyAbsentStudents(session: Pick<Session, 'id' | 'subjectName' | 'date'>, studentIds: string[]) {
    if (!this.notifications || studentIds.length === 0) return
    let failed = 0
    for (let index = 0; index < studentIds.length; index += ABSENT_NOTIFICATION_BATCH_SIZE) {
      const batch = studentIds.slice(index, index + ABSENT_NOTIFICATION_BATCH_SIZE)
      const results = await Promise.allSettled(
        batch.map((studentId) =>
          this.notifications!.notifyAttendanceAbsent(studentId, {
            sessionId: session.id,
            subjectName: session.subjectName,
            date: session.date,
          }),
        ),
      )
      failed += results.filter((result) => result.status === 'rejected').length
    }
    if (failed > 0) {
      Logger.warn(`Could not notify ${failed} student(s) marked absent in session ${session.id}`, 'SessionsService')
    }
  }

  private async listScope(user: RequestUser, sectionId?: string): Promise<Prisma.SessionWhereInput> {
    return { AND: [await this.sessionScope(user, sectionId), { section: IN_ACTIVE_SUBJECT }] }
  }

  private async sessionScope(user: RequestUser, sectionId?: string) {
    if (user.role === 'super_admin') {
      return { ...adminSessionWhere(user), ...(sectionId ? { sectionId } : {}) }
    }
    if (user.role === 'teacher') return { teacherId: user.id, ...(sectionId ? { sectionId } : {}) }
    const sections = await this.prisma.enrollment.findMany({
      where: { studentId: user.id },
      select: { sectionId: true },
    })
    const enrolledSectionIds = sections.map((item) => item.sectionId)
    return sectionId
      ? { AND: [{ sectionId: { in: enrolledSectionIds } }, { sectionId }] }
      : { sectionId: { in: enrolledSectionIds } }
  }

  private async assertAccess(sectionId: string, user: RequestUser, teacherId: string) {
    if (user.role === 'super_admin') {
      await assertSectionInAdminScope(user, sectionId, this.prisma, 'This session')
      return
    }
    if (user.role === 'teacher' && teacherId === user.id) return
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { studentId_sectionId: { studentId: user.id, sectionId } },
    })
    if (!enrollment) throw new ForbiddenException('You cannot access this session')
  }

  private async assertTeacherOwnsSection(sectionId: string, teacherId: string) {
    const section = await this.prisma.section.findUnique({
      where: { id: sectionId },
      select: { teacherId: true, subject: { select: { name: true } } },
    })
    if (!section) throw new NotFoundException('Section not found')
    if (section.teacherId !== teacherId)
      throw new ForbiddenException('You can only manage sessions in your own sections')
    return section
  }

  private async authorizeCreator(sectionId: string, user: RequestUser, tx: Prisma.TransactionClient = this.prisma) {
    const section = await tx.section.findUnique({
      where: { id: sectionId },
      select: { teacherId: true, subject: { select: { name: true } } },
    })
    if (!section) throw new NotFoundException('Section not found')
    if (user.role === 'teacher') {
      if (section.teacherId !== user.id)
        throw new ForbiddenException('You can only manage sessions in your own sections')
      return { teacherId: user.id, subjectName: section.subject.name, permission: null }
    }
    if (user.role !== 'student') throw new ForbiddenException('You cannot create sessions')
    const [enrollment, officerRole, permission] = await Promise.all([
      tx.enrollment.findUnique({
        where: { studentId_sectionId: { studentId: user.id, sectionId } },
        select: { id: true },
      }),
      tx.sectionRole.findUnique({
        where: { sectionId_studentId_role: { sectionId, studentId: user.id, role: 'president' } },
      }),
      tx.sessionPermission.findFirst({
        where: { sectionId, studentId: user.id, isActive: true, expiresAt: { gt: new Date() } },
      }),
    ])
    if (!enrollment) throw new ForbiddenException('You must be enrolled in this section to create sessions')
    if (!officerRole || !permission) throw new ForbiddenException('An active president session permission is required')
    if (permission.sessionsUsed >= permission.sessionLimit) {
      throw new ForbiddenException(
        'You have used all the sessions in this permission. Ask your professor for another one.',
      )
    }
    return { teacherId: section.teacherId, subjectName: section.subject.name, permission }
  }

  private assertModeShape(mode: SessionMode, geofence: { latitude: number } | undefined) {
    if (mode === 'online') {
      if (geofence) {
        throw new BadRequestException('Online sessions must not include a geofence (RA 10173 zero-GPS)')
      }
      return
    }
    if (!geofence) throw new BadRequestException('Geofence is required for in-person sessions')
  }

  private assertOnlineTimingDefaults(dto: {
    mode?: SessionMode
    startQrValiditySeconds?: number
    startGraceMinutes?: number
    endQrValiditySeconds?: number
  }) {
    const mode = dto.mode ?? 'in_person'
    if (mode !== 'online') return
    if (
      dto.startQrValiditySeconds !== undefined &&
      (dto.startQrValiditySeconds < MIN_ONLINE_QR_VALIDITY_SECONDS ||
        dto.startQrValiditySeconds > MAX_ONLINE_QR_VALIDITY_SECONDS)
    ) {
      throw new BadRequestException('The start-of-class QR timer runs for 1 to 60 minutes')
    }
    if (dto.endQrValiditySeconds !== undefined && dto.endQrValiditySeconds > MAX_ONLINE_QR_VALIDITY_SECONDS) {
      throw new BadRequestException('The end-of-class QR timer runs for 1 to 60 minutes')
    }
    if (dto.startGraceMinutes !== undefined && dto.startGraceMinutes > MAX_QR_GRACE_MINUTES) {
      throw new BadRequestException('QR grace period is limited to 60 minutes')
    }
  }

  private onlineTimingColumns(
    mode: SessionMode,
    input: {
      startQrValiditySeconds?: number
      startGraceMinutes?: number
      endQrValiditySeconds?: number
    },
  ) {
    if (mode !== 'online') {
      return { startQrValiditySeconds: null, startGraceMinutes: null, endQrValiditySeconds: null }
    }
    return {
      startQrValiditySeconds: input.startQrValiditySeconds ?? DEFAULT_ONLINE_START_VALIDITY_SECONDS,
      startGraceMinutes: input.startGraceMinutes ?? DEFAULT_ONLINE_START_GRACE_MINUTES,
      endQrValiditySeconds: input.endQrValiditySeconds ?? DEFAULT_ONLINE_END_VALIDITY_SECONDS,
    }
  }

  /**
   * Online classes are not killed by the first QR window: the deadline is the
   * scheduled class duration plus a buffer unless the teacher arms the end QR
   * (which replaces this with the end token's expiry).
   */
  private onlineAutoEndAt(issuedAt: Date, startTime: string, endTime: string) {
    const duration = Math.max(0, sessionDurationMinutes(startTime, endTime))
    return new Date(issuedAt.getTime() + (duration + ONLINE_AUTO_END_BUFFER_MINUTES) * 60_000)
  }

  /** The length limits the apps show, applied to every class a person creates or moves. */
  private assertClassWindow(startTime: string, endTime: string) {
    const issue = sessionTimeIssue(startTime, endTime)
    if (issue) throw new BadRequestException(issue)
  }

  private assertDate(value: string, field: string) {
    const date = parseIsoDate(value)
    if (!date) throw new BadRequestException(`${field} must be a real calendar date in YYYY-MM-DD format`)
    return date
  }

  private async createSessionOrThrowConflict(tx: Prisma.TransactionClient, data: Prisma.SessionUncheckedCreateInput) {
    try {
      return await tx.session.create({ data })
    } catch (error) {
      if (this.isUniqueConflict(error)) {
        throw new ConflictException('A session already exists for this section, date, and time')
      }
      throw error
    }
  }

  private isUniqueConflict(error: unknown) {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
  }

  private async teacherPublicKey(teacherId: string) {
    return (
      (await this.prisma.user.findUnique({ where: { id: teacherId }, select: { teacherPublicKey: true } }))
        ?.teacherPublicKey ?? undefined
    )
  }

  private async presentMany<T extends Session>(sessions: T[], user: RequestUser) {
    const teachers = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(sessions.map((session) => session.teacherId))] } },
      select: { id: true, teacherPublicKey: true },
    })
    const keys = new Map(teachers.map((teacher) => [teacher.id, teacher.teacherPublicKey]))
    return sessions.map((session) => this.present(session, keys.get(session.teacherId), user.role === 'teacher'))
  }

  private cacheTtlSeconds(session: Session) {
    const deadline = session.autoEndAt?.getTime()
    if (deadline && Number.isFinite(deadline)) {
      return Math.max(300, Math.ceil((deadline - Date.now()) / 1000) + 60)
    }
    return Math.max(300, (session.qrValidityMinutes + session.gracePeriodMinutes) * 60)
  }

  private async publishActivationCache(session: Session, ended: boolean) {
    try {
      if (ended) await this.invalidateActiveSessionCache(session)
      else await this.cacheActiveSession(session)
    } catch (error) {
      // The cache is a latency optimization only; scan validation falls back to
      // the database. A failed cache write must not fail an already-committed
      // activation or make a client retry hit the conflict guard.
      Logger.error(
        `Failed to update active-session cache for ${session.id}: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
        'SessionsService',
      )
    }
  }

  private async cacheActiveSession(session: Session) {
    // Serialize against key rotation: a rotation in progress between the DB
    // write and this publish would otherwise let the old key back into the
    // cache. Skipping the publish is safe — scan validation falls back to the
    // database, which is authoritative.
    const lockKey = `key-rotation:${session.teacherId}`
    const lockToken = await this.redis.acquireLock(lockKey, KEY_ROTATION_LOCK_TTL_SECONDS)
    if (!lockToken) {
      Logger.warn(
        `Skipping active-session cache publish for ${session.id}: signing key rotation in progress`,
        'SessionsService',
      )
      return
    }
    try {
      const [currentSession, currentKey] = await Promise.all([
        this.prisma.session.findUnique({ where: { id: session.id } }),
        this.teacherPublicKey(session.teacherId),
      ])
      // An end may commit between activation and cache publication. Re-read
      // after acquiring the hygiene lock and never knowingly publish an active
      // snapshot once PostgreSQL says the session ended.
      const hasArmedToken = currentSession
        ? currentSession.mode === 'online'
          ? Boolean(currentSession.startQrToken || currentSession.endQrToken)
          : Boolean(currentSession.qrToken)
        : false
      if (!currentSession?.isActive || currentSession.endedAt || !hasArmedToken) {
        await this.invalidateActiveSessionCache(currentSession ?? session)
        return
      }
      const published = await this.redis.setJson(
        `active-session:${currentSession.id}`,
        { ...currentSession, teacherPublicKey: presidentSigningKey(currentSession) ?? currentKey ?? undefined },
        this.cacheTtlSeconds(currentSession),
      )
      if (!published) {
        Logger.warn(`Active-session cache publication was not distributed for ${currentSession.id}`, 'SessionsService')
      }
    } finally {
      await this.redis.releaseLock(lockKey, lockToken)
    }
  }

  /**
   * Removes the active-session cache for an ended session. If the delete fails,
   * republishes the authoritative ended state as cache hygiene. PostgreSQL is
   * authoritative during scan validation, so failure of both operations cannot
   * authorize a post-end scan.
   */
  private async invalidateActiveSessionCache(session: Session) {
    const cacheKey = `active-session:${session.id}`
    try {
      const deleted = await this.redis.delete(cacheKey)
      if (deleted) return
      Logger.error(
        `Cache delete could not reach configured Redis for ${session.id}; republishing ended state`,
        'SessionsService',
      )
    } catch (deleteError) {
      Logger.error(
        `Cache delete failed for ${session.id}; republishing ended state: ${
          deleteError instanceof Error ? deleteError.message : 'unknown'
        }`,
        'SessionsService',
      )
    }
    try {
      const published = await this.redis.setJson(cacheKey, { ...session, teacherPublicKey: undefined }, 300)
      if (!published)
        Logger.error(`Ended-state cache publication was not distributed for ${session.id}`, 'SessionsService')
    } catch (publishError) {
      Logger.error(
        `Failed to republish ended state for ${session.id}: ${
          publishError instanceof Error ? publishError.message : 'unknown'
        }`,
        'SessionsService',
      )
    }
  }

  private present<T extends Session>(session: T, teacherPublicKey?: string | null, includeQrToken = false) {
    const {
      qrToken,
      startQrToken,
      endQrToken,
      startPinHash,
      endPinHash,
      geofenceLatitude,
      geofenceLongitude,
      geofenceRadiusMeters,
      hostStudentId,
      hostPublicKey,
      hostStartedAt,
      // What the professor writes for monitoring forms is read through its own professor-only route.
      // The meeting is the exception: everyone who can open an online class needs its link to join.
      onlinePlatform,
      meetingLink,
      roomReleasedById: _roomReleasedById,
      activities: _activities,
      teachingStrategy: _teachingStrategy,
      ...safeSession
    } = session
    const pinRequired =
      Boolean(startPinHash ?? endPinHash) || Boolean((session as T & { pinRequired?: boolean }).pinRequired)
    return {
      ...safeSession,
      mode: session.mode ?? 'in_person',
      pinRequired,
      ...(includeQrToken && qrToken ? { qrToken } : {}),
      ...(includeQrToken && startQrToken ? { startQrToken } : {}),
      ...(includeQrToken && endQrToken ? { endQrToken } : {}),
      teacherPublicKey: presidentSigningKey(session) ?? teacherPublicKey ?? undefined,
      qrIssuerPublicKey: qrIssuerPublicKey(),
      ...(hostStudentId ? { hostStudentId } : {}),
      ...(hostPublicKey ? { hostPublicKey } : {}),
      ...(hostStartedAt ? { hostStartedAt } : {}),
      ...(session.mode === 'online' && onlinePlatform ? { onlinePlatform } : {}),
      ...(session.mode === 'online' && meetingLink ? { meetingLink } : {}),
      ...(geofenceLatitude !== null && geofenceLongitude !== null && geofenceRadiusMeters !== null
        ? {
            geofence: {
              latitude: geofenceLatitude,
              longitude: geofenceLongitude,
              radiusMeters: geofenceRadiusMeters,
            },
          }
        : {}),
    }
  }
}
