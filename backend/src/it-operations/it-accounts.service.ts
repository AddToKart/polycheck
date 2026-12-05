import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { hash } from '@node-rs/bcrypt'
import { randomUUID } from 'node:crypto'
import type {
  ItAccountAction,
  ItAccountActionResult,
  ItAccountPage,
  ItAccountQuery,
  ItAccountRow,
  ItSessionDeviceKind,
  ItSessionPage,
  ItSessionQuery,
  ItSessionRow,
} from '@polycheck/shared'
import type { RequestUser } from '../auth/authenticated-principal'
import { PASSWORD_HASH_COST } from '../auth/password-policy'
import { NotificationsService } from '../notifications/notifications.service'
import type { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { issueTemporaryPassword } from '../common/temporary-password'
import { describeDevice } from './device-label'

const ACCOUNT_SELECT = {
  id: true,
  fullName: true,
  role: true,
  studentId: true,
  email: true,
  program: true,
  isActive: true,
  mustChangePassword: true,
  mfaEnabled: true,
  isItCoordinator: true,
  createdAt: true,
  activationPending: true,
  boundDeviceId: true,
  deviceCooldownUntil: true,
} as const satisfies Prisma.UserSelect

type AccountRecord = Prisma.UserGetPayload<{ select: typeof ACCOUNT_SELECT }>

const SESSION_SELECT = {
  id: true,
  userId: true,
  deviceId: true,
  ipAddress: true,
  userAgent: true,
  createdAt: true,
  updatedAt: true,
  expiresAt: true,
  user: { select: { fullName: true, role: true, studentId: true, isItCoordinator: true } },
} as const satisfies Prisma.AuthSessionSelect

type SessionRecord = Prisma.AuthSessionGetPayload<{ select: typeof SESSION_SELECT }>

interface SessionActivity {
  count: number
  lastActiveAt: Date | null
  devices: { mobile: number; web: number; unknown: number }
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

function searchWhere(q: string | undefined): Prisma.UserWhereInput {
  const term = q?.trim()
  if (!term) return {}
  return {
    OR: [
      { fullName: { contains: term, mode: 'insensitive' } },
      { studentId: { contains: term, mode: 'insensitive' } },
      { email: { contains: term, mode: 'insensitive' } },
    ],
  }
}

/** The account filters, as one database condition. Exported for tests. */
export function accountWhere(query: ItAccountQuery, now = new Date()): Prisma.UserWhereInput {
  const live: Prisma.AuthSessionListRelationFilter = { some: { expiresAt: { gt: now } } }
  const and: Prisma.UserWhereInput[] = [searchWhere(query.q)]
  if (query.role) and.push({ role: query.role })
  if (query.status) and.push({ isActive: query.status === 'active' })
  if (query.signedIn === 'yes') and.push({ authSessions: live })
  if (query.signedIn === 'no') and.push({ NOT: { authSessions: live } })
  if (query.twoStep) and.push({ mfaEnabled: query.twoStep === 'on' })
  if (query.setup === 'must_change') and.push({ mustChangePassword: true })
  if (query.setup === 'invited') and.push({ activationPending: true })
  if (query.program?.trim()) and.push({ program: { equals: query.program.trim(), mode: 'insensitive' } })
  const used = and.filter((part) => Object.keys(part).length > 0)
  return used.length === 0 ? {} : { AND: used }
}

/** The session filters, as one database condition. Always only unexpired sessions. Exported for tests. */
export function sessionWhere(query: ItSessionQuery, now = new Date()): Prisma.AuthSessionWhereInput {
  const userWhere: Prisma.UserWhereInput = {
    ...searchWhere(query.q),
    ...(query.role ? { role: query.role } : {}),
  }
  const and: Prisma.AuthSessionWhereInput[] = [{ expiresAt: { gt: now } }]
  if (Object.keys(userWhere).length > 0) and.push({ user: userWhere })
  if (query.userId) and.push({ userId: query.userId })
  if (query.device === 'mobile') and.push({ deviceId: { startsWith: 'mobile-' } })
  if (query.device === 'web') and.push({ deviceId: { startsWith: 'web-' } })
  if (query.device === 'unknown') {
    and.push({
      OR: [
        { deviceId: null },
        { AND: [{ NOT: { deviceId: { startsWith: 'mobile-' } } }, { NOT: { deviceId: { startsWith: 'web-' } } }] },
      ],
    })
  }
  if (query.since) {
    const span = query.since === 'hour' ? HOUR : query.since === 'day' ? DAY : 7 * DAY
    and.push({ createdAt: { gte: new Date(now.getTime() - span) } })
  }
  if (query.activity === 'recent') and.push({ updatedAt: { gte: new Date(now.getTime() - DAY) } })
  if (query.activity === 'quiet') and.push({ updatedAt: { lt: new Date(now.getTime() - 7 * DAY) } })
  return and.length === 1 ? and[0] : { AND: and }
}

const MAX_PAGE_SIZE = 50

/** Audit action per IT account action. */
const ACTION_AUDIT: Record<ItAccountAction, string> = {
  disable: 'it.account.disabled',
  enable: 'it.account.enabled',
  sign_out: 'it.account.signed_out',
  reset_password: 'it.account.password_reset',
}

/**
 * Incident response for IT coordinators: find an account, see its sign-in sessions, and disable it, sign it
 * out everywhere or issue a temporary password. Each action needs a reason and is audited.
 *
 * Boundary: a coordinator acts on students and plain professors only. Super admin accounts and other IT
 * coordinators are left to a super admin, and nobody acts on their own account from here.
 */
@Injectable()
export class ItAccountsService {
  private readonly logger = new Logger(ItAccountsService.name)

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly events?: EventEmitter2,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async listAccounts(actor: RequestUser, query: ItAccountQuery): Promise<ItAccountPage> {
    const page = Math.max(1, Math.floor(query.page ?? 1))
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(query.pageSize ?? 25)))
    const where = accountWhere(query)
    const orderBy: Prisma.UserOrderByWithRelationInput[] =
      query.sort === 'newest'
        ? [{ createdAt: 'desc' }, { id: 'asc' }]
        : query.sort === 'sessions'
          ? [{ authSessions: { _count: 'desc' } }, { fullName: 'asc' }, { id: 'asc' }]
          : [{ fullName: 'asc' }, { id: 'asc' }]
    const [records, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: ACCOUNT_SELECT,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.user.count({ where }),
    ])
    const activity = await this.sessionActivity(records.map((record) => record.id))
    return {
      items: records.map((record) => this.present(actor, record, activity.get(record.id))),
      total,
      page,
      pageSize,
    }
  }

  async act(
    actor: RequestUser,
    targetId: string,
    action: ItAccountAction,
    rawReason: string,
    ip?: string,
  ): Promise<ItAccountActionResult> {
    const reason = this.reason(rawReason)
    const target = await this.prisma.user.findUnique({ where: { id: targetId }, select: ACCOUNT_SELECT })
    if (!target) throw new NotFoundException('Account not found')
    this.assertMayChange(actor, target)

    let temporaryPassword: string | undefined
    let temporaryPasswordExpiresAt: string | null = null
    let sessionsEnded = 0
    if (action === 'disable') {
      if (!target.isActive) throw new ConflictException('This account is already disabled')
      sessionsEnded = await this.prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: target.id }, data: { isActive: false, authVersion: { increment: 1 } } })
        return (await tx.authSession.deleteMany({ where: { userId: target.id } })).count
      })
      this.events?.emit('auth.session-replaced', { userId: target.id, reason: 'account_disabled' })
    } else if (action === 'enable') {
      if (target.isActive) throw new ConflictException('This account is already enabled')
      await this.prisma.user.update({ where: { id: target.id }, data: { isActive: true } })
    } else if (action === 'sign_out') {
      sessionsEnded = await this.prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: target.id }, data: { authVersion: { increment: 1 } } })
        return (await tx.authSession.deleteMany({ where: { userId: target.id } })).count
      })
      this.events?.emit('auth.session-replaced', { userId: target.id, reason: 'signed_out_by_it' })
      await this.notify(
        target.id,
        'You were signed out',
        'IT support signed your account out on every device. Sign in again to continue.',
      )
    } else if (action === 'reset_password') {
      const issued = await issueTemporaryPassword(this.prisma)
      temporaryPassword = issued.password
      temporaryPasswordExpiresAt = issued.expiresAt
      const passwordHash = await hash(temporaryPassword, { cost: PASSWORD_HASH_COST })
      const now = new Date()
      sessionsEnded = await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: target.id },
          data: {
            password: passwordHash,
            mustChangePassword: true,
            activationPending: false,
            authVersion: { increment: 1 },
          },
        })
        await tx.accountActivationToken.updateMany({
          where: { userId: target.id, usedAt: null, revokedAt: null },
          data: { revokedAt: now },
        })
        await tx.authAccount.upsert({
          where: { providerId_accountId: { providerId: 'credential', accountId: target.id } },
          update: { password: passwordHash, updatedAt: now },
          create: {
            id: randomUUID(),
            accountId: target.id,
            providerId: 'credential',
            userId: target.id,
            password: passwordHash,
            createdAt: now,
            updatedAt: now,
          },
        })
        return (await tx.authSession.deleteMany({ where: { userId: target.id } })).count
      })
      this.events?.emit('auth.session-replaced', { userId: target.id, reason: 'password_reset' })
      await this.notify(
        target.id,
        'Your password was reset',
        'IT support issued you a temporary password. You will be asked to choose a new one when you sign in.',
      )
    } else {
      throw new BadRequestException('Unknown action')
    }

    await this.audit(actor, ACTION_AUDIT[action], target, { reason, sessionsEnded, ...(ip ? { ipAddress: ip } : {}) })
    const fresh = await this.prisma.user.findUnique({ where: { id: target.id }, select: ACCOUNT_SELECT })
    const activity = await this.sessionActivity([target.id])
    return {
      account: this.present(actor, fresh ?? target, activity.get(target.id)),
      sessionsEnded,
      ...(temporaryPassword ? { temporaryPassword, temporaryPasswordExpiresAt } : {}),
    }
  }

  async listSessions(actor: RequestUser, query: ItSessionQuery): Promise<ItSessionPage> {
    const page = Math.max(1, Math.floor(query.page ?? 1))
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(query.pageSize ?? 25)))
    const where = sessionWhere(query)
    const orderBy: Prisma.AuthSessionOrderByWithRelationInput[] =
      query.sort === 'newest'
        ? [{ createdAt: 'desc' }, { id: 'desc' }]
        : query.sort === 'oldest'
          ? [{ createdAt: 'asc' }, { id: 'asc' }]
          : query.sort === 'expiring'
            ? [{ expiresAt: 'asc' }, { id: 'asc' }]
            : [{ updatedAt: 'desc' }, { id: 'desc' }]
    const [rows, total] = await Promise.all([
      this.prisma.authSession.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: SESSION_SELECT,
      }),
      this.prisma.authSession.count({ where }),
    ])
    return {
      items: rows.map((row) => this.presentSession(actor, row)),
      total,
      page,
      pageSize,
    }
  }

  /** One person's unexpired sessions, most recently used first. */
  async sessionsOf(actor: RequestUser, userId: string): Promise<ItSessionRow[]> {
    const rows = await this.prisma.authSession.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: SESSION_SELECT,
    })
    return rows.map((row) => this.presentSession(actor, row))
  }

  async findAccount(actor: RequestUser, id: string): Promise<ItAccountRow | null> {
    const record = await this.prisma.user.findUnique({ where: { id }, select: ACCOUNT_SELECT })
    if (!record) return null
    const activity = await this.sessionActivity([id])
    return this.present(actor, record, activity.get(id))
  }

  private presentSession(actor: RequestUser, row: SessionRecord): ItSessionRow {
    const kind = deviceKind(row.deviceId)
    return {
      id: row.id,
      userId: row.userId,
      userName: row.user.fullName,
      userRole: row.user.role,
      studentId: row.user.studentId,
      deviceKind: kind,
      deviceLabel: describeDevice(row.userAgent, kind),
      ipAddress: row.ipAddress,
      userAgent: row.userAgent,
      createdAt: row.createdAt.toISOString(),
      lastActiveAt: row.updatedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      current: row.id === actor.authSessionId,
      protected: this.isProtected(
        actor,
        { id: row.userId, role: row.user.role, isItCoordinator: row.user.isItCoordinator },
        true,
      ),
    }
  }

  /** Ends one sign-in session; the person's other devices stay signed in. */
  async endSession(actor: RequestUser, sessionId: string, rawReason: string, ip?: string) {
    const reason = this.reason(rawReason)
    const session = await this.prisma.authSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        userId: true,
        deviceId: true,
        user: { select: ACCOUNT_SELECT },
      },
    })
    if (!session) throw new NotFoundException('That session already ended')
    if (session.id === actor.authSessionId) {
      throw new BadRequestException('This is your own session. Use Sign out instead.')
    }
    if (this.isProtected(actor, session.user, true)) {
      throw new ForbiddenException({
        code: 'it_account_protected',
        message: 'Only a super admin can end this session.',
      })
    }
    const removed = await this.prisma.authSession.deleteMany({ where: { id: session.id } })
    if (removed.count > 0) {
      // Disconnects the person's live sockets; each device then checks its own session, so only this one ends.
      this.events?.emit('auth.session-replaced', { userId: session.userId, reason: 'session_ended_by_it' })
      await this.audit(actor, 'it.session.ended', session.user, {
        reason,
        sessionId: session.id,
        deviceKind: deviceKind(session.deviceId),
        ...(ip ? { ipAddress: ip } : {}),
      })
    }
    return { ended: removed.count > 0 }
  }

  private present(actor: RequestUser, record: AccountRecord, activity?: SessionActivity): ItAccountRow {
    return {
      id: record.id,
      fullName: record.fullName,
      role: record.role as ItAccountRow['role'],
      studentId: record.studentId,
      email: record.email,
      program: record.program,
      isActive: record.isActive,
      mustChangePassword: record.mustChangePassword,
      mfaEnabled: record.mfaEnabled,
      isItCoordinator: record.isItCoordinator,
      activeSessions: activity?.count ?? 0,
      lastActiveAt: activity?.lastActiveAt?.toISOString() ?? null,
      devices: activity?.devices ?? { mobile: 0, web: 0, unknown: 0 },
      createdAt: record.createdAt.toISOString(),
      activationPending: record.activationPending,
      deviceBound: Boolean(record.boundDeviceId),
      deviceCooldownUntil:
        record.deviceCooldownUntil && record.deviceCooldownUntil > new Date()
          ? record.deviceCooldownUntil.toISOString()
          : null,
      protected: this.isProtected(actor, record),
    }
  }

  /**
   * Super admins may act on anyone but themselves. IT coordinators act on students and plain professors only.
   * For sessions (`forSession`) a coordinator may also end their own other sessions.
   */
  private isProtected(
    actor: RequestUser,
    target: { id: string; role: string; isItCoordinator: boolean },
    forSession = false,
  ): boolean {
    if (target.id === actor.id) return !forSession
    if (actor.role === 'super_admin') return false
    return target.role === 'super_admin' || target.isItCoordinator
  }

  private assertMayChange(actor: RequestUser, target: AccountRecord) {
    if (target.id === actor.id) throw new BadRequestException('Use your profile to change your own account')
    if (this.isProtected(actor, target)) {
      throw new ForbiddenException({
        code: 'it_account_protected',
        message: 'Only a super admin can change administrator and IT coordinator accounts.',
      })
    }
  }

  private reason(raw: string): string {
    const reason = (raw ?? '').trim()
    if (reason.length < 5) throw new BadRequestException('Give a reason of at least 5 characters')
    if (reason.length > 300) throw new BadRequestException('Keep the reason under 300 characters')
    return reason
  }

  private async sessionActivity(userIds: string[]) {
    const result = new Map<string, SessionActivity>()
    if (userIds.length === 0) return result
    const rows = await this.prisma.authSession.findMany({
      where: { userId: { in: userIds }, expiresAt: { gt: new Date() } },
      select: { userId: true, deviceId: true, updatedAt: true },
    })
    for (const row of rows) {
      const entry = result.get(row.userId) ?? {
        count: 0,
        lastActiveAt: null,
        devices: { mobile: 0, web: 0, unknown: 0 },
      }
      entry.count += 1
      entry.devices[deviceKind(row.deviceId)] += 1
      if (!entry.lastActiveAt || row.updatedAt > entry.lastActiveAt) entry.lastActiveAt = row.updatedAt
      result.set(row.userId, entry)
    }
    return result
  }

  private async notify(userId: string, title: string, body: string) {
    await this.notifications?.notify(userId, { type: 'account_status_changed', title, body, link: '/profile' })
  }

  /** Fail-open: the action already happened, so a log outage must not report it as failed. */
  private async audit(
    actor: RequestUser,
    action: string,
    target: { id: string; fullName: string; role: string },
    metadata: Record<string, unknown>,
  ) {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: actor.id,
          actorRole: actor.role,
          action,
          entityType: 'user',
          entityId: target.id,
          metadata: { targetName: target.fullName, targetRole: target.role, ...metadata } as Prisma.InputJsonValue,
        },
      })
    } catch (error) {
      this.logger.error(
        `Could not write ${action} audit row: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
}

export function deviceKind(deviceId: string | null | undefined): ItSessionDeviceKind {
  if (deviceId?.startsWith('mobile-')) return 'mobile'
  if (deviceId?.startsWith('web-')) return 'web'
  return 'unknown'
}
