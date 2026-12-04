import { Injectable, Logger, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { Interval } from '@nestjs/schedule'
import { hostname } from 'node:os'
import { randomUUID } from 'node:crypto'
import {
  SYSTEM_ALERT_LABELS,
  type ServerInstanceStatus,
  type ServerStatusSnapshot,
  type SystemAlert,
  type SystemAlertCheck,
} from '@polycheck/shared'
import { RedisService } from '../infrastructure/redis.service'
import { isMailDeliverable } from '../mail/mail-config'
import { NotificationsService } from '../notifications/notifications.service'
import { MetricsService } from '../observability/metrics.service'
import { PrismaService } from '../prisma/prisma.service'
import { ServerStatusService } from '../realtime/server-status.service'
import { SettingsService } from '../settings/settings.service'
import { ItDiagnosticsService } from './it-diagnostics.service'

/** Every backend process reports itself this often. */
const HEARTBEAT_MS = 5_000
/** A process that missed three reports is shown as stale; after a minute it drops off the list. */
const STALE_AFTER_MS = 15_000
const FORGET_AFTER_MS = 60_000
const HEALTH_CHECK_MS = 60_000
const SCHEDULE_CHECK_MS = 30_000
const STORAGE_CHECK_EVERY_MS = 10 * 60_000
const ALERT_HISTORY_LIMIT = 50
const RECIPIENT_CACHE_MS = 10 * 60_000
/** New failed background jobs within one check that raise an alert. */
const QUEUE_FAILURE_ALERT_DELTA = 5
/** Failed emails within an hour that raise an alert. */
const MAIL_FAILURE_ALERT_COUNT = 3
/** Maintenance left on this long past its end time (without auto-end), or this long with no end time. */
const MAINTENANCE_OVERDUE_GRACE_MS = 15 * 60_000
const MAINTENANCE_OPEN_ENDED_MS = 4 * 60 * 60_000

export const SYSTEM_ALERT_EVENT = 'system.alert'

type CheckState = { state: 'ok' | 'down'; since: string; alertId?: string }

/**
 * Operations watcher, run in every backend process:
 *  - reports this process to Redis so Server Status can list every instance, not just the one that answered;
 *  - checks the database, Redis, background jobs, email and storage once a minute and alerts IT coordinators
 *    and super admins when one goes down and when it recovers;
 *  - starts and ends scheduled maintenance windows.
 *
 * Alerts are kept in Redis (not the database) so an outage of the database itself is still recorded; the
 * in-app notification for a database outage arrives when the database is back. Checks run under a short lock
 * so several instances never alert twice.
 */
@Injectable()
export class SystemHealthService {
  private readonly logger = new Logger(SystemHealthService.name)
  readonly instanceId = `${hostname()}-${process.pid}-${randomUUID().slice(0, 6)}`
  private readonly startedAt = new Date().toISOString()
  private lastStorageCheck = 0
  private recipients: { ids: string[]; at: number } | null = null

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly metrics: MetricsService,
    private readonly diagnostics: ItDiagnosticsService,
    private readonly config: ConfigService,
    @Optional() private readonly settings?: SettingsService,
    @Optional() private readonly serverStatus?: ServerStatusService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  // ── Instances ──

  @Interval(HEARTBEAT_MS)
  async heartbeat(): Promise<void> {
    try {
      const snapshot: ServerStatusSnapshot = await this.metrics.snapshot(this.serverStatus?.getActiveSockets() ?? 0)
      const now = Date.now()
      await this.redis.setJson(
        `server:instance:${this.instanceId}`,
        {
          instanceId: this.instanceId,
          hostname: hostname(),
          startedAt: this.startedAt,
          lastSeenAt: new Date(now).toISOString(),
          snapshot,
        },
        Math.ceil(FORGET_AFTER_MS / 1000),
      )
      const index = (await this.redis.getJson<Record<string, number>>('server:instances')) ?? {}
      index[this.instanceId] = now
      for (const [id, seen] of Object.entries(index)) if (now - seen > FORGET_AFTER_MS) delete index[id]
      await this.redis.setJson('server:instances', index, Math.ceil(FORGET_AFTER_MS / 1000) * 5)
    } catch (error) {
      this.logger.debug?.(`Heartbeat skipped: ${describe(error)}`)
    }
  }

  async instances(): Promise<ServerInstanceStatus[]> {
    const index = (await this.redis.getJson<Record<string, number>>('server:instances')) ?? {}
    const now = Date.now()
    const ids = Object.keys(index)
    if (!ids.includes(this.instanceId)) ids.push(this.instanceId)
    const rows = await Promise.all(
      ids.map((id) => this.redis.getJson<Omit<ServerInstanceStatus, 'stale'>>(`server:instance:${id}`)),
    )
    const listed = rows
      .filter((row): row is Omit<ServerInstanceStatus, 'stale'> => row !== null)
      .map((row) => ({ ...row, stale: now - Date.parse(row.lastSeenAt) > STALE_AFTER_MS }))
    if (!listed.some((row) => row.instanceId === this.instanceId)) {
      listed.push({
        instanceId: this.instanceId,
        hostname: hostname(),
        startedAt: this.startedAt,
        lastSeenAt: new Date().toISOString(),
        stale: false,
        snapshot: await this.metrics.snapshot(this.serverStatus?.getActiveSockets() ?? 0),
      })
    }
    return listed.sort((a, b) => a.hostname.localeCompare(b.hostname) || a.instanceId.localeCompare(b.instanceId))
  }

  // ── Alerts ──

  async alerts(): Promise<SystemAlert[]> {
    return (await this.redis.getJson<SystemAlert[]>('alerts:history')) ?? []
  }

  @Interval(HEALTH_CHECK_MS)
  async runHealthChecks(): Promise<void> {
    const token = await this.redis
      .acquireLock('system-health-check', Math.floor(HEALTH_CHECK_MS / 1000) - 5)
      .catch(() => null)
    // Without Redis there is no shared lock; this process checks on its own.
    if (token === null && this.redis.isAvailable()) return
    try {
      await this.evaluate('database', await this.databaseProblem())
      await this.evaluate(
        'redis',
        (await this.redis.ping()) ? null : 'Redis is not answering. Offline sync, emails and live updates are paused.',
      )
      await this.evaluate('queue_failures', await this.queueProblem())
      await this.evaluate('mail_failures', await this.mailProblem())
      if (Date.now() - this.lastStorageCheck > STORAGE_CHECK_EVERY_MS) {
        this.lastStorageCheck = Date.now()
        const storage = await this.diagnostics.storage()
        await this.evaluate(
          'storage',
          storage.writable ? null : `Class photos cannot be saved: ${storage.error ?? 'storage refused a test file'}.`,
        )
      }
      await this.evaluate('maintenance_overdue', await this.maintenanceProblem())
    } catch (error) {
      this.logger.warn(`Health check failed: ${describe(error)}`)
    } finally {
      if (token) await this.redis.releaseLock('system-health-check', token).catch(() => false)
    }
  }

  /** Moves one check between ok and down, recording and announcing only the changes. */
  async evaluate(check: SystemAlertCheck, problem: string | null): Promise<void> {
    const key = `alerts:state:${check}`
    const previous = (await this.redis.getJson<CheckState>(key)) ?? { state: 'ok', since: new Date().toISOString() }
    const now = new Date().toISOString()
    if (problem && previous.state === 'ok') {
      const alert: SystemAlert = { id: randomUUID(), check, state: 'down', message: problem, startedAt: now }
      await this.redis.setJson(key, { state: 'down', since: now, alertId: alert.id }, 30 * 86_400)
      await this.pushHistory(alert)
      this.events?.emit(SYSTEM_ALERT_EVENT, alert)
      await this.announce(`${SYSTEM_ALERT_LABELS[check]}: problem`, problem)
      this.logger.error(`System alert (${check}): ${problem}`)
    } else if (!problem && previous.state === 'down') {
      await this.redis.setJson(key, { state: 'ok', since: now }, 30 * 86_400)
      const history = await this.alerts()
      const open = history.find((alert) => alert.id === previous.alertId)
      if (open) {
        open.state = 'recovered'
        open.endedAt = now
        await this.redis.setJson('alerts:history', history, 30 * 86_400)
        this.events?.emit(SYSTEM_ALERT_EVENT, open)
      }
      await this.announce(
        `${SYSTEM_ALERT_LABELS[check]}: back to normal`,
        `Recovered after ${minutesBetween(previous.since, now)}. ${open ? `It started with: ${open.message}` : ''}`.trim(),
      )
      this.logger.log(`System alert cleared (${check})`)
    }
  }

  private async pushHistory(alert: SystemAlert) {
    const history = await this.alerts()
    history.unshift(alert)
    await this.redis.setJson('alerts:history', history.slice(0, ALERT_HISTORY_LIMIT), 30 * 86_400)
  }

  /** In-app notice to IT coordinators and super admins. Silently skipped while the database is down. */
  private async announce(title: string, body: string) {
    if (!this.notifications) return
    try {
      for (const userId of await this.recipientIds()) {
        await this.notifications.notify(userId, { type: 'system_alert', title, body, link: '/faculty/server-status' })
      }
    } catch (error) {
      this.logger.warn(`Could not send the system alert notice: ${describe(error)}`)
    }
  }

  private async recipientIds(): Promise<string[]> {
    if (this.recipients && Date.now() - this.recipients.at < RECIPIENT_CACHE_MS) return this.recipients.ids
    const users = await this.prisma.user.findMany({
      where: { isActive: true, OR: [{ role: 'super_admin' }, { role: 'teacher', isItCoordinator: true }] },
      select: { id: true },
      take: 200,
    })
    this.recipients = { ids: users.map((user) => user.id), at: Date.now() }
    return this.recipients.ids
  }

  private async databaseProblem(): Promise<string | null> {
    try {
      await withTimeout(this.prisma.$queryRaw`SELECT 1`, 5_000)
      return null
    } catch (error) {
      return `The database is not answering (${describe(error).slice(0, 120)}). Sign-ins and check-ins fail.`
    }
  }

  private async queueProblem(): Promise<string | null> {
    const queues = await this.diagnostics.queues()
    const failed = queues.reduce((total, queue) => total + queue.counts.failed, 0)
    const baseline = await this.redis.getJson<number>('alerts:queue-failed-baseline')
    await this.redis.setJson('alerts:queue-failed-baseline', failed, 30 * 86_400)
    if (baseline === null || failed - baseline < QUEUE_FAILURE_ALERT_DELTA) return null
    const worst = queues.filter((queue) => queue.recentFailures.length > 0).map((queue) => queue.label)
    return `${failed - baseline} background jobs failed in the last minute${worst.length ? ` (${worst.join(', ')})` : ''}.`
  }

  private async mailProblem(): Promise<string | null> {
    if (!isMailDeliverable((key) => this.config.get<string>(key) ?? process.env[key])) return null
    try {
      const failed = await this.prisma.accountMail.count({
        where: { status: 'failed', queuedAt: { gte: new Date(Date.now() - 3_600_000) } },
      })
      return failed >= MAIL_FAILURE_ALERT_COUNT ? `${failed} emails failed to send in the last hour.` : null
    } catch {
      return null
    }
  }

  private async maintenanceProblem(): Promise<string | null> {
    try {
      const rows = await this.prisma.institutionSetting.findMany({
        where: { key: { in: ['maintenance_mode_enabled', 'maintenance_until', 'maintenance_auto_end'] } },
        select: { key: true, value: true, updatedAt: true },
      })
      const byKey = new Map(rows.map((row) => [row.key, row]))
      const enabled = byKey.get('maintenance_mode_enabled')
      if (enabled?.value !== 'true') return null
      const until = Date.parse(byKey.get('maintenance_until')?.value ?? '')
      const autoEnd = byKey.get('maintenance_auto_end')?.value !== 'false'
      if (Number.isFinite(until)) {
        return !autoEnd && Date.now() > until + MAINTENANCE_OVERDUE_GRACE_MS
          ? 'Maintenance is still on although its end time passed. Turn it off in Settings → System.'
          : null
      }
      return Date.now() - enabled.updatedAt.getTime() > MAINTENANCE_OPEN_ENDED_MS
        ? 'Maintenance has been on for over 4 hours with no end time. Is it still needed?'
        : null
    } catch {
      return null
    }
  }

  // ── Scheduled maintenance ──

  /**
   * Starts a window at `maintenance_starts_at` and, unless `maintenance_auto_end` is 'false', ends it at
   * `maintenance_until`. Changes go through the settings service, which audits them (actor `system`) and
   * refreshes the maintenance cache on every instance.
   */
  @Interval(SCHEDULE_CHECK_MS)
  async runMaintenanceSchedule(now = Date.now()): Promise<void> {
    if (!this.settings) return
    const token = await this.redis.acquireLock('maintenance-schedule', 25).catch(() => null)
    if (token === null && this.redis.isAvailable()) return
    try {
      const rows = await this.prisma.institutionSetting.findMany({
        where: {
          key: {
            in: ['maintenance_mode_enabled', 'maintenance_starts_at', 'maintenance_until', 'maintenance_auto_end'],
          },
        },
        select: { key: true, value: true },
      })
      const value = (key: string) => rows.find((row) => row.key === key)?.value?.trim() ?? ''
      const enabled = value('maintenance_mode_enabled') === 'true'
      const startsAt = Date.parse(value('maintenance_starts_at'))
      const until = Date.parse(value('maintenance_until'))
      const autoEnd = value('maintenance_auto_end') !== 'false'
      const system = { role: 'system' }

      if (!enabled && Number.isFinite(startsAt) && now >= startsAt) {
        // A window that already ended before it could start is simply dropped.
        if (!(Number.isFinite(until) && now >= until)) {
          await this.settings.set('maintenance_mode_enabled', 'true', 'system', system)
          this.logger.log('Scheduled maintenance started')
        }
        await this.settings.set('maintenance_starts_at', '', 'system', system)
        return
      }
      if (enabled && autoEnd && Number.isFinite(until) && now >= until) {
        await this.settings.set('maintenance_mode_enabled', 'false', 'system', system)
        await this.settings.set('maintenance_until', '', 'system', system)
        this.logger.log('Maintenance ended at its scheduled time')
      }
    } catch (error) {
      this.logger.warn(`Maintenance schedule check failed: ${describe(error)}`)
    } finally {
      if (token) await this.redis.releaseLock('maintenance-schedule', token).catch(() => false)
    }
  }
}

function minutesBetween(from: string, to: string): string {
  const minutes = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000))
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timed out')), ms)
      timer.unref?.()
    }),
  ])
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
