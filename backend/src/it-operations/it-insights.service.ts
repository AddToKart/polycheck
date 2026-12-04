import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import {
  IT_ACTIVITY_ACTIONS,
  describeAuditAction,
  type ItAccountDetail,
  type ItActivityEntry,
  type ItActivityKind,
  type ItActivityPage,
  type ItActivityQuery,
  type ItHistoryEntry,
  type ItOverview,
  type ItSessionDeviceKind,
} from '@polycheck/shared'
import type { RequestUser } from '../auth/authenticated-principal'
import { parseIsoDate } from '../common/utils/iso-date'
import type { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { ItAccountsService, deviceKind } from './it-accounts.service'

const DAY = 86_400_000
const MAX_PAGE_SIZE = 50
const HISTORY_LIMIT = 20
const KIND_OF_ACTION = Object.fromEntries(
  Object.entries(IT_ACTIVITY_ACTIONS).map(([kind, action]) => [action, kind as ItActivityKind]),
) as Record<string, ItActivityKind>

/** Account history the IT console shows: changes to the account and the person's own security steps. */
const SELF_SECURITY_ACTIONS = [
  'account.activation_completed',
  'account.password_reset_requested',
  'account.password_reset_completed',
  'account.mfa_enabled',
  'account.mfa_disabled',
  'account.mfa_backup_codes_regenerated',
  'account.mfa_backup_code_used',
  'account.mfa_locked',
  'student.device_cooldown_armed',
  'student.device_unregister',
]

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
const metaOf = (value: Prisma.JsonValue | null): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

/** A campus calendar date (UTC+8) as the instant it starts. */
function campusDayStart(date: string): Date {
  const parsed = parseIsoDate(date)
  if (!parsed) throw new BadRequestException('Dates must use a real YYYY-MM-DD calendar date')
  return new Date(parsed.getTime() - 8 * 3_600_000)
}

/**
 * The read side of the IT console: the figures at the top, one account's full picture, and the history of
 * changes made from the console. Nothing here changes data.
 */
@Injectable()
export class ItInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: ItAccountsService,
  ) {}

  async overview(now = new Date()): Promise<ItOverview> {
    const live: Prisma.AuthSessionWhereInput = { expiresAt: { gt: now } }
    const [roles, disabled, mustChange, invited, staffWithoutTwoStep, sessions, people, recent, lockouts, actions] =
      await Promise.all([
        this.prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
        this.prisma.user.count({ where: { isActive: false } }),
        this.prisma.user.count({ where: { mustChangePassword: true, isActive: true } }),
        this.prisma.user.count({ where: { activationPending: true } }),
        this.prisma.user.count({
          where: { role: { in: ['teacher', 'super_admin'] }, isActive: true, mfaEnabled: false },
        }),
        this.prisma.authSession.findMany({ where: live, select: { deviceId: true } }),
        this.prisma.authSession.groupBy({ by: ['userId'], where: live }),
        this.prisma.authSession.count({ where: { ...live, createdAt: { gte: new Date(now.getTime() - DAY) } } }),
        this.prisma.auditLog.count({
          where: { action: 'account.mfa_locked', createdAt: { gte: new Date(now.getTime() - DAY) } },
        }),
        this.prisma.auditLog.count({
          where: {
            action: { in: Object.values(IT_ACTIVITY_ACTIONS) },
            createdAt: { gte: new Date(now.getTime() - 7 * DAY) },
          },
        }),
      ])
    const byRole = (role: string) => roles.find((row) => row.role === role)?._count._all ?? 0
    const devices: Record<ItSessionDeviceKind, number> = { mobile: 0, web: 0, unknown: 0 }
    for (const session of sessions) devices[deviceKind(session.deviceId)] += 1
    return {
      generatedAt: now.toISOString(),
      accounts: {
        total: roles.reduce((sum, row) => sum + row._count._all, 0),
        students: byRole('student'),
        professors: byRole('teacher'),
        administrators: byRole('super_admin'),
        disabled,
        mustChangePassword: mustChange,
        invited,
        staffWithoutTwoStep,
      },
      sessions: { total: sessions.length, people: people.length, ...devices, startedLast24h: recent },
      twoStepLockouts24h: lockouts,
      actionsLast7Days: actions,
    }
  }

  async accountDetail(actor: RequestUser, id: string): Promise<ItAccountDetail> {
    const account = await this.accounts.findAccount(actor, id)
    if (!account) throw new NotFoundException('Account not found')
    const [sessions, rows] = await Promise.all([
      this.accounts.sessionsOf(actor, id),
      this.prisma.auditLog.findMany({
        where: {
          OR: [
            { entityType: 'user', entityId: id },
            { actorId: id, action: { in: SELF_SECURITY_ACTIONS } },
          ],
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: HISTORY_LIMIT,
        select: { id: true, actorId: true, action: true, metadata: true, createdAt: true },
      }),
    ])
    const names = await this.namesOf(rows.map((row) => row.actorId))
    const history = rows.map((row): ItHistoryEntry => ({
      id: row.id,
      action: row.action,
      label: describeAuditAction(row.action),
      at: row.createdAt.toISOString(),
      actorName: names.get(row.actorId) ?? null,
      bySelf: row.actorId === id,
      reason: text(metaOf(row.metadata).reason),
    }))
    return { account, sessions, history }
  }

  async activity(actor: RequestUser, query: ItActivityQuery): Promise<ItActivityPage> {
    const page = Math.max(1, Math.floor(query.page ?? 1))
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(query.pageSize ?? 25)))
    const from = query.from ? campusDayStart(query.from) : undefined
    const to = query.to ? new Date(campusDayStart(query.to).getTime() + DAY) : undefined
    if (from && to && to <= from) throw new BadRequestException('The end date must be on or after the start date')
    const where: Prisma.AuditLogWhereInput = {
      action: query.kind ? IT_ACTIVITY_ACTIONS[query.kind] : { in: Object.values(IT_ACTIVITY_ACTIONS) },
      ...(query.mine ? { actorId: actor.id } : {}),
      ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {}),
    }
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { id: true, actorId: true, action: true, entityId: true, metadata: true, createdAt: true },
      }),
      this.prisma.auditLog.count({ where }),
    ])
    const names = await this.namesOf(rows.map((row) => row.actorId))
    return {
      items: rows.map((row): ItActivityEntry => {
        const meta = metaOf(row.metadata)
        const kind = text(meta.deviceKind)
        return {
          id: row.id,
          kind: KIND_OF_ACTION[row.action],
          at: row.createdAt.toISOString(),
          actorId: row.actorId,
          actorName: names.get(row.actorId) ?? null,
          targetId: row.entityId,
          targetName: text(meta.targetName),
          targetRole: text(meta.targetRole),
          reason: text(meta.reason),
          sessionsEnded: typeof meta.sessionsEnded === 'number' ? meta.sessionsEnded : null,
          deviceKind: kind === 'mobile' || kind === 'web' || kind === 'unknown' ? kind : null,
        }
      }),
      total,
      page,
      pageSize,
    }
  }

  private async namesOf(ids: string[]) {
    const unique = [...new Set(ids)]
    const users = unique.length
      ? await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } })
      : []
    return new Map(users.map((user) => [user.id, user.fullName]))
  }
}
