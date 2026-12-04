import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { IN_ACTIVE_SUBJECT } from '../common/active-subject'
import { reviewPage } from '../common/review-page'
import { PrismaService } from '../prisma/prisma.service'
import type { RequestUser } from '../auth/authenticated-principal'
import type {
  AttendanceListQueryDto,
  AttendanceReportQueryDto,
  CreateManualAttendanceDto,
  DecideExcuseDto,
  ExcusePageQueryDto,
  ListExcusesQueryDto,
  RequestExcuseDto,
  ScanAttendanceDto,
  SubmitAttendanceDto,
} from './dto/attendance.dto'
import { AttendanceGateway } from '../realtime/attendance.gateway'
import { RedisService } from '../infrastructure/redis.service'
import { createHash } from 'crypto'
import type { AttendanceRecord, AttendanceStatus, Prisma } from '../prisma/client'
import { ScanValidatorService } from './scan-validator.service'
import { AttendanceScopeService } from './attendance-scope.service'
import { AttendanceReportService } from './attendance-report.service'
import { GeofenceService } from './geofence.service'
import { verifyQRTokenNative } from '@polycheck/shared/token-node'
import {
  hasOversightScope,
  oversightRecordWhere,
  oversightSectionWhere,
  sectionInOversightScope,
} from '../common/course-scope'
import { RAW_ATTENDANCE_LIMIT, type ScanEvidence, type ScanValidation } from './types'
import { assertStudentInAdminScope, adminRecordWhere, adminSectionWhere } from '../common/admin-scope'
import { lockStudentSection } from '../common/student-section-lock'
import { ProofStorageService } from '../proofs/proof-storage.service'
import { decodeImageDataUrl } from '../proofs/image-evidence'
import { NotificationsService } from '../notifications/notifications.service'
import { DeviceBindingService } from '../users/device-binding.service'
import { LedgerService, acquireSessionLedgerLock } from './ledger.service'
import { assertWithinRequestWindow } from '../common/request-window'
import { unknownDisputeReason } from './dispute-reason'
import {
  ATTENDANCE_EDIT_WINDOW_SETTING,
  ATTENDANCE_RECORDED_MESSAGE,
  attendanceEditDeadline,
  attendanceEditWindowHours,
  approximateRefusedPosition,
  formatSectionHeading,
  isAttendanceRecorded,
  type FakeGpsAttempt,
  type ScanAttemptView,
} from '@polycheck/shared'

const OFFLINE_ACTIVATION_LOCK_TTL_SECONDS = 10
const OFFLINE_ACTIVATION_WAIT_ATTEMPTS = 5
const OFFLINE_ACTIVATION_WAIT_MS = 50
// Cache-hygiene lease only. Scan validation re-reads PostgreSQL session state
// and signing keys, so this lease does not require security fencing.
const KEY_ROTATION_LOCK_TTL_SECONDS = 10
const EXCUSE_REQUEST_RATE_LIMIT = 10
const EXCUSE_REQUEST_RATE_WINDOW_SECONDS = 24 * 60 * 60
const EXCUSE_LIST_LIMIT = 500

/**
 * Scan rate limits (ING-05). The validation-only probe (`POST /attendance/check`)
 * and the committing submit path (`POST /attendance/scan|submit`) are separate
 * budgets under separate key namespaces: sharing one bucket let a client burn
 * its 10-submit allowance with 10 harmless validations, and let 30 probes
 * exhaust the commits. Both windows are one minute, matching the client retry
 * cadence.
 */
const SCAN_CHECK_RATE_LIMIT = 30
const SCAN_SUBMIT_RATE_LIMIT = 10
const SCAN_RATE_WINDOW_SECONDS = 60
const SCAN_CHECK_RATE_PREFIX = 'scan-check'
const SCAN_SUBMIT_RATE_PREFIX = 'scan-submit'

// Env-tunable concurrency-conflict policy (see plan/vulnerability-hardening-plan.md V2).
const CONCURRENT_SESSION_CONFLICT_DETECTION = envFlag(process.env.CONCURRENT_SESSION_CONFLICT_DETECTION, true)
const CONCURRENT_SESSION_LOOKBACK_MINUTES = positiveInt(process.env.CONCURRENT_SESSION_LOOKBACK_MINUTES, 30)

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

function parseClockMinutes(value: string | undefined | null): number | null {
  const match = typeof value === 'string' ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value) : null
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

/**
 * Half-open HH:mm window overlap so back-to-back classes never trip the
 * conflict flag. Malformed clocks skip the intersection test (the recency
 * predicate decides).
 */
function scheduleWindowsIntersect(
  current: { date: string; startTime: string; endTime: string },
  other: { date: string; startTime: string; endTime: string },
): boolean {
  if (!current.date || !other.date || current.date !== other.date) return false
  const currentStart = parseClockMinutes(current.startTime)
  const currentEnd = parseClockMinutes(current.endTime)
  const otherStart = parseClockMinutes(other.startTime)
  const otherEnd = parseClockMinutes(other.endTime)
  if (currentStart === null || currentEnd === null || otherStart === null || otherEnd === null) return true
  return currentStart < otherEnd && otherStart < currentEnd
}

// These checks are client-reported heuristics, not cryptographic proof. They
// are persisted as disputed attendance so teachers can review the event and
// the server retains an auditable trail instead of silently dropping it.
const PERSISTABLE_SECURITY_DISPUTE_REASONS = new Set([
  'rooted_device',
  'hook_detected',
  'emulator_detected',
  'missing_location',
  'concurrent_session_conflict',
])

// F2 (WF-LD4): denial reasons that deserve a live radar anomaly marker —
// geolocation/geofence evidence failures plus duplicate/replay denials. PIN
// failures (`pin_incorrect`, `pin_locked`, `pin_required`) are authenticated
// students mistyping a secret, not geolocation anomalies, and online-mode
// events are never emitted: without coordinates there is nothing to plot.
const SCAN_ANOMALY_DENIAL_REASONS = new Set([
  'outside_geofence',
  'mocked_location',
  'poor_location_accuracy',
  'geofence_uncertain',
  'stale_location',
  'client_attempt_conflict',
  'replayed_rejection',
  'duplicate',
])

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: AttendanceGateway,
    private readonly redis: RedisService,
    private readonly scanValidator: ScanValidatorService,
    private readonly scope: AttendanceScopeService,
    private readonly reportService: AttendanceReportService,
    private readonly geofence: GeofenceService,
    private readonly ledger: LedgerService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly storage?: ProofStorageService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly deviceBinding?: DeviceBindingService,
  ) {}

  // ── Raw record access ──

  async findAll(user: RequestUser, query: AttendanceListQueryDto = {}) {
    const where = await this.scope.rawRecordWhere(user, query)
    const records = await this.prisma.attendanceRecord.findMany({
      where,
      orderBy: { timestamp: 'desc' },
      take: Math.min(query.limit ?? RAW_ATTENDANCE_LIMIT, RAW_ATTENDANCE_LIMIT),
    })
    return records.map((record) => this.present(record))
  }

  async findPage(user: RequestUser, query: AttendanceListQueryDto, pagination: { limit: number; offset: number }) {
    const where = await this.scope.rawRecordWhere(user, query)
    const [records, total] = await Promise.all([
      this.prisma.attendanceRecord.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        take: pagination.limit,
        skip: pagination.offset,
      }),
      this.prisma.attendanceRecord.count({ where }),
    ])
    return {
      data: records.map((record) => this.present(record)),
      total,
      limit: pagination.limit,
      offset: pagination.offset,
      hasMore: pagination.offset + records.length < total,
    }
  }

  async forStudent(user: RequestUser, studentId: string, sectionId?: string) {
    if (user.role === 'student' && user.id !== studentId)
      throw new ForbiddenException('Students can only view their own attendance')
    if (user.role !== 'student' && !sectionId) {
      throw new BadRequestException('Staff student-attendance queries require a sectionId')
    }
    if (user.role === 'teacher') {
      const section = await this.prisma.section.findUnique({ where: { id: sectionId }, select: { teacherId: true } })
      if (!section || section.teacherId !== user.id)
        throw new ForbiddenException('You cannot view this student attendance')
    }
    await assertStudentInAdminScope(user, studentId, this.prisma, sectionId)
    const records = await this.prisma.attendanceRecord.findMany({
      where: { studentId, ...(sectionId ? { sectionId } : { section: IN_ACTIVE_SUBJECT }) },
      orderBy: { timestamp: 'desc' },
      take: RAW_ATTENDANCE_LIMIT,
    })
    return records.map((record) => this.present(record))
  }

  // ── Report / summaries ──

  async summaries(user: RequestUser, query: AttendanceReportQueryDto = {}) {
    return this.reportService.summaries(user, query)
  }

  async report(user: RequestUser, query: AttendanceReportQueryDto = {}) {
    return this.reportService.report(user, query)
  }

  // ── Scan attempts ──

  async findAttempts(user: RequestUser, sessionId?: string): Promise<ScanAttemptView[]> {
    const sessionWhere = await this.scope.sessionScope(user)
    const attempts = await this.prisma.scanAttempt.findMany({
      where: { ...(sessionId ? { sessionId } : {}), session: sessionWhere },
      include: {
        student: { select: { fullName: true, studentId: true } },
        session: {
          select: { subjectName: true, sectionId: true, geofenceLatitude: true, geofenceLongitude: true },
        },
      },
      orderBy: { timestamp: 'desc' },
      take: 1_000,
    })
    return attempts.map((attempt) => this.presentAttempt(attempt))
  }

  /**
   * Refused check-ins from phones faking their location, across every class the caller may see (a professor's own,
   * an administrator's scope). Newest first; refused attempts are deleted after `DENIED_SCAN_RETENTION_DAYS`, so the
   * list covers that period. Carries no location at all.
   */
  async findFakeGpsAttempts(user: RequestUser): Promise<FakeGpsAttempt[]> {
    const sessionWhere = await this.scope.sessionScope(user)
    const attempts = await this.prisma.scanAttempt.findMany({
      where: { outcome: 'denied', reason: 'mocked_location', session: sessionWhere },
      select: {
        id: true,
        sessionId: true,
        studentId: true,
        timestamp: true,
        offline: true,
        deviceId: true,
        student: { select: { fullName: true, studentId: true } },
        session: {
          select: {
            sectionId: true,
            subjectName: true,
            date: true,
            startTime: true,
            section: { select: { section: true, course: true } },
          },
        },
      },
      orderBy: { timestamp: 'desc' },
      take: 500,
    })
    return attempts.map((attempt) => ({
      id: attempt.id,
      sessionId: attempt.sessionId,
      sectionId: attempt.session.sectionId,
      studentId: attempt.studentId,
      studentName: attempt.student?.fullName ?? '',
      studentNumber: attempt.student?.studentId ?? null,
      subjectName: attempt.session.subjectName ?? '',
      sectionLabel: formatSectionHeading({
        section: attempt.session.section?.section ?? '',
        course: attempt.session.section?.course ?? undefined,
      }),
      classDate: attempt.session.date,
      startTime: attempt.session.startTime ?? null,
      timestamp: attempt.timestamp.toISOString(),
      offline: attempt.offline === true,
      deviceIdMasked: maskDeviceId(attempt.deviceId),
    }))
  }

  // ── Scan / check / submit / sync ──

  async check(user: RequestUser, dto: ScanAttendanceDto) {
    const evidence = this.scanValidator.scanEvidenceFromScanDto(dto)
    const receivedAt = new Date()
    const withinLimit = await this.redis.consumeRateLimit(
      `${SCAN_CHECK_RATE_PREFIX}:${user.id}:${dto.sessionId}`,
      SCAN_CHECK_RATE_LIMIT,
      SCAN_RATE_WINDOW_SECONDS,
    )
    if (!withinLimit) {
      const validation: ScanValidation = {
        success: false,
        status: 'absent',
        reason: 'rate_limited',
        message: 'Too many scan attempts. Try again shortly.',
        scannedAt: receivedAt,
        receivedAt,
        riskSignals: ['rate_limited'],
      }
      await this.recordScanAttempt(user, evidence, validation, 'denied')
      return validation
    }
    const validation = await this.scanValidator.validateScan(user, evidence, false, receivedAt)
    if (!validation.success) {
      await this.recordScanAttempt(user, evidence, validation, 'denied')
    }
    return validation
  }

  async submit(user: RequestUser, dto: SubmitAttendanceDto) {
    return this.processScanSubmission(user, this.scanValidator.scanEvidenceFromSubmitDto(dto), false)
  }

  async scan(user: RequestUser, dto: ScanAttendanceDto) {
    const result = await this.processScanSubmission(user, this.scanValidator.scanEvidenceFromScanDto(dto), false)
    if (!('record' in result)) return { error: result.message ?? 'Check-in rejected' }
    return result.record
  }

  async syncScan(user: RequestUser, dto: ScanAttendanceDto) {
    if (!dto.scannedAt) {
      return { error: 'Offline attendance records require the original scan timestamp', retryable: false as const }
    }
    const result = await this.processScanSubmission(user, this.scanValidator.scanEvidenceFromScanDto(dto), true)
    if (!('record' in result))
      return { error: result.message ?? 'Offline check-in rejected', retryable: false as const }
    return result.record
  }

  /**
   * V2 anti-teleportation: an otherwise-valid scan for a session whose
   * schedule overlaps an accepted check-in the student just landed elsewhere
   * (credit-bearing status, or an accepted online check-in leg) is flagged as
   * disputed for teacher review — never silently penalized. Runs only on
   * scans that already passed their own token/PIN/geofence validation so a
   * second diagnosis never replaces the first.
   */
  private async applyConcurrentSessionConflict(
    studentId: string,
    sessionId: string,
    validation: ScanValidation,
    receivedAt: Date,
  ): Promise<void> {
    if (!CONCURRENT_SESSION_CONFLICT_DETECTION) return
    const lookback = new Date(receivedAt.getTime() - CONCURRENT_SESSION_LOOKBACK_MINUTES * 60_000)
    const conflicting = await this.prisma.attendanceRecord.findFirst({
      where: {
        studentId,
        sessionId: { not: sessionId },
        timestamp: { gte: lookback },
        OR: [{ status: { in: ['present', 'late'] } }, { status: 'pending', checkInToken: { not: null } }],
      },
      orderBy: { timestamp: 'desc' },
      select: {
        status: true,
        session: { select: { subjectName: true, date: true, startTime: true, endTime: true, isActive: true } },
      },
    })
    if (!conflicting) return

    // Only adjudicate genuinely adjacent classes: matched calendar day with
    // overlapping meeting windows. The windows decide even for still-active
    // sessions (a stale zombie class never opened for today's slot must not
    // veto an unrelated upcoming section); when clocks are unparseable, the
    // recency predicate (already applied by the query) stands alone.
    const currentSession = await this.prisma.session.findUnique({
      where: { id: sessionId },
      select: { date: true, startTime: true, endTime: true },
    })
    if (!currentSession || scheduleWindowsIntersect(currentSession, conflicting.session)) {
      validation.success = false
      validation.status = 'disputed'
      validation.reason = 'concurrent_session_conflict'
      validation.message = `Student is already recorded as present in concurrent session ${conflicting.session.subjectName}.`
      validation.riskSignals.push('concurrent_session_conflict')
    }
  }

  private async processScanSubmission(user: RequestUser, evidence: ScanEvidence, offline: boolean) {
    // Defensive device-cooldown gate: unregister revokes sessions, so a cooled
    // student normally cannot reach this path, but a session created just
    // before the unregister committed (or a manual DB edit) must not scan.
    await this.deviceBinding?.assertScanAllowed(user.id)
    const receivedAt = new Date()
    const tokenHash = createHash('sha256').update(evidence.qrToken).digest('hex')
    const replay = await this.scanValidator.findReplay(user.id, evidence, tokenHash)
    if (replay) {
      // F2: replayed denials are duplicate anomalies (same funnel rules as a
      // fresh rejection, minus a validation object — mode/distance are derived
      // from the session row by the emitter).
      if (!replay.success) {
        await this.maybeEmitScanAnomaly(user, evidence, replay.reason ?? 'replayed_rejection', {
          scannedAt: evidence.scannedAt ? new Date(evidence.scannedAt) : receivedAt,
        })
      }
      return replay
    }

    const withinLimit = await this.redis.consumeRateLimit(
      `${SCAN_SUBMIT_RATE_PREFIX}:${user.id}:${evidence.sessionId}`,
      SCAN_SUBMIT_RATE_LIMIT,
      SCAN_RATE_WINDOW_SECONDS,
    )
    if (!withinLimit) {
      const validation: ScanValidation = {
        success: false,
        status: 'absent',
        reason: 'rate_limited',
        message: 'Too many scan attempts. Try again shortly.',
        scannedAt: this.scanValidator.clientScannedAt(evidence, offline, receivedAt),
        receivedAt,
        riskSignals: ['rate_limited'],
      }
      await this.recordScanAttempt(user, evidence, validation, 'denied', offline)
      return validation
    }

    const activation = await this.ensureOfflineActivation(
      user.id,
      evidence.sessionId,
      evidence.qrToken,
      receivedAt,
      offline,
    )
    if (activation === 'expired') {
      const validation: ScanValidation = {
        success: false,
        status: 'absent',
        reason: 'qr_expired',
        message: 'The QR attendance window has expired',
        scannedAt: this.scanValidator.clientScannedAt(evidence, offline, receivedAt),
        receivedAt,
        riskSignals: ['expired_before_activation'],
      }
      await this.recordScanAttempt(user, evidence, validation, 'denied', offline)
      return validation
    }
    if (activation === 'expired_offline') {
      // A late replay from outside the class area is evidence of that, never a check-in to review.
      const outside = await this.outsideClassArea(evidence)
      if (outside) {
        const validation: ScanValidation = {
          success: false,
          status: 'absent',
          reason: 'outside_geofence',
          message: 'You are outside the session geofence',
          mode: 'in_person',
          ...outside,
          scannedAt: this.scanValidator.clientScannedAt(evidence, offline, receivedAt),
          receivedAt,
          riskSignals: ['outside_geofence', 'expired_offline_activation'],
        }
        await this.recordScanAttempt(user, evidence, validation, 'denied', offline)
        return validation
      }
      // BE-01: ending the session from a student replay would stamp `endedAt`
      // and permanently 409 the instructor's real activation. Keep the replay
      // as teacher-visible evidence and leave activation authority intact.
      const validation: ScanValidation = {
        success: false,
        status: 'disputed',
        reason: 'expired_offline_activation',
        message:
          'Offline check-in arrived after its activation window expired; the session remains available for the instructor to activate.',
        scannedAt: this.scanValidator.clientScannedAt(evidence, offline, receivedAt),
        receivedAt,
        riskSignals: ['expired_offline_activation'],
      }
      const record = await this.persistOfflineExpiredDispute(user, evidence, validation)
      await this.recordScanAttempt(user, evidence, validation, 'flagged', offline)
      return record ? { ...validation, record: this.present(record) } : validation
    }

    const validation = await this.scanValidator.validateScan(user, evidence, offline, receivedAt)
    if (validation.success) {
      await this.applyConcurrentSessionConflict(user.id, evidence.sessionId, validation, receivedAt)
    }
    const persistableSecurityDispute =
      !validation.success &&
      validation.status === 'disputed' &&
      validation.reason !== undefined &&
      PERSISTABLE_SECURITY_DISPUTE_REASONS.has(validation.reason)
    if (!validation.success && !persistableSecurityDispute) {
      await this.recordScanAttempt(user, evidence, validation, 'denied', offline)
      return validation
    }
    const existing = await this.prisma.attendanceRecord.findUnique({
      where: { sessionId_studentId: { sessionId: evidence.sessionId, studentId: user.id } },
    })
    // Online sessions are location-free (RA 10173): the plausibility heuristic
    // runs only for in-person evidence that actually carries coordinates.
    const suspiciousCoordinates =
      validation.mode === 'in_person' &&
      validation.status !== 'disputed' &&
      evidence.latitude !== undefined &&
      evidence.longitude !== undefined &&
      (await this.geofence.hasSuspiciousCoordinates(
        user.id,
        evidence.sessionId,
        evidence.deviceId,
        evidence.latitude,
        evidence.longitude,
      ))
    const disputed = suspiciousCoordinates || validation.status === 'disputed'
    if (suspiciousCoordinates) {
      validation.riskSignals.push('suspicious_coordinates')
      validation.reason = 'suspicious_coordinates'
      validation.message = 'Coordinates were implausibly identical across multiple sessions and require review.'
    }
    const finalStatus: AttendanceStatus = disputed ? 'disputed' : validation.status
    const delayedOfflineAccepted = !disputed && validation.riskSignals.includes('delayed_offline_accepted')
    const outcome = disputed ? 'flagged' : finalStatus
    let transactionResult: { record: AttendanceRecord | null; priorStatus: AttendanceStatus }
    try {
      transactionResult = await this.prisma.$transaction(async (tx) => {
        // Lock order (ING-08): the per-session chain lock is taken before any
        // row lock below, matching the drainer's advisory-first order. Reverse
        // order deadlocks (40P01) when a batch drains during a scan.
        await acquireSessionLedgerLock(tx, evidence.sessionId)
        let rosterRecord = existing
        if (!rosterRecord) {
          const session = await tx.session.findUnique({
            where: { id: evidence.sessionId },
            select: {
              id: true,
              sectionId: true,
              mode: true,
              geofenceLatitude: true,
              geofenceLongitude: true,
            },
          })
          if (!session) throw new NotFoundException('Session not found')
          await lockStudentSection(tx, user.id, session.sectionId)
          const enrollment = await tx.enrollment.findUnique({
            where: { studentId_sectionId: { studentId: user.id, sectionId: session.sectionId } },
            include: { student: { select: { fullName: true, program: true } } },
          })
          if (!enrollment) throw new ForbiddenException('You are not enrolled in this section')

          rosterRecord = await tx.attendanceRecord.upsert({
            where: { sessionId_studentId: { sessionId: session.id, studentId: user.id } },
            create: {
              sessionId: session.id,
              sectionId: session.sectionId,
              studentId: user.id,
              studentName: enrollment.student.fullName,
              studentProgram: enrollment.student.program,
              timestamp: validation.scannedAt,
              status: 'pending',
              latitude: session.mode === 'online' ? null : session.geofenceLatitude,
              longitude: session.mode === 'online' ? null : session.geofenceLongitude,
              isSynced: true,
              syncedAt: receivedAt,
            },
            update: {},
          })
        } else {
          // Re-check enrollment inside the transaction: a student removed after
          // the validator's earlier check (but before this write commits) must
          // not receive an attendance record.
          await lockStudentSection(tx, user.id, rosterRecord.sectionId)
          const enrollment = await tx.enrollment.findUnique({
            where: { studentId_sectionId: { studentId: user.id, sectionId: rosterRecord.sectionId } },
            select: { id: true },
          })
          if (!enrollment) throw new ForbiddenException('You are not enrolled in this section')
        }
        const attempt = await tx.scanAttempt.create({
          data: this.scanValidator.buildScanAttemptData(user.id, evidence, validation, outcome, offline),
        })
        const online = validation.mode === 'online'
        const updated = online
          ? await tx.attendanceRecord.updateMany({
              where: {
                id: rosterRecord.id,
                // `incomplete` is the live state of a student who has scanned one of the two QR codes.
                status: disputed ? { in: ['pending', 'incomplete', 'absent'] } : { in: ['pending', 'incomplete'] },
                manuallySet: false,
                ...(validation.checkpoint === 'start' ? { checkInToken: null } : { checkOutToken: null }),
              },
              data: {
                ...(validation.checkpoint === 'start'
                  ? {
                      checkInTime: validation.scannedAt,
                      checkInStatus: validation.status,
                      checkInToken: evidence.qrToken,
                      checkInAttemptId: attempt.id,
                      timestamp: validation.scannedAt,
                    }
                  : {
                      checkOutTime: validation.scannedAt,
                      checkOutStatus: 'present' as const,
                      checkOutToken: evidence.qrToken,
                      checkOutAttemptId: attempt.id,
                    }),
                latitude: null,
                longitude: null,
                deviceId: evidence.deviceId,
                isSynced: true,
                syncedAt: receivedAt,
                // The status after this scan is set just below, from both legs together.
                ...(disputed
                  ? {
                      status: 'disputed' as const,
                      disputeReason: suspiciousCoordinates ? 'suspicious_coordinates' : validation.reason,
                      disputeDescription: suspiciousCoordinates
                        ? 'Coordinates were implausibly identical across multiple sessions and require review.'
                        : validation.message,
                    }
                  : {}),
              },
            })
          : await tx.attendanceRecord.updateMany({
              where: {
                id: rosterRecord.id,
                // A valid check-in made in class that arrives after the class closed replaces the "absent"
                // the close wrote automatically (never a mark the professor set by hand).
                status: disputed || delayedOfflineAccepted ? { in: ['pending', 'absent'] } : 'pending',
                manuallySet: false,
                tokenSnapshot: null,
                acceptedScanAttemptId: null,
              },
              data: {
                status: finalStatus,
                timestamp: validation.scannedAt,
                latitude: evidence.latitude,
                longitude: evidence.longitude,
                deviceId: evidence.deviceId,
                tokenSnapshot: evidence.qrToken,
                isSynced: true,
                syncedAt: receivedAt,
                acceptedScanAttemptId: attempt.id,
                ...(disputed
                  ? {
                      disputeReason: suspiciousCoordinates ? 'suspicious_coordinates' : validation.reason,
                      disputeDescription: suspiciousCoordinates
                        ? 'Coordinates were implausibly identical across multiple sessions and require review.'
                        : validation.message,
                    }
                  : {}),
              },
            })
        if (updated.count === 0) {
          await tx.scanAttempt.update({
            where: { id: attempt.id },
            data: {
              outcome: 'denied',
              reason: 'duplicate',
              message: 'Attendance was already submitted for this session',
            },
          })
          return { record: null, priorStatus: rosterRecord.status }
        }
        let committed = await tx.attendanceRecord.findUniqueOrThrow({ where: { id: rosterRecord.id } })
        if (online && !disputed) {
          // Online classes take both QR codes. One scanned: incomplete while the class runs (absent if it ends
          // that way). Both scanned: the check-in's present or late, at once.
          const next = onlineLiveStatus(committed)
          if (next !== committed.status) {
            await tx.attendanceRecord.update({ where: { id: committed.id }, data: { status: next } })
            committed = { ...committed, status: next }
          }
        }
        // Tamper evidence (F9/WF-LD11): the chain write lives inside the same
        // transaction as the record commit. Any ledger failure rolls back the
        // attendance commit entirely (fail closed); offline sync batches land
        // here too (arrival order is the linkage order), as do online scans.
        await this.ledger.appendLedger(tx, {
          id: committed.id,
          sessionId: committed.sessionId,
          studentId: committed.studentId,
          timestamp: committed.timestamp,
        })
        return {
          record: committed,
          priorStatus: rosterRecord.status,
        }
      })
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
        const concurrentReplay = await this.scanValidator.findReplay(user.id, evidence, tokenHash)
        if (concurrentReplay && concurrentReplay.success && 'record' in concurrentReplay) return concurrentReplay
      }
      throw error
    }
    if (!transactionResult.record) {
      // F2: replay anomalies include duplicate submissions for the same session.
      await this.maybeEmitScanAnomaly(user, evidence, 'duplicate', {
        mode: validation.mode,
        distanceMeters: validation.distanceMeters,
        geofenceRadiusMeters: validation.geofenceRadiusMeters,
        scannedAt: validation.scannedAt,
      })
      return {
        success: false,
        status: transactionResult.priorStatus,
        reason: 'duplicate',
        message: 'Attendance was already submitted for this session',
      }
    }
    // Lazy device binding on the first accepted scan for students whose account
    // predates device binding. Failures must not undo the committed record.
    if (this.deviceBinding) {
      try {
        await this.deviceBinding.registerBinding(user.id, evidence.deviceId, user.role)
      } catch (error) {
        this.logger.warn(
          `Could not bind device for student ${user.id} after accepted scan: ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
      }
    }
    this.realtime.emitAttendanceUpdated(transactionResult.record)
    return { ...validation, status: finalStatus, record: this.present(transactionResult.record) }
  }

  // ── Manual status updates ──

  async updateStatus(
    user: RequestUser,
    id: string,
    status: 'present' | 'late' | 'absent' | 'pending' | 'disputed' | 'incomplete',
  ) {
    if (user.role !== 'teacher') {
      throw new ForbiddenException('Only teachers can update attendance statuses')
    }
    // `pending` is reserved for system resolution; a manual pending row can
    // never be resolved by the online closer (DD-B6).
    if (status === 'pending') {
      throw new BadRequestException('Pending is a system state and cannot be set manually')
    }
    if (status === 'disputed') {
      throw new BadRequestException('A record becomes disputed when a student files a dispute, not by hand')
    }
    if (status === 'incomplete') {
      throw new BadRequestException(
        'Incomplete comes from the scans of an online class. Mark the student present, late or absent instead.',
      )
    }
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id },
      include: {
        session: {
          select: {
            teacherId: true,
            date: true,
            endTime: true,
            isActive: true,
            endedAt: true,
            section: { select: { teacher: { select: { department: true } } } },
          },
        },
      },
    })
    if (!record) throw new NotFoundException('Attendance record not found')
    if (user.role === 'teacher' && record.session.teacherId !== user.id)
      throw new ForbiddenException('You can only update records in your sessions')
    assertNotInReview(record.status)
    await this.assertHandEditOpen(record.session)
    const updated = await this.prisma.attendanceRecord.update({ where: { id }, data: { status, manuallySet: true } })
    this.realtime.emitAttendanceUpdated(updated)
    if (record.status !== status) await this.recordStatusAudit(user, record, status)
    return this.present(updated)
  }

  /** The super admin's window after a class, in hours (`attendance_edit_window_hours`). */
  private async attendanceEditWindow(): Promise<number> {
    const row = await this.prisma.institutionSetting.findUnique({
      where: { key: ATTENDANCE_EDIT_WINDOW_SETTING },
      select: { value: true },
    })
    return attendanceEditWindowHours(row?.value)
  }

  /**
   * Hand edits are open while the class runs and for the super admin's window after it. After that the marks are
   * recorded: only a dispute, an excuse approval or an attendance import (filling students who never checked in)
   * may change them.
   */
  private async assertHandEditOpen(session: {
    date: string
    endTime: string
    isActive: boolean
    endedAt: Date | null
  }) {
    const hours = await this.attendanceEditWindow()
    if (!isAttendanceRecorded(session, hours)) return
    throw new ForbiddenException({
      code: 'attendance_recorded',
      message: ATTENDANCE_RECORDED_MESSAGE,
      recordedAt: attendanceEditDeadline(session, hours)?.toISOString(),
    })
  }

  /** Fails open: the mark is already saved, and the log must not undo it. */
  private async recordStatusAudit(
    user: RequestUser,
    record: { id: string; status: string | null; sessionId: string; sectionId: string; studentId: string },
    status: string,
  ) {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          action: 'attendance.status.changed',
          entityType: 'attendance',
          entityId: record.id,
          metadata: {
            from: record.status,
            to: status,
            sessionId: record.sessionId,
            sectionId: record.sectionId,
            studentId: record.studentId,
          },
        },
      })
    } catch (error) {
      this.logger.warn(`Could not write the status-change audit row for record ${record.id}: ${String(error)}`)
    }
  }

  async createManual(user: RequestUser, dto: CreateManualAttendanceDto) {
    if (user.role !== 'teacher') {
      throw new ForbiddenException('Only teachers can create attendance records')
    }
    const session = await this.prisma.session.findUnique({ where: { id: dto.sessionId } })
    if (!session) throw new NotFoundException('Session not found')
    if (session.sectionId !== dto.sectionId) throw new ForbiddenException('Session does not belong to this section')
    if (user.role === 'teacher' && session.teacherId !== user.id)
      throw new ForbiddenException('You can only manage records in your sessions')
    if (dto.status === 'disputed') {
      throw new BadRequestException('A record becomes disputed when a student files a dispute, not by hand')
    }
    if (dto.status === 'incomplete') {
      throw new BadRequestException(
        'Incomplete comes from the scans of an online class. Mark the student present, late or absent instead.',
      )
    }
    await this.assertHandEditOpen(session)
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { studentId_sectionId: { studentId: dto.studentId, sectionId: dto.sectionId } },
      include: { student: { select: { fullName: true, program: true } } },
    })
    if (!enrollment) throw new NotFoundException('Student is not enrolled in this section')
    const now = new Date()
    let previous: string | null = null
    const record = await this.prisma.$transaction(async (tx) => {
      // Advisory-first, same rule as the scan commit and the drainer.
      await acquireSessionLedgerLock(tx, dto.sessionId)
      const existing = await tx.attendanceRecord.findUnique({
        where: { sessionId_studentId: { sessionId: dto.sessionId, studentId: dto.studentId } },
        select: { status: true },
      })
      if (existing) assertNotInReview(existing.status)
      previous = existing?.status ?? null
      const row = await tx.attendanceRecord.upsert({
        where: { sessionId_studentId: { sessionId: dto.sessionId, studentId: dto.studentId } },
        create: {
          sessionId: dto.sessionId,
          sectionId: dto.sectionId,
          studentId: dto.studentId,
          studentName: enrollment.student.fullName,
          studentProgram: enrollment.student.program,
          timestamp: now,
          status: dto.status,
          // A mark typed by the professor has no location: copying the classroom's coordinates would
          // read as proof that the student's phone was there.
          latitude: null,
          longitude: null,
          deviceId: 'manual',
          isSynced: true,
          syncedAt: now,
          manuallySet: true,
        },
        // A manual re-mark never rewrites the timestamp: the stored recordHash
        // covers the scan/seed moment and chain nodes are immutable. Recency
        // remains visible through updatedAt.
        update: { status: dto.status, manuallySet: true },
      })
      await this.ledger.appendLedger(tx, {
        id: row.id,
        sessionId: row.sessionId,
        studentId: row.studentId,
        timestamp: row.timestamp,
      })
      return row
    })
    this.realtime.emitAttendanceUpdated(record)
    // Every hand mark is in the activity log, including one for a student who had no record yet.
    if (previous !== record.status) await this.recordStatusAudit(user, { ...record, status: previous }, record.status)
    return this.present(record)
  }

  // ── Excuse workflow ──

  async requestExcuse(user: RequestUser, recordId: string, dto: RequestExcuseDto) {
    if (user.role !== 'student') {
      throw new ForbiddenException('Only students can request attendance excuses')
    }
    const withinLimit = await this.redis.consumeRateLimit(
      `attendance:excuse:request:${user.id}`,
      EXCUSE_REQUEST_RATE_LIMIT,
      EXCUSE_REQUEST_RATE_WINDOW_SECONDS,
    )
    if (!withinLimit) {
      throw new HttpException('Too many excuse requests. Try again later.', HttpStatus.TOO_MANY_REQUESTS)
    }
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id: recordId },
      include: {
        session: { select: { teacherId: true, subjectName: true, date: true } },
      },
    })
    if (!record) throw new NotFoundException('Attendance record not found')
    if (record.studentId !== user.id) {
      throw new ForbiddenException('You can only request an excuse for your own attendance')
    }
    if (record.status !== 'absent' && record.status !== 'late' && record.status !== 'incomplete') {
      throw new BadRequestException('Only absent, late, or incomplete attendance can be excused')
    }
    await assertWithinRequestWindow(this.prisma, record.session.date, 'excuse')
    if (record.excuseStatus === 'requested') {
      throw new ConflictException('This attendance record already has an open excuse request')
    }
    if (record.excuseStatus === 'approved') {
      throw new ConflictException('This attendance record already has an approved excuse')
    }

    let evidencePath: string | undefined
    if (dto.evidenceData) {
      if (!this.storage) throw new BadRequestException('Evidence storage is not configured')
      const maxBytes = this.config?.get<number>('MAX_PROOF_BYTES') ?? 5_000_000
      const image = decodeImageDataUrl(dto.evidenceData, maxBytes, 'Excuse evidence')
      evidencePath = await this.storage.store(image.buffer, image.extension, image.mime)
    }

    let updated: AttendanceRecord
    try {
      updated = await this.prisma.attendanceRecord.update({
        where: { id: recordId },
        data: {
          excuseStatus: 'requested',
          excuseReason: dto.reason,
          excuseDescription: dto.description.trim(),
          excuseEvidencePath: evidencePath ?? record.excuseEvidencePath ?? null,
          excuseReviewedBy: null,
          excuseReviewedAt: null,
          excuseReviewNote: null,
        },
      })
    } catch (error) {
      if (evidencePath) {
        try {
          await this.storage?.remove(evidencePath)
        } catch (removeError) {
          this.logger.warn(`Could not remove unused excuse evidence: ${String(removeError)}`)
        }
      }
      throw error
    }
    if (evidencePath && record.excuseEvidencePath && record.excuseEvidencePath !== evidencePath) {
      try {
        await this.storage?.remove(record.excuseEvidencePath)
      } catch (error) {
        this.logger.warn(`Could not remove replaced excuse evidence: ${String(error)}`)
      }
    }

    await this.notifications?.notify(record.session.teacherId, {
      type: 'excuse_requested',
      title: 'New excuse request',
      body: `${record.studentName} requested an excuse for ${record.session.subjectName} on ${record.session.date}.`,
      link: '/faculty/excuses',
    })
    await this.recordExcuseAudit(user, 'attendance.excuse.requested', recordId, {
      sectionId: record.sectionId,
      sessionId: record.sessionId,
      reason: dto.reason,
      hasEvidence: Boolean(evidencePath),
    })
    return this.present(updated)
  }

  async listExcuses(user: RequestUser, query: ListExcusesQueryDto = {}) {
    if (user.role !== 'teacher' && user.role !== 'super_admin') {
      throw new ForbiddenException('Attendance excuses are only available to teachers and administrators')
    }
    if (query.startDate && query.endDate && query.endDate < query.startDate) {
      throw new BadRequestException('endDate must be on or after startDate')
    }
    const scope: Prisma.AttendanceRecordWhereInput =
      user.role === 'teacher'
        ? (oversightRecordWhere(user) ?? { session: { teacherId: user.id } })
        : adminRecordWhere(user)
    const where: Prisma.AttendanceRecordWhereInput = {
      AND: [
        scope,
        { excuseStatus: { not: null } },
        ...(query.sectionId ? [] : [{ section: IN_ACTIVE_SUBJECT }]),
        ...(query.status ? [{ excuseStatus: query.status }] : []),
        ...(query.sectionId ? [{ sectionId: query.sectionId }] : []),
        ...(query.startDate || query.endDate
          ? [
              {
                session: {
                  date: {
                    ...(query.startDate ? { gte: query.startDate } : {}),
                    ...(query.endDate ? { lte: query.endDate } : {}),
                  },
                },
              },
            ]
          : []),
      ],
    }
    const records = await this.prisma.attendanceRecord.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }],
      take: EXCUSE_LIST_LIMIT,
      include: {
        session: { select: { date: true, startTime: true, endTime: true, subjectName: true } },
        section: { select: { section: true, subject: { select: { name: true, code: true } } } },
        student: { select: { id: true, studentId: true, fullName: true, program: true } },
      },
    })
    return records.map((record) => this.present(record))
  }

  /** The excuse queue, filtered, sorted and paged by the server. Same visibility as `listExcuses`. */
  excusePage(user: RequestUser, query: ExcusePageQueryDto) {
    if (user.role !== 'teacher' && user.role !== 'super_admin') {
      throw new ForbiddenException('Attendance excuses are only available to teachers and administrators')
    }
    if (query.from && query.to && query.to < query.from) {
      throw new BadRequestException('The end date must be on or after the start date')
    }
    const oversight = user.role === 'teacher' ? oversightRecordWhere(user) : undefined
    return reviewPage(this.prisma, query, {
      sectionScope: {
        ...(user.role === 'teacher'
          ? (oversightSectionWhere(user) ?? { teacherId: user.id })
          : adminSectionWhere(user)),
        ...IN_ACTIVE_SUBJECT,
      },
      recordScope:
        user.role === 'teacher' ? (oversight ?? { session: { teacherId: user.id } }) : adminRecordWhere(user),
      states: {
        pending: { excuseStatus: 'requested' },
        resolved: { excuseStatus: { in: ['approved', 'rejected'] } },
      },
      extra: [
        ...(query.reason ? [{ excuseReason: query.reason }] : []),
        ...(query.evidence === 'with' ? [{ excuseEvidencePath: { not: null } }] : []),
        ...(query.evidence === 'without' ? [{ excuseEvidencePath: null }] : []),
      ],
      include: {
        session: { select: { date: true, startTime: true, endTime: true, subjectName: true } },
        section: { select: { section: true, subject: { select: { name: true, code: true } } } },
        student: { select: { id: true, studentId: true, fullName: true, program: true } },
      },
      present: (record: AttendanceRecord) => this.present(record),
    })
  }

  async decideExcuse(user: RequestUser, recordId: string, dto: DecideExcuseDto) {
    if (user.role !== 'teacher') {
      throw new ForbiddenException('Only teachers can decide attendance excuses')
    }
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id: recordId },
      include: {
        session: {
          select: {
            teacherId: true,
            subjectName: true,
            date: true,
            section: { select: { course: true, teacher: { select: { department: true } } } },
          },
        },
      },
    })
    if (!record) throw new NotFoundException('Attendance record not found')
    const oversightMatch = sectionInOversightScope(user, record.session.section)
    if (record.session.teacherId !== user.id && !oversightMatch) {
      throw new ForbiddenException(
        hasOversightScope(user)
          ? 'You can only decide excuses in your own sessions or within your scope'
          : 'You can only decide excuses in your own sessions',
      )
    }
    if (record.excuseStatus !== 'requested') {
      throw new ConflictException('This excuse request has already been decided')
    }
    const approved = dto.decision === 'approve'
    const reviewedAt = new Date()
    const updated = await this.prisma.attendanceRecord.update({
      where: { id: recordId },
      data: {
        ...(approved ? { status: 'excused' as const } : {}),
        excuseStatus: approved ? 'approved' : 'rejected',
        excuseReviewedBy: user.id,
        excuseReviewedAt: reviewedAt,
        excuseReviewNote: dto.note?.trim() || null,
      },
    })
    await this.notifications?.notify(record.studentId, {
      type: 'excuse_decided',
      title: approved ? 'Excuse approved' : 'Excuse rejected',
      body: `Your excuse request for ${record.session.subjectName} on ${record.session.date} was ${
        approved ? 'approved' : 'rejected'
      }.`,
      link: '/student/dashboard',
    })
    await this.recordExcuseAudit(
      user,
      approved ? 'attendance.excuse.approved' : 'attendance.excuse.rejected',
      recordId,
      {
        sectionId: record.sectionId,
        sessionId: record.sessionId,
        studentId: record.studentId,
        reason: record.excuseReason ?? undefined,
      },
    )
    return this.present(updated)
  }

  private async recordExcuseAudit(
    user: RequestUser,
    action: string,
    recordId: string,
    metadata: Prisma.InputJsonValue,
  ) {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          action,
          entityType: 'attendance',
          entityId: recordId,
          metadata,
        },
      })
    } catch (error) {
      this.logger.warn(`Could not write ${action} audit row for record ${recordId}: ${String(error)}`)
    }
  }

  private async ensureOfflineActivation(
    studentId: string,
    sessionId: string,
    qrToken: string,
    receivedAt: Date,
    offline: boolean,
  ) {
    // Serialize concurrent offline-activation attempts per session to prevent
    // two scans from both passing the qrToken-null check and creating duplicate state.
    const lockKey = `offline-activation:${sessionId}`
    const lockToken = await this.redis.acquireLock(lockKey, OFFLINE_ACTIVATION_LOCK_TTL_SECONDS)
    if (!lockToken) return this.waitForConcurrentOfflineActivation(studentId, sessionId, qrToken, receivedAt, offline)
    try {
      return await this.performOfflineActivation(studentId, sessionId, qrToken, receivedAt, offline)
    } finally {
      await this.redis.releaseLock(lockKey, lockToken)
    }
  }

  private async waitForConcurrentOfflineActivation(
    studentId: string,
    sessionId: string,
    qrToken: string,
    receivedAt: Date,
    offline: boolean,
  ) {
    for (let attempt = 0; attempt < OFFLINE_ACTIVATION_WAIT_ATTEMPTS; attempt += 1) {
      const session = await this.prisma.session.findUnique({
        where: { id: sessionId },
        select: { qrToken: true, endedAt: true },
      })
      if (!session || session.qrToken || session.endedAt) return 'unchanged' as const
      if (attempt < OFFLINE_ACTIVATION_WAIT_ATTEMPTS - 1) {
        await new Promise((resolve) => setTimeout(resolve, OFFLINE_ACTIVATION_WAIT_MS))
      }
    }

    // The database claim below is still authoritative. If the lock owner is
    // committing, updateMany waits for that row and loses the claim safely;
    // if the lock was abandoned, this request can recover the activation.
    return this.performOfflineActivation(studentId, sessionId, qrToken, receivedAt, offline)
  }

  private async performOfflineActivation(
    studentId: string,
    sessionId: string,
    qrToken: string,
    receivedAt: Date,
    offline: boolean,
  ) {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId } })
    if (!session) return 'unchanged' as const
    // Online checkpoints are armed by the teacher cockpit only; a student sync
    // must never create checkpoint state (the teacher's signed token is the
    // authority for the window and PIN hash).
    if (session.mode === 'online') return 'unchanged' as const
    if (session.qrToken || session.endedAt) return 'unchanged' as const
    const membership = await this.prisma.enrollment.findUnique({
      where: { studentId_sectionId: { studentId, sectionId: session.sectionId } },
      select: { studentId: true },
    })
    if (!membership) return 'unchanged' as const
    const teacher = await this.prisma.user.findUnique({
      where: { id: session.teacherId },
      select: { teacherPublicKey: true },
    })
    if (!teacher?.teacherPublicKey) return 'unchanged' as const
    const payload = verifyQRTokenNative(qrToken, teacher.teacherPublicKey)
    if (
      !payload ||
      payload.mode === 'online' ||
      payload.checkpoint ||
      payload.sessionId !== session.id ||
      payload.sectionId !== session.sectionId ||
      payload.teacherId !== session.teacherId
    )
      return 'unchanged' as const
    if (
      !Number.isInteger(payload.validityMinutes) ||
      payload.validityMinutes < 1 ||
      payload.validityMinutes > 15 ||
      !Number.isInteger(payload.gracePeriodMinutes) ||
      payload.gracePeriodMinutes < 0 ||
      payload.gracePeriodMinutes > 60
    )
      return 'unchanged' as const
    if (!Number.isFinite(payload.issuedAt) || payload.issuedAt > receivedAt.getTime() + 5 * 60_000)
      return 'unchanged' as const
    const graceEnd = payload.issuedAt + (payload.validityMinutes + payload.gracePeriodMinutes) * 60_000
    const expired = receivedAt.getTime() > graceEnd
    if (expired && !offline) return 'expired' as const
    // BE-01: an expired *offline* replay must never claim the session. Ending it
    // here would stamp `endedAt`, which `SessionsService.activate` rejects with a
    // 409 forever — a student's stale replay would permanently disable the class
    // the instructor has not activated yet. Leave the session untouched and let
    // the caller persist the replay as a disputed row for teacher review.
    if (expired) return 'expired_offline' as const

    const issuedAt = new Date(payload.issuedAt)
    const expiresAt = new Date(payload.issuedAt + payload.validityMinutes * 60_000)
    const activated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.session.updateMany({
        where: {
          id: session.id,
          qrToken: null,
          endedAt: null,
          section: { enrollments: { some: { studentId } } },
        },
        data: {
          isActive: true,
          qrToken,
          qrGeneratedAt: issuedAt,
          qrTokenExpiresAt: expiresAt,
          qrValidityMinutes: payload.validityMinutes,
          gracePeriodMinutes: payload.gracePeriodMinutes,
          // Mirrors activateInPerson: without a deadline the auto-end cron
          // (filter `autoEndAt: { not: null }`) never sweeps this session and
          // every seeded roster row stays `pending` forever (DD-B1).
          autoEndAt: new Date(expiresAt.getTime() + payload.gracePeriodMinutes * 60_000),
        },
      })
      if (!claimed.count) return null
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
          latitude: session.geofenceLatitude,
          longitude: session.geofenceLongitude,
          isSynced: true,
          syncedAt: receivedAt,
        })),
        skipDuplicates: true,
      })
      return tx.session.findUniqueOrThrow({ where: { id: session.id } })
    })
    if (activated) {
      this.realtime.emitSessionState(activated, 'activated')
      try {
        // Serialize against key rotation so a revoked key cannot be
        // re-published, and re-read the key at publish time (fail closed).
        const lockKey = `key-rotation:${activated.teacherId}`
        const lockToken = await this.redis.acquireLock(lockKey, KEY_ROTATION_LOCK_TTL_SECONDS)
        if (!lockToken) {
          Logger.warn(
            `Skipping offline activation cache publish for session ${activated.id}: signing key rotation in progress`,
            'AttendanceService',
          )
        } else {
          try {
            const [currentSession, currentKey] = await Promise.all([
              this.prisma.session.findUnique({ where: { id: activated.id } }),
              this.prisma.user.findUnique({
                where: { id: activated.teacherId },
                select: { teacherPublicKey: true },
              }),
            ])
            // A concurrent `end()` between the claim and this publish must not
            // leave an `isActive: true` snapshot behind.
            if (!currentSession?.isActive || currentSession.endedAt || !currentSession.qrToken) {
              const deleted = await this.redis.delete(`active-session:${activated.id}`)
              if (!deleted) {
                Logger.warn(
                  `Could not distribute offline activation cache invalidation for ended session ${activated.id}`,
                  'AttendanceService',
                )
              }
            } else {
              const ttlSeconds = Math.max(
                300,
                (currentSession.qrValidityMinutes + currentSession.gracePeriodMinutes) * 60,
              )
              const published = await this.redis.setJson(
                `active-session:${currentSession.id}`,
                { ...currentSession, teacherPublicKey: currentKey?.teacherPublicKey ?? undefined },
                ttlSeconds,
              )
              if (!published) {
                Logger.warn(
                  `Offline activation cache publication was not distributed for session ${currentSession.id}`,
                  'AttendanceService',
                )
              }
            }
          } finally {
            await this.redis.releaseLock(lockKey, lockToken)
          }
        }
      } catch (error) {
        Logger.error(
          `Failed to publish offline activation cache for session ${activated.id}: ${
            error instanceof Error ? error.message : 'unknown'
          }`,
          'AttendanceService',
        )
      }
    }
    return activated ? ('activated' as const) : ('unchanged' as const)
  }

  // ── Private: scan attempt persistence ──

  /**
   * BE-01: persists a student replay whose offline activation window had already
   * closed as a disputed row for teacher review, without touching session state.
   * Best-effort: a missing roster row (student removed since activation) or a
   * conflict leaves the attempt row as the evidence of record.
   */
  private async persistOfflineExpiredDispute(
    user: RequestUser,
    evidence: ScanEvidence,
    validation: ScanValidation,
  ): Promise<AttendanceRecord | null> {
    try {
      const session = await this.prisma.session.findUnique({
        where: { id: evidence.sessionId },
        select: { sectionId: true },
      })
      if (!session) return null
      const existing = await this.prisma.attendanceRecord.findUnique({
        where: { sessionId_studentId: { sessionId: evidence.sessionId, studentId: user.id } },
      })
      if (existing) {
        // A teacher decision (or a resolved row) wins over a late replay.
        if (existing.status !== 'pending' && existing.status !== 'absent') return existing
        return await this.prisma.attendanceRecord.update({
          where: { id: existing.id },
          data: {
            status: 'disputed',
            disputeReason: 'expired_offline_activation',
            disputeDescription: validation.message,
            deviceId: evidence.deviceId,
            isSynced: true,
            syncedAt: validation.receivedAt,
            // ING-03 semantics: a claim replaces a roster seed that was
            // `pending`, so that is the restorable pre-dispute state. An
            // `absent` row restores to `absent` either way, so it stays NULL.
            disputePreviousStatus: existing.status === 'pending' ? 'pending' : null,
          },
        })
      }
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { studentId_sectionId: { studentId: user.id, sectionId: session.sectionId } },
        include: { student: { select: { fullName: true, program: true } } },
      })
      if (!enrollment) return null
      return await this.prisma.attendanceRecord.create({
        data: {
          sessionId: evidence.sessionId,
          sectionId: session.sectionId,
          studentId: user.id,
          studentName: enrollment.student.fullName,
          studentProgram: enrollment.student.program,
          timestamp: validation.scannedAt,
          status: 'disputed',
          latitude: evidence.latitude ?? null,
          longitude: evidence.longitude ?? null,
          deviceId: evidence.deviceId,
          disputeReason: 'expired_offline_activation',
          disputeDescription: validation.message,
          isSynced: true,
          syncedAt: validation.receivedAt,
        },
      })
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return null
      this.logger.warn(
        `Could not persist expired offline activation dispute for session ${evidence.sessionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
      return null
    }
  }

  /** The distance and radius when the evidence lies outside the class area, otherwise null. */
  private async outsideClassArea(evidence: ScanEvidence) {
    if (evidence.latitude === undefined || evidence.longitude === undefined) return null
    const session = await this.prisma.session.findUnique({
      where: { id: evidence.sessionId },
      select: { geofenceLatitude: true, geofenceLongitude: true, geofenceRadiusMeters: true },
    })
    if (
      !session ||
      session.geofenceLatitude === null ||
      session.geofenceLongitude === null ||
      session.geofenceRadiusMeters === null
    )
      return null
    const distanceMeters = this.geofence.calculateDistance(
      evidence.latitude,
      evidence.longitude,
      session.geofenceLatitude,
      session.geofenceLongitude,
    )
    return distanceMeters > session.geofenceRadiusMeters
      ? { distanceMeters, geofenceRadiusMeters: session.geofenceRadiusMeters }
      : null
  }

  private async recordScanAttempt(
    user: RequestUser,
    evidence: ScanEvidence,
    validation: ScanValidation,
    outcome: string,
    offline = false,
  ) {
    const session = await this.prisma.session.findUnique({
      where: { id: evidence.sessionId },
      select: { id: true, mode: true, geofenceLatitude: true, geofenceLongitude: true, geofenceRadiusMeters: true },
    })
    if (!session) return
    let replayed = false
    try {
      await this.prisma.scanAttempt.create({
        data: this.scanValidator.buildScanAttemptData(user.id, evidence, validation, outcome, offline),
      })
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'P2002')) throw error
      replayed = true
    }
    if (outcome === 'denied' && validation.reason === 'mocked_location' && !replayed) {
      await this.auditMockLocation(user, evidence, offline)
    }
    await this.maybeEmitScanAnomaly(user, evidence, validation.reason ?? '', validation)
  }

  /**
   * A check-in sent from a phone running a fake-location app. The attempt is refused and kept on the
   * professor's check-in map; this entry puts it in the administrator's audit log as a broken rule. Fail-open:
   * a missing audit row must never change the scan answer.
   */
  private async auditMockLocation(user: RequestUser, evidence: ScanEvidence, offline: boolean) {
    try {
      const session = await this.prisma.session.findUnique({
        where: { id: evidence.sessionId },
        select: { id: true, sectionId: true, subjectName: true, date: true, startTime: true, teacherId: true },
      })
      const student = await this.prisma.user.findUnique({
        where: { id: user.id },
        select: { fullName: true, studentId: true },
      })
      await this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          action: 'attendance.mock_location_detected',
          entityType: 'session',
          entityId: evidence.sessionId,
          metadata: {
            studentName: student?.fullName ?? null,
            studentNumber: student?.studentId ?? null,
            sectionId: session?.sectionId ?? null,
            subjectName: session?.subjectName ?? null,
            classDate: session?.date ?? null,
            startTime: session?.startTime ?? null,
            teacherId: session?.teacherId ?? null,
            latitude: evidence.latitude ?? null,
            longitude: evidence.longitude ?? null,
            accuracyMeters: evidence.accuracyMeters ?? null,
            deviceId: evidence.deviceId ?? null,
            inputChannel: evidence.inputChannel ?? null,
            offline,
          },
        },
      })
      if (session?.teacherId) {
        await this.notifications?.notifyMockLocationAttempt(session.teacherId, {
          sessionId: evidence.sessionId,
          studentId: user.id,
          studentName: student?.fullName ?? 'A student',
          subjectName: session.subjectName,
        })
      }
    } catch (error) {
      this.logger.warn(
        `Could not record the mock-location audit for session ${evidence.sessionId}: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      )
    }
  }

  // ── Private: F2 anomaly broadcast ──

  /**
   * F2 (WF-LD4): emits `attendance:anomaly` to the session room for denied
   * in-person attempts carrying coordinates. The validator stays pure; all
   * denial funnels route through here. Never throws: a realtime outage must
   * not break the scan response or the persisted attempt.
   */
  private async maybeEmitScanAnomaly(
    user: RequestUser,
    evidence: ScanEvidence,
    reason: string,
    context: Pick<ScanValidation, 'mode' | 'distanceMeters' | 'geofenceRadiusMeters' | 'scannedAt'>,
  ) {
    try {
      if (!SCAN_ANOMALY_DENIAL_REASONS.has(reason)) return
      if (evidence.latitude === undefined || evidence.longitude === undefined) return
      // Online sessions are location-free (RA 10173): no coordinates, no event.
      let mode = context.mode
      let distanceMeters = context.distanceMeters
      let geofenceRadiusMeters = context.geofenceRadiusMeters
      if (mode === undefined || distanceMeters === undefined) {
        const session = await this.prisma.session.findUnique({
          where: { id: evidence.sessionId },
          select: { id: true, mode: true, geofenceLatitude: true, geofenceLongitude: true, geofenceRadiusMeters: true },
        })
        if (!session) return
        mode = mode ?? session.mode ?? 'in_person'
        if (distanceMeters === undefined && session.geofenceLatitude !== null && session.geofenceLongitude !== null) {
          distanceMeters = this.geofence.calculateDistance(
            evidence.latitude,
            evidence.longitude,
            session.geofenceLatitude,
            session.geofenceLongitude,
          )
        }
        if (geofenceRadiusMeters === undefined && session.geofenceRadiusMeters !== null) {
          geofenceRadiusMeters = session.geofenceRadiusMeters
        }
      }
      if (mode !== 'in_person') return
      // The live map gets the same rough position as the attempt list, never the exact spot.
      const center = await this.prisma.session.findUnique({
        where: { id: evidence.sessionId },
        select: { geofenceLatitude: true, geofenceLongitude: true },
      })
      const shown = approximateRefusedPosition(
        { latitude: center?.geofenceLatitude ?? null, longitude: center?.geofenceLongitude ?? null },
        { latitude: evidence.latitude, longitude: evidence.longitude },
        distanceMeters,
      )
      if (shown.latitude === null || shown.longitude === null) return
      const student = await this.prisma.user.findUnique({
        where: { id: user.id },
        select: { fullName: true, studentId: true },
      })
      this.realtime.emitAttendanceAnomaly(
        { id: evidence.sessionId },
        {
          sessionId: evidence.sessionId,
          studentId: user.id,
          ...(student?.fullName ? { studentName: student.fullName } : {}),
          ...(student?.studentId ? { studentNumber: student.studentId } : {}),
          latitude: shown.latitude,
          longitude: shown.longitude,
          approximate: true,
          distanceMeters: distanceMeters ?? null,
          geofenceRadiusMeters: geofenceRadiusMeters ?? null,
          reason,
          timestamp: (
            context.scannedAt ?? this.scanValidator.clientScannedAt(evidence, false, new Date())
          ).toISOString(),
        },
      )
    } catch (error) {
      this.logger.warn(
        `Could not emit attendance anomaly for session ${evidence.sessionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
  }

  // ── Private: presentation helper ──

  private present(record: AttendanceRecord) {
    // ING-07 observability: persisted reasons outside the shared union have no
    // client label, so surface them in logs. The response shape is unchanged.
    const unknownReason = unknownDisputeReason(record.disputeReason)
    if (unknownReason) {
      this.logger.warn(
        `dispute_reason_unknown ${unknownReason} on attendance record ${record.id} ` +
          `(session ${record.sessionId}, student ${record.studentId})`,
      )
    }
    return { ...record, coordinates: { latitude: record.latitude, longitude: record.longitude } }
  }

  /**
   * What the check-in maps may see of a scan attempt. A refused attempt gets a rough position only (true distance,
   * nearest of eight directions; `approximateRefusedPosition`): the exact spot is more than a refusal needs to show.
   * Never spread the row: it holds the full device id and the token hash.
   */
  private presentAttempt(attempt: ScanAttemptWithJoins): ScanAttemptView {
    const { latitude, longitude, deviceId, outcome, reason } = attempt
    const viewOutcome =
      outcome === 'denied' ? ('denied' as const) : outcome === 'flagged' ? ('pending' as const) : ('accepted' as const)
    const approximate = viewOutcome === 'denied'
    const coordinates = approximate
      ? approximateRefusedPosition(
          {
            latitude: attempt.session?.geofenceLatitude ?? null,
            longitude: attempt.session?.geofenceLongitude ?? null,
          },
          { latitude, longitude },
          attempt.distanceMeters,
        )
      : { latitude, longitude }
    return {
      id: attempt.id,
      sessionId: attempt.sessionId,
      studentId: attempt.studentId,
      timestamp: attempt.timestamp.toISOString(),
      clientScannedAt: attempt.clientScannedAt?.toISOString() ?? null,
      receivedAt: attempt.receivedAt.toISOString(),
      studentName: attempt.student?.fullName ?? '',
      studentNumber: attempt.student?.studentId ?? undefined,
      coordinates,
      accuracyMeters: approximate ? null : attempt.accuracyMeters,
      distanceMeters: attempt.distanceMeters,
      geofenceRadiusMeters: attempt.geofenceRadiusMeters,
      mocked: attempt.mocked,
      pinVerified: attempt.pinVerified,
      offline: attempt.offline,
      inputChannel: attempt.inputChannel,
      checkpoint: attempt.checkpoint,
      outcome: viewOutcome,
      denialReason: reason,
      deviceIdMasked: maskDeviceId(deviceId),
      ...(approximate ? { approximate: true } : {}),
    }
  }
}

type ScanAttemptWithJoins = Prisma.ScanAttemptGetPayload<{
  include: {
    student: { select: { fullName: true; studentId: true } }
    session: { select: { subjectName: true; sectionId: true; geofenceLatitude: true; geofenceLongitude: true } }
  }
}>

function maskDeviceId(deviceId: string | null | undefined) {
  return deviceId ? `…${deviceId.slice(-4)}` : null
}

/** Disputed and excused records belong to their queues; a hand edit would overwrite what a student is waiting on. */
function assertNotInReview(status: string) {
  if (status === 'disputed' || status === 'excused') {
    throw new ConflictException({
      code: 'attendance_in_review',
      message:
        status === 'disputed'
          ? 'This record is under dispute. Settle it in Disputes.'
          : 'This record is excused. It changes only through the excuse queue.',
    })
  }
}

/**
 * The status of an online-class record from its two scans: both scanned gives the check-in's present or late;
 * only one gives `incomplete` until the class ends, when the closer turns it into absent. Pure.
 */
export function onlineLiveStatus(record: {
  status: string
  checkInToken: string | null
  checkOutToken: string | null
  checkInStatus: string | null
}): AttendanceStatus {
  if (record.checkInToken && record.checkOutToken) return record.checkInStatus === 'late' ? 'late' : 'present'
  if (record.checkInToken || record.checkOutToken) return 'incomplete'
  return record.status as AttendanceStatus
}
