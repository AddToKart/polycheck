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
import { generateTemporaryPassword } from '../users/password-generator'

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
} as const satisfies Prisma.UserSelect

type AccountRecord = Prisma.UserGetPayload<{ select: typeof ACCOUNT_SELECT }>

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
    const q = query.q?.trim()
    const where: Prisma.UserWhereInput = {
      ...(query.role ? { role: query.role } : {}),
      ...(query.status ? { isActive: query.status === 'active' } : {}),
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: 'insensitive' } },
              { studentId: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    }
    const [records, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: ACCOUNT_SELECT,
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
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
      temporaryPassword = generateTemporaryPassword()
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
      ...(temporaryPassword ? { temporaryPassword } : {}),
    }
  }

  async listSessions(actor: RequestUser, query: ItSessionQuery): Promise<ItSessionPage> {
    const page = Math.max(1, Math.floor(query.page ?? 1))
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(query.pageSize ?? 25)))
    const q = query.q?.trim()
    const userWhere: Prisma.UserWhereInput = {
      ...(query.role ? { role: query.role } : {}),
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: 'insensitive' } },
              { studentId: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    }
    const where: Prisma.AuthSessionWhereInput = {
      expiresAt: { gt: new Date() },
      ...(Object.keys(userWhere).length > 0 ? { user: userWhere } : {}),
    }
    const [rows, total] = await Promise.all([
      this.prisma.authSession.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          userId: true,
          deviceId: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
          updatedAt: true,
          expiresAt: true,
          user: { select: { fullName: true, role: true, studentId: true, isItCoordinator: true } },
        },
      }),
      this.prisma.authSession.count({ where }),
    ])
    return {
      items: rows.map((row): ItSessionRow => ({
        id: row.id,
        userId: row.userId,
        userName: row.user.fullName,
        userRole: row.user.role,
        studentId: row.user.studentId,
        deviceKind: deviceKind(row.deviceId),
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
      })),
      total,
      page,
      pageSize,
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

  private present(
    actor: RequestUser,
    record: AccountRecord,
    activity?: { count: number; lastActiveAt: Date | null },
  ): ItAccountRow {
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
    const result = new Map<string, { count: number; lastActiveAt: Date | null }>()
    if (userIds.length === 0) return result
    const groups = await this.prisma.authSession.groupBy({
      by: ['userId'],
      where: { userId: { in: userIds }, expiresAt: { gt: new Date() } },
      _count: { _all: true },
      _max: { updatedAt: true },
    })
    for (const group of groups) {
      result.set(group.userId, { count: group._count._all, lastActiveAt: group._max.updatedAt ?? null })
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
