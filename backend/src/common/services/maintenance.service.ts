import { Injectable, Logger, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Cron, CronExpression } from '@nestjs/schedule'
import { REFUSED_LOCATION_EXACT_DAYS, clampRetentionDays } from '@polycheck/shared'
import { RedisService } from '../../infrastructure/redis.service'
import { Prisma } from '../../prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { SessionPermissionsService } from '../../session-permissions/session-permissions.service'
import { NotificationsService } from '../../notifications/notifications.service'
import { SettingsService } from '../../settings/settings.service'
import { SubjectLifecycleService } from '../../subjects/subject-lifecycle.service'
import { GEOLOCATION_RETENTION_DAYS_KEY, type PrivacyShredRecord } from '../constants/privacy'
import { ledgerDateOf } from '@polycheck/shared/ledger'

const EXPIRE_PERMISSIONS_LOCK_TTL_SECONDS = 2 * 60 * 60
// Daily jobs finish in minutes. A 25 h TTL meant a single crashed replica left
// the lock held past the next day's schedule, silently skipping a full run;
// 2 h is comfortably above the worst-case duration and strictly increases the
// chance the next scheduled run happens.
const DAILY_JOB_LOCK_TTL_SECONDS = 2 * 60 * 60
const SCAN_ATTEMPT_PRUNE_BATCH_SIZE = 1_000
const AUDIT_LOG_PRUNE_BATCH_SIZE = 1_000
const SHRED_TELEMETRY_BATCH_SIZE = 1_000
const MS_PER_DAY = 24 * 60 * 60 * 1000

@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: SessionPermissionsService,
    private readonly redis: RedisService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly notifications?: NotificationsService,
    // Optional only for legacy unit specs that construct the service directly;
    // production always injects it (MaintenanceModule imports SettingsModule).
    @Optional() private readonly settings?: SettingsService,
    @Optional() private readonly subjects?: SubjectLifecycleService,
  ) {}

  /** Erases the evidence of subjects archived 90 days ago or more. Attendance results stay. */
  @Cron(CronExpression.EVERY_DAY_AT_4AM, { waitForCompletion: true })
  async purgeArchivedSubjectEvidence() {
    await this.runLockedJob(
      'maintenance:purge-archived-subject-evidence',
      DAILY_JOB_LOCK_TTL_SECONDS,
      async () => {
        const purged = (await this.subjects?.purgeDueEvidence()) ?? 0
        if (purged > 0) this.logger.log(`Erased the evidence of ${purged} archived subject(s)`)
      },
      'erase archived subject evidence',
    )
  }

  @Cron(CronExpression.EVERY_HOUR, { waitForCompletion: true })
  async expireStalePermissions() {
    await this.runLockedJob(
      'maintenance:expire-stale-permissions',
      EXPIRE_PERMISSIONS_LOCK_TTL_SECONDS,
      async () => {
        const count = await this.permissions.expireStale()
        if (count > 0) this.logger.log(`Expired ${count} stale session permissions`)
      },
      'expire stale permissions',
    )
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM, { waitForCompletion: true })
  async pruneScanAttempts() {
    await this.runLockedJob(
      'maintenance:prune-scan-attempts',
      DAILY_JOB_LOCK_TTL_SECONDS,
      async () => {
        const retentionDays = this.config?.get<number>('DENIED_SCAN_RETENTION_DAYS') ?? 90
        const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000)
        let pruned = 0
        while (true) {
          const attempts = await this.prisma.scanAttempt.findMany({
            where: {
              createdAt: { lt: cutoff },
              outcome: 'denied',
              acceptedAttendanceRecord: { is: null },
            },
            select: { id: true },
            orderBy: { id: 'asc' },
            take: SCAN_ATTEMPT_PRUNE_BATCH_SIZE,
          })
          if (attempts.length === 0) break
          const result = await this.prisma.scanAttempt.deleteMany({
            where: {
              id: { in: attempts.map((attempt) => attempt.id) },
              acceptedAttendanceRecord: { is: null },
            },
          })
          pruned += result.count
          if (attempts.length < SCAN_ATTEMPT_PRUNE_BATCH_SIZE) break
        }
        if (pruned > 0)
          this.logger.log(`Pruned ${pruned} unlinked denied scan attempts older than ${retentionDays} days`)
      },
      'prune scan attempts',
    )
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM, { waitForCompletion: true })
  async pruneAuditLogs() {
    await this.runLockedJob(
      'maintenance:prune-audit-logs',
      DAILY_JOB_LOCK_TTL_SECONDS,
      async () => {
        const retentionDays = this.config?.get<number>('AUDIT_LOG_RETENTION_DAYS') ?? 2555
        const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000)
        let pruned = 0
        while (true) {
          const logs = await this.prisma.auditLog.findMany({
            where: { createdAt: { lt: cutoff } },
            select: { id: true },
            orderBy: { id: 'asc' },
            take: AUDIT_LOG_PRUNE_BATCH_SIZE,
          })
          if (logs.length === 0) break
          const result = await this.prisma.auditLog.deleteMany({ where: { id: { in: logs.map((log) => log.id) } } })
          pruned += result.count
          if (logs.length < AUDIT_LOG_PRUNE_BATCH_SIZE) break
        }
        if (pruned > 0) this.logger.log(`Pruned ${pruned} audit logs older than ${retentionDays} days`)
      },
      'prune audit logs',
    )
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM, { waitForCompletion: true })
  async pruneNotifications() {
    await this.runLockedJob(
      'maintenance:prune-notifications',
      DAILY_JOB_LOCK_TTL_SECONDS,
      async () => {
        const pruned = (await this.notifications?.pruneExpired(30)) ?? 0
        if (pruned > 0) this.logger.log(`Pruned ${pruned} notifications older than 30 days`)
      },
      'prune notifications',
    )
  }

  /**
   * Activation tokens carry no secrets (hash only) but are pure churn once
   * expired: drop them after 30 days. The mail outbox keeps delivery history
   * for 90 days (no message body is ever stored).
   */
  @Cron(CronExpression.EVERY_DAY_AT_3AM, { waitForCompletion: true })
  async pruneAccountActivation() {
    await this.runLockedJob(
      'maintenance:prune-account-activation',
      DAILY_JOB_LOCK_TTL_SECONDS,
      async () => {
        const day = 86_400_000
        const tokens = await this.prisma.accountActivationToken.deleteMany({
          where: { createdAt: { lt: new Date(Date.now() - 30 * day) } },
        })
        const resetTokens = await this.prisma.passwordResetToken.deleteMany({
          where: { createdAt: { lt: new Date(Date.now() - 7 * day) } },
        })
        const mails = await this.prisma.accountMail.deleteMany({
          where: {
            queuedAt: { lt: new Date(Date.now() - 90 * day) },
            status: { in: ['sent', 'delivered', 'failed', 'bounced'] },
          },
        })
        if (tokens.count > 0 || resetTokens.count > 0 || mails.count > 0) {
          this.logger.log(
            `Pruned ${tokens.count} activation tokens, ${resetTokens.count} reset tokens and ${mails.count} mail rows past retention`,
          )
        }
      },
      'prune account activation',
    )
  }

  @Cron(CronExpression.EVERY_DAY_AT_2AM, { waitForCompletion: true })
  async anchorAttendanceLedger() {
    await this.runLockedJob(
      'maintenance:anchor-attendance-ledger',
      DAILY_JOB_LOCK_TTL_SECONDS,
      async () => {
        // 2AM UTC always looks back at the completed UTC day, matching the
        // ledgerDateOf bucketing used by verification.
        const date = ledgerDateOf(new Date(Date.now() - 2 * 60 * 60 * 1000))
        const windowStart = new Date(`${date}T00:00:00.000Z`)
        const windowEnd = new Date(`${date}T00:00:00.000Z`)
        windowEnd.setUTCDate(windowEnd.getUTCDate() + 1)
        const head = await this.prisma.attendanceRecord.findFirst({
          where: { recordHash: { not: null }, timestamp: { gte: windowStart, lt: windowEnd } },
          orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
          select: { id: true, sessionId: true, recordHash: true },
        })
        if (!head?.recordHash) {
          this.logger.log(`No chained attendance records to anchor for ${date}`)
          return
        }
        const recordsCounted = await this.prisma.attendanceRecord.count({
          where: { recordHash: { not: null }, timestamp: { gte: windowStart, lt: windowEnd } },
        })
        await this.prisma.auditLog.create({
          data: {
            actorId: 'system',
            actorRole: 'system',
            action: 'ledger.anchored',
            entityType: 'ledger',
            metadata: {
              date,
              lastRecordHash: head.recordHash,
              recordsCounted,
              sessionId: head.sessionId,
              recordId: head.id,
            },
          },
        })
        this.logger.log(`Anchored ${recordsCounted} attendance records for ${date}`)
      },
      'anchor the attendance ledger',
    )
  }

  /**
   * F6 (WF-LD8): nightly RA 10173 telemetry shredder. Nulls the ephemeral
   * geolocation columns of everything older than the retention window while
   * leaving every attendance-decisional field untouched — status, distance,
   * outcome, dispute and excuse metadata keep their values, so a shredded row
   * remains fully decidable in dispute review.
   *
   * Denied-attempt *rows* keep rotating on the existing prune job; this job
   * only blanks their location columns, never deletes them. A denied attempt's
   * location goes after REFUSED_LOCATION_EXACT_DAYS (7) even when the general
   * window is longer: a refusal needs only its distance and reason.
   */
  @Cron(CronExpression.EVERY_DAY_AT_3AM, { waitForCompletion: true })
  async shredEphemeralTelemetry() {
    await this.runLockedJob(
      'maintenance:shred-ephemeral-telemetry',
      DAILY_JOB_LOCK_TTL_SECONDS,
      async () => {
        const retentionDays = await this.shredRetentionDays()
        const cutoff = new Date(Date.now() - retentionDays * MS_PER_DAY)
        const recordsShredded = await this.shredAttendanceRecordCoordinates(cutoff)
        // A refused check-in needs only its distance and reason, so its exact position goes sooner.
        const refusedCutoff = new Date(Date.now() - Math.min(retentionDays, REFUSED_LOCATION_EXACT_DAYS) * MS_PER_DAY)
        const attemptsShredded =
          (await this.shredScanAttemptCoordinates(refusedCutoff, { outcome: 'denied' })) +
          (await this.shredScanAttemptCoordinates(cutoff))
        const summary: PrivacyShredRecord = {
          lastRunAt: new Date().toISOString(),
          recordsShredded,
          attemptsShredded,
        }
        // Best-effort publication order (fail-open inside): static copy first
        // (the DB-free fallback), then the 48 h Redis mirror.
        await this.settings?.recordPrivacyShredRun(summary)
        this.logger.log(
          `Shredded ephemeral geolocation telemetry older than ${retentionDays} days: ` +
            `${recordsShredded} attendance record(s), ${attemptsShredded} scan attempt(s)`,
        )
      },
      'shred ephemeral telemetry',
    )
  }

  /** Retention window from the institution setting, clamped to 7–90 (fallback 30). */
  private async shredRetentionDays(): Promise<number> {
    try {
      const configured = await this.settings?.getInteger(GEOLOCATION_RETENTION_DAYS_KEY, 30)
      return clampRetentionDays(configured ?? 30)
    } catch {
      return 30
    }
  }

  /**
   * Nulls `latitude`/`longitude` on attendance records older than the cutoff,
   * in bounded batches. Rows that were never geotagged (hybrid online scans)
   * are not selected, which keeps batch progress monotonic and the counts
   * honest — the counter reports rows that actually carried coordinates.
   */
  private async shredAttendanceRecordCoordinates(cutoff: Date): Promise<number> {
    let shredded = 0
    while (true) {
      const rows = await this.prisma.attendanceRecord.findMany({
        where: {
          timestamp: { lt: cutoff },
          OR: [{ latitude: { not: null } }, { longitude: { not: null } }],
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: SHRED_TELEMETRY_BATCH_SIZE,
      })
      if (rows.length === 0) break
      const result = await this.prisma.attendanceRecord.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: { latitude: null, longitude: null },
      })
      shredded += result.count
      if (rows.length < SHRED_TELEMETRY_BATCH_SIZE) break
    }
    return shredded
  }

  /**
   * Nulls coordinates, accuracy, and risk signals on scan attempts older than
   * the cutoff. `distanceMeters`/`geofenceRadiusMeters`/outcome/dispute
   * evidence are deliberately kept — they are the decisional metadata dispute
   * reviews rely on. Attempts are only ever blanked here, never deleted.
   */
  private async shredScanAttemptCoordinates(cutoff: Date, only: Prisma.ScanAttemptWhereInput = {}): Promise<number> {
    let shredded = 0
    while (true) {
      const rows = await this.prisma.scanAttempt.findMany({
        where: {
          ...only,
          timestamp: { lt: cutoff },
          OR: [
            { latitude: { not: null } },
            { longitude: { not: null } },
            { accuracyMeters: { not: null } },
            { riskSignals: { not: Prisma.AnyNull } },
          ],
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: SHRED_TELEMETRY_BATCH_SIZE,
      })
      if (rows.length === 0) break
      const result = await this.prisma.scanAttempt.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: {
          latitude: null,
          longitude: null,
          accuracyMeters: null,
          // Nullable JSON columns require the Prisma DbNull sentinel to write a SQL NULL.
          riskSignals: Prisma.DbNull,
        },
      })
      shredded += result.count
      if (rows.length < SHRED_TELEMETRY_BATCH_SIZE) break
    }
    return shredded
  }

  private async runLockedJob(lockKey: string, ttlSeconds: number, job: () => Promise<void>, description: string) {
    let ownershipToken: string | null = null
    try {
      ownershipToken = await this.redis.acquireLock(lockKey, ttlSeconds)
      if (!ownershipToken) {
        // A silently skipped run is indistinguishable from a healthy one in
        // metrics; log it so a stuck/foreign lock is observable. `lock.skip` is
        // the stable marker log-based alerting greps for.
        this.logger.warn(`Skipped ${description} (lock.skip): lock ${lockKey} is held by another replica`)
        return
      }
      await job()
    } catch (error) {
      this.logger.error(`Failed to ${description}: ${error instanceof Error ? error.message : 'unknown'}`)
    } finally {
      if (ownershipToken) {
        try {
          await this.redis.releaseLock(lockKey, ownershipToken)
        } catch (error) {
          this.logger.error(
            `Failed to release ${description} lock: ${error instanceof Error ? error.message : 'unknown'}`,
          )
        }
      }
    }
  }
}
