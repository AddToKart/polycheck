import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Queue } from 'bullmq'
import IORedis from 'ioredis'
import type { ItMailDiagnostics, ItQueueDiagnostics, ItStorageDiagnostics } from '@polycheck/shared'
import { isMailDeliverable } from '../mail/mail-config'
import { PrismaService } from '../prisma/prisma.service'
import { ProofStorageService } from '../proofs/proof-storage.service'

/** The background job queues, by BullMQ name, with the name IT sees. */
export const DIAGNOSED_QUEUES: ReadonlyArray<{ name: string; label: string }> = [
  { name: 'attendance-sync', label: 'Offline check-in sync' },
  { name: 'account-mail', label: 'Account emails' },
  { name: 'users-import', label: 'Student imports' },
]

const RECENT_FAILURES = 5
const REASON_LENGTH = 300

/**
 * Read-only checks an IT coordinator needs without shell access: background job queues (counts and why recent
 * jobs failed, never the job's data), the email outbox, and whether file storage accepts a write right now.
 */
@Injectable()
export class ItDiagnosticsService implements OnModuleDestroy {
  private readonly logger = new Logger(ItDiagnosticsService.name)
  private connection?: IORedis
  private readonly queueHandles = new Map<string, Queue>()

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly storageService?: ProofStorageService,
  ) {}

  async onModuleDestroy() {
    await Promise.allSettled([...this.queueHandles.values()].map((queue) => queue.close()))
    this.connection?.disconnect()
  }

  async queues(): Promise<ItQueueDiagnostics[]> {
    return Promise.all(DIAGNOSED_QUEUES.map((queue) => this.queue(queue.name, queue.label)))
  }

  private async queue(name: string, label: string): Promise<ItQueueDiagnostics> {
    const empty = { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0 }
    const handle = await this.handle(name)
    if (!handle) return { name, label, available: false, counts: empty, recentFailures: [] }
    try {
      const counts = await handle.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed')
      const failed = await handle.getFailed(0, RECENT_FAILURES - 1)
      return {
        name,
        label,
        available: true,
        counts: {
          waiting: counts.waiting ?? 0,
          active: counts.active ?? 0,
          delayed: counts.delayed ?? 0,
          failed: counts.failed ?? 0,
          completed: counts.completed ?? 0,
        },
        recentFailures: failed.map((job) => ({
          id: String(job.id ?? ''),
          jobName: job.name,
          reason: (job.failedReason ?? 'No reason recorded').slice(0, REASON_LENGTH),
          attempts: job.attemptsMade ?? 0,
          failedAt: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
        })),
      }
    } catch (error) {
      this.logger.warn(`Could not read queue ${name}: ${describe(error)}`)
      return { name, label, available: false, counts: empty, recentFailures: [] }
    }
  }

  private async handle(name: string): Promise<Queue | null> {
    const existing = this.queueHandles.get(name)
    if (existing) return existing
    const redisUrl = this.config.get<string>('REDIS_URL')
    if (!redisUrl) return null
    try {
      if (!this.connection) {
        this.connection = new IORedis(redisUrl, {
          maxRetriesPerRequest: null,
          connectTimeout: 5_000,
          lazyConnect: true,
        })
        await this.connection.connect()
      }
      const queue = new Queue(name, { connection: this.connection })
      this.queueHandles.set(name, queue)
      return queue
    } catch (error) {
      this.logger.warn(`Queue diagnostics unavailable: ${describe(error)}`)
      this.connection?.disconnect()
      this.connection = undefined
      return null
    }
  }

  async mail(): Promise<ItMailDiagnostics> {
    const read = (key: string) => this.config.get<string>(key) ?? process.env[key]
    const now = new Date()
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000)
    const cap = Number(read('MAIL_DAILY_CAP'))
    const [sentToday, queued, sending, failedLast7Days, lastSent, recentFailures] = await Promise.all([
      this.prisma.accountMail.count({ where: { status: 'sent', sentAt: { gte: dayStart } } }),
      this.prisma.accountMail.count({ where: { status: 'queued' } }),
      this.prisma.accountMail.count({ where: { status: 'sending' } }),
      this.prisma.accountMail.count({ where: { status: 'failed', queuedAt: { gte: weekAgo } } }),
      this.prisma.accountMail.findFirst({
        where: { status: 'sent' },
        orderBy: { sentAt: 'desc' },
        select: { sentAt: true },
      }),
      this.prisma.accountMail.findMany({
        where: { status: 'failed' },
        orderBy: { queuedAt: 'desc' },
        take: RECENT_FAILURES,
        select: { kind: true, errorCode: true, queuedAt: true },
      }),
    ])
    return {
      configured: isMailDeliverable(read),
      driver: read('MAIL_DRIVER') ?? 'disabled',
      dailyCap: Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : 100,
      sentToday,
      queued,
      sending,
      failedLast7Days,
      lastSentAt: lastSent?.sentAt?.toISOString() ?? null,
      webhookConfigured: Boolean(read('RESEND_WEBHOOK_SECRET')),
      recentFailures: recentFailures.map((row) => ({
        kind: row.kind,
        errorCode: row.errorCode,
        at: row.queuedAt.toISOString(),
      })),
    }
  }

  /** Writes and removes a tiny file through the same storage the class photos use. */
  async storage(): Promise<ItStorageDiagnostics> {
    const driver = (this.config.get<'local' | 's3'>('STORAGE_DRIVER') ?? 'local') as 'local' | 's3'
    const checkedAt = new Date().toISOString()
    if (!this.storageService) return { driver, writable: false, checkedAt, error: 'Storage is not loaded' }
    const started = Date.now()
    try {
      const reference = await this.storageService.store(Buffer.from('polycheck storage check'), 'txt', 'text/plain')
      await this.storageService.remove(reference)
      return { driver, writable: true, latencyMs: Date.now() - started, checkedAt }
    } catch (error) {
      return {
        driver,
        writable: false,
        latencyMs: Date.now() - started,
        checkedAt,
        error: describe(error).slice(0, 200),
      }
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
