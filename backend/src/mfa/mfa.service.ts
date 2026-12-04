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
  UnauthorizedException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { createHash, randomBytes } from 'node:crypto'
import {
  MFA_BACKUP_CODE_COUNT,
  MFA_ERROR_CODES,
  type MfaBackupCodes,
  type MfaEmailCodeResult,
  type MfaMethod,
  type MfaSetupStart,
  type MfaStatus,
} from '@polycheck/shared'
import { ACCOUNT_MAIL_QUEUED_EVENT } from '../account-activation/account-activation.service'
import type { RequestUser } from '../auth/authenticated-principal'
import { adminCanAccessUser } from '../common/admin-scope'
import { openSecret, sealSecret } from '../common/utils/secret-box'
import { RedisService } from '../infrastructure/redis.service'
import { isMailDeliverable } from '../mail/mail-config'
import { NotificationsService } from '../notifications/notifications.service'
import type { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import {
  generateBackupCodes,
  generateEmailCode,
  generateTotpSecret,
  groupSecret,
  hashBackupCode,
  hashEmailCode,
  maskEmail,
  matchTotp,
  normalizeBackupCode,
  otpauthUrl,
  sameHash,
} from './totp'

/** Outbox kind of the sign-in code email (see mail/account-mail.processor.ts). */
export const MFA_CODE_MAIL_KIND = 'mfa_code'
export const MFA_REQUIRED_PROFESSORS_SETTING = 'mfa_required_professors'

function positiveInt(value: string | undefined, fallback: number) {
  const parsed = value === undefined ? NaN : Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

/** Wrong codes allowed per account before a pause (app, backup and email codes all count). */
const FAILURE_LIMIT = positiveInt(process.env.MFA_FAILURE_LIMIT, 5)
const FAILURE_WINDOW_SECONDS = positiveInt(process.env.MFA_FAILURE_WINDOW_SECONDS, 900)
/** The sign-in step (between password and code) lasts this long. */
const CHALLENGE_TTL_SECONDS = 600
/** An emailed code works this long after it is sent. */
export const MFA_EMAIL_CODE_TTL_MINUTES = 10
const EMAIL_COOLDOWN_SECONDS = 60
const EMAIL_HOURLY_LIMIT = 5
/** A started setup must be confirmed within this time. */
const SETUP_TTL_MS = 30 * 60_000
const SETUP_RATE_LIMIT = 10
const MANAGE_RATE_LIMIT = 10
const MANAGE_RATE_WINDOW_SECONDS = 900
/** The professors setting is read at most this often per process. */
const SETTING_MEMO_MS = 30_000

type MfaRow = {
  userId: string
  secret: string | null
  pendingSecret: string | null
  pendingCreatedAt: Date | null
  enabledAt: Date | null
  lastUsedStep: number | null
  backupCodeHashes: string[]
  version: number
}

type Verified = { method: MfaMethod }

@Injectable()
export class MfaService {
  private readonly logger = new Logger(MfaService.name)
  private professorsMemo: { value: boolean; at: number } | null = null

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  // ── Policy ──

  /** Super admins always (unless the deploy switches it off); professors when the institution says so. */
  async isRequiredFor(role: string): Promise<boolean> {
    if (role === 'super_admin') {
      return (this.config.get<string>('MFA_REQUIRED_SUPER_ADMIN') ?? process.env.MFA_REQUIRED_SUPER_ADMIN) !== 'false'
    }
    if (role === 'teacher') return this.professorsRequired()
    return false
  }

  /** Students never use two-step sign-in. */
  availableFor(role: string): boolean {
    return role === 'super_admin' || role === 'teacher'
  }

  private async professorsRequired(): Promise<boolean> {
    const now = Date.now()
    if (this.professorsMemo && now - this.professorsMemo.at < SETTING_MEMO_MS) return this.professorsMemo.value
    let value = false
    try {
      const row = await this.prisma.institutionSetting.findUnique({
        where: { key: MFA_REQUIRED_PROFESSORS_SETTING },
        select: { value: true },
      })
      value = row?.value === 'true'
    } catch (error) {
      // Keep the last known answer when the database blips; default to not required.
      this.logger.warn(`Could not read ${MFA_REQUIRED_PROFESSORS_SETTING}: ${describe(error)}`)
      value = this.professorsMemo?.value ?? false
    }
    this.professorsMemo = { value, at: now }
    return value
  }

  /** Lets the settings write take effect immediately on this process. */
  forgetPolicyMemo() {
    this.professorsMemo = null
  }

  /** Fields added to every profile reply so clients can route to the setup screen before any 403. */
  async profileFlags(user: { role: string; mfaEnabled?: boolean }) {
    const enabled = user.mfaEnabled === true
    if (!this.availableFor(user.role)) return { mfaEnabled: false, mfaSetupRequired: false }
    return { mfaEnabled: enabled, mfaSetupRequired: !enabled && (await this.isRequiredFor(user.role)) }
  }

  // ── Sign-in ──

  /**
   * Second step of a staff sign-in, after the password, account status and maintenance checks passed.
   * Returns when the session may be created; otherwise throws `mfa_required`, `mfa_invalid` or `mfa_locked`.
   */
  async assertLoginStep(
    user: { id: string; role: string; email: string | null; mfaEnabled: boolean },
    mfaCode: string | undefined,
  ): Promise<void> {
    if (!user.mfaEnabled || !this.availableFor(user.role)) return
    const code = mfaCode?.trim()
    if (!code) {
      const mfaToken = await this.issueChallenge(user.id)
      const emailAvailable = this.emailFallbackAvailable(user.email)
      throw new UnauthorizedException({
        code: MFA_ERROR_CODES.REQUIRED,
        message: 'Enter the 6-digit code from your authenticator app.',
        mfaToken,
        mfaMethods: ['totp', 'backup_code', ...(emailAvailable ? (['email'] as const) : [])],
        ...(emailAvailable && user.email ? { emailHint: maskEmail(user.email) } : {}),
      })
    }
    const verified = await this.verifyWithLockout(user.id, user.role, code, { allowEmail: true })
    if (verified.method === 'backup_code') {
      await this.audit(user.id, user.role, 'account.mfa_backup_code_used', {
        remaining: await this.backupRemaining(user.id),
      })
    }
  }

  /** Short-lived handle that lets the sign-in screen ask for an email code without resending the password. */
  private async issueChallenge(userId: string): Promise<string> {
    const raw = randomBytes(32).toString('base64url')
    await this.redis?.setJson(`mfa:challenge:${tokenKey(raw)}`, { userId }, CHALLENGE_TTL_SECONDS)
    return raw
  }

  private emailFallbackAvailable(email: string | null | undefined): boolean {
    return !!email?.includes('@') && isMailDeliverable((key) => this.config.get<string>(key) ?? process.env[key])
  }

  /** Public: email a sign-in code. The token proves the password was just accepted. */
  async requestEmailCode(mfaToken: string, ip?: string): Promise<MfaEmailCodeResult> {
    if (ip && this.redis) {
      const withinIp = await this.redis.consumeRateLimit(`mfa:email:ip:${ip}`, 30, 3600)
      if (!withinIp) throw tooMany('Too many code requests. Please wait a while and try again.')
    }
    const challenge = mfaToken
      ? await this.redis?.getJson<{ userId: string }>(`mfa:challenge:${tokenKey(mfaToken)}`)
      : null
    if (!challenge?.userId) {
      throw new UnauthorizedException({
        code: MFA_ERROR_CODES.CHALLENGE_EXPIRED,
        message: 'This sign-in step expired. Enter your password again.',
      })
    }
    const user = await this.prisma.user.findUnique({
      where: { id: challenge.userId },
      select: { id: true, email: true, role: true, isActive: true, mfaEnabled: true },
    })
    if (!user || !user.isActive || !user.mfaEnabled || !user.email || !this.emailFallbackAvailable(user.email)) {
      throw new BadRequestException({
        code: MFA_ERROR_CODES.EMAIL_UNAVAILABLE,
        message: 'A code cannot be emailed for this account. Use your authenticator app or a backup code.',
      })
    }
    const sentTo = maskEmail(user.email)
    if (this.redis) {
      const cooled = await this.redis.consumeRateLimit(`mfa:email:cooldown:${user.id}`, 1, EMAIL_COOLDOWN_SECONDS)
      if (!cooled) return { ok: true, sentTo }
      const hourly = await this.redis.consumeRateLimit(`mfa:email:hourly:${user.id}`, EMAIL_HOURLY_LIMIT, 3600)
      if (!hourly) {
        throw new BadRequestException({
          code: MFA_ERROR_CODES.EMAIL_UNAVAILABLE,
          message: 'Several codes were already emailed this hour. Use your authenticator app or a backup code.',
        })
      }
    }
    await this.queueEmailCode(user.id)
    return { ok: true, sentTo }
  }

  private async queueEmailCode(userId: string) {
    const inFlight = await this.prisma.accountMail.findFirst({
      where: { userId, kind: MFA_CODE_MAIL_KIND, status: { in: ['queued', 'sending'] } },
      select: { id: true },
    })
    if (inFlight) return
    const row = await this.prisma.accountMail.create({
      data: { userId, kind: MFA_CODE_MAIL_KIND, status: 'queued' },
      select: { id: true },
    })
    // Same event the activation and reset mails use; the outbox worker picks it up.
    this.events?.emit(ACCOUNT_MAIL_QUEUED_EVENT, { id: row.id })
  }

  /**
   * Called by the mail worker at send time: a fresh code, stored only as a hash, valid
   * `MFA_EMAIL_CODE_TTL_MINUTES` from now. Null when the account no longer qualifies.
   */
  async issueEmailCode(userId: string): Promise<{ code: string; to: string; fullName: string } | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, fullName: true, isActive: true, mfaEnabled: true },
    })
    if (!user || !user.isActive || !user.mfaEnabled || !user.email) return null
    const code = generateEmailCode()
    await this.redis?.setJson(
      `mfa:email-code:${userId}`,
      { hash: hashEmailCode(userId, code) },
      MFA_EMAIL_CODE_TTL_MINUTES * 60,
    )
    return { code, to: user.email, fullName: user.fullName }
  }

  // ── Verification ──

  private async verifyWithLockout(
    userId: string,
    role: string,
    rawCode: string,
    options: { allowEmail: boolean; allowBackup?: boolean },
  ): Promise<Verified> {
    const failKey = `mfa:fail:${userId}`
    if (this.redis && (await this.redis.readRateLimit(failKey)) >= FAILURE_LIMIT) {
      throw lockedError()
    }
    const verified = await this.verifyCode(userId, rawCode, options)
    if (verified) {
      await this.redis?.releaseRateLimit(failKey)
      return verified
    }
    const within = this.redis ? await this.redis.consumeRateLimit(failKey, FAILURE_LIMIT, FAILURE_WINDOW_SECONDS) : true
    if (!within || (this.redis && (await this.redis.readRateLimit(failKey)) >= FAILURE_LIMIT)) {
      await this.audit(userId, role, 'account.mfa_locked', { failures: FAILURE_LIMIT })
      await this.notifications?.notify(userId, {
        type: 'account_status_changed',
        title: 'Several wrong sign-in codes',
        body: `Someone entered ${FAILURE_LIMIT} wrong two-step codes for your account, so codes are paused for a few minutes. If this was not you, change your password.`,
        link: '/profile',
      })
      throw lockedError()
    }
    throw new UnauthorizedException({
      code: MFA_ERROR_CODES.INVALID,
      message: 'That code is not right or was already used. Check your authenticator app and try again.',
    })
  }

  /** App code first, then an emailed code (both six digits), then a backup code. */
  private async verifyCode(
    userId: string,
    rawCode: string,
    options: { allowEmail: boolean; allowBackup?: boolean },
  ): Promise<Verified | null> {
    const row = await this.prisma.userMfa.findUnique({ where: { userId } })
    const code = rawCode.replace(/[\s-]/g, '')
    if (/^\d{6}$/.test(code)) {
      const secret = row?.secret ? this.open(row.secret) : null
      if (secret) {
        const step = matchTotp(secret, code)
        if (step !== null) {
          // Each code works once: only a step later than the last accepted one is taken.
          const claimed = await this.prisma.userMfa.updateMany({
            where: { userId, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }] },
            data: { lastUsedStep: step },
          })
          if (claimed.count === 1) return { method: 'totp' }
        }
      }
      if (options.allowEmail && (await this.consumeEmailCode(userId, code))) return { method: 'email' }
      return null
    }
    if (options.allowBackup === false || !row) return null
    const normalized = normalizeBackupCode(code)
    if (!normalized) return null
    return (await this.consumeBackupCode(row, hashBackupCode(normalized))) ? { method: 'backup_code' } : null
  }

  private async consumeEmailCode(userId: string, code: string): Promise<boolean> {
    if (!this.redis) return false
    const key = `mfa:email-code:${userId}`
    const stored = await this.redis.getJson<{ hash: string }>(key)
    if (!stored?.hash || !sameHash(stored.hash, hashEmailCode(userId, code))) return false
    await this.redis.delete(key)
    return true
  }

  /** Removes one backup code; the version check stops two simultaneous uses from both succeeding. */
  private async consumeBackupCode(row: MfaRow, codeHash: string): Promise<boolean> {
    let current: MfaRow | null = row
    for (let attempt = 0; attempt < 3 && current; attempt += 1) {
      if (!current.backupCodeHashes.some((stored) => sameHash(stored, codeHash))) return false
      const remaining = current.backupCodeHashes.filter((stored) => !sameHash(stored, codeHash))
      const updated = await this.prisma.userMfa.updateMany({
        where: { userId: current.userId, version: current.version },
        data: { backupCodeHashes: remaining, version: { increment: 1 } },
      })
      if (updated.count === 1) return true
      current = await this.prisma.userMfa.findUnique({ where: { userId: current.userId } })
    }
    return false
  }

  private async backupRemaining(userId: string): Promise<number> {
    const row = await this.prisma.userMfa.findUnique({ where: { userId }, select: { backupCodeHashes: true } })
    return row?.backupCodeHashes.length ?? 0
  }

  // ── Self-service (signed in) ──

  async status(user: RequestUser): Promise<MfaStatus> {
    this.assertAvailable(user.role)
    const [account, row] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: user.id }, select: { mfaEnabled: true, email: true } }),
      this.prisma.userMfa.findUnique({
        where: { userId: user.id },
        select: { enabledAt: true, backupCodeHashes: true },
      }),
    ])
    if (!account) throw new NotFoundException('User not found')
    return {
      enabled: account.mfaEnabled,
      required: await this.isRequiredFor(user.role),
      enabledAt: account.mfaEnabled ? (row?.enabledAt?.toISOString() ?? null) : null,
      backupCodesRemaining: account.mfaEnabled ? (row?.backupCodeHashes.length ?? 0) : 0,
      emailFallbackAvailable: this.emailFallbackAvailable(account.email),
    }
  }

  async startSetup(user: RequestUser): Promise<MfaSetupStart> {
    this.assertAvailable(user.role)
    await this.limit(`mfa:setup:${user.id}`, SETUP_RATE_LIMIT, 3600)
    const account = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { mfaEnabled: true, email: true, fullName: true },
    })
    if (!account) throw new NotFoundException('User not found')
    if (account.mfaEnabled) {
      throw new ConflictException('Two-step sign-in is already on. Turn it off first to move it to a new phone.')
    }
    const secret = generateTotpSecret()
    const sealed = this.seal(secret)
    await this.prisma.userMfa.upsert({
      where: { userId: user.id },
      create: { userId: user.id, pendingSecret: sealed, pendingCreatedAt: new Date() },
      update: { pendingSecret: sealed, pendingCreatedAt: new Date() },
    })
    const accountLabel = account.email ?? account.fullName
    return { secret: groupSecret(secret), otpauthUrl: otpauthUrl(secret, accountLabel), accountLabel }
  }

  /**
   * Confirms the setup with a code from the app. Every other signed-in device is signed out (they got in with
   * the password alone); the device that turned it on stays signed in.
   */
  async enable(user: RequestUser, rawCode: string): Promise<MfaBackupCodes> {
    this.assertAvailable(user.role)
    await this.limit(`mfa:manage:${user.id}`, MANAGE_RATE_LIMIT, MANAGE_RATE_WINDOW_SECONDS)
    const row = await this.prisma.userMfa.findUnique({ where: { userId: user.id } })
    const account = await this.prisma.user.findUnique({ where: { id: user.id }, select: { mfaEnabled: true } })
    if (account?.mfaEnabled) throw new ConflictException('Two-step sign-in is already on.')
    if (!row?.pendingSecret || !row.pendingCreatedAt || Date.now() - row.pendingCreatedAt.getTime() > SETUP_TTL_MS) {
      throw new BadRequestException('Start the setup again: the QR code expired.')
    }
    const secret = this.open(row.pendingSecret)
    const code = rawCode.replace(/[\s-]/g, '')
    const step = secret ? matchTotp(secret, code) : null
    if (!secret || step === null) {
      throw new BadRequestException({
        code: MFA_ERROR_CODES.INVALID,
        message: 'That code is not right. Check that the app shows PolyCheck and try the newest code.',
      })
    }
    const backupCodes = generateBackupCodes(MFA_BACKUP_CODE_COUNT)
    const now = new Date()
    await this.prisma.$transaction(async (tx) => {
      await tx.userMfa.update({
        where: { userId: user.id },
        data: {
          secret: row.pendingSecret,
          pendingSecret: null,
          pendingCreatedAt: null,
          enabledAt: now,
          lastUsedStep: step,
          backupCodeHashes: backupCodes.map((c) => hashBackupCode(normalizeBackupCode(c)!)),
          version: { increment: 1 },
        },
      })
      await this.endOtherSessions(tx, user, { mfaEnabled: true })
    })
    await this.audit(user.id, user.role, 'account.mfa_enabled', {})
    await this.notifications?.notify(user.id, {
      type: 'account_status_changed',
      title: 'Two-step sign-in is on',
      body: 'Your account now asks for a code from your authenticator app at sign-in. Other devices were signed out.',
      link: '/profile',
    })
    return { backupCodes }
  }

  async disable(user: RequestUser, rawCode: string): Promise<MfaStatus> {
    this.assertAvailable(user.role)
    if (await this.isRequiredFor(user.role)) {
      throw new ConflictException({
        code: MFA_ERROR_CODES.REQUIRED_FOR_ROLE,
        message:
          'Your account must keep two-step sign-in. To move it to a new phone, ask another administrator to reset it.',
      })
    }
    await this.assertEnabled(user.id)
    await this.verifyWithLockout(user.id, user.role, rawCode, { allowEmail: false })
    await this.prisma.$transaction(async (tx) => {
      await tx.userMfa.deleteMany({ where: { userId: user.id } })
      await tx.user.update({ where: { id: user.id }, data: { mfaEnabled: false } })
    })
    await this.audit(user.id, user.role, 'account.mfa_disabled', {})
    await this.notifications?.notify(user.id, {
      type: 'account_status_changed',
      title: 'Two-step sign-in was turned off',
      body: 'Your account now signs in with the password only. If this was not you, change your password now.',
      link: '/profile',
    })
    return this.status(user)
  }

  async regenerateBackupCodes(user: RequestUser, rawCode: string): Promise<MfaBackupCodes> {
    this.assertAvailable(user.role)
    await this.assertEnabled(user.id)
    // An app code is required here: a backup code must not be able to mint ten new ones.
    await this.verifyWithLockout(user.id, user.role, rawCode, { allowEmail: false, allowBackup: false })
    const backupCodes = generateBackupCodes(MFA_BACKUP_CODE_COUNT)
    await this.prisma.userMfa.update({
      where: { userId: user.id },
      data: {
        backupCodeHashes: backupCodes.map((c) => hashBackupCode(normalizeBackupCode(c)!)),
        version: { increment: 1 },
      },
    })
    await this.audit(user.id, user.role, 'account.mfa_backup_codes_regenerated', {})
    return { backupCodes }
  }

  // ── Administrator reset ──

  /**
   * Clears another staff account's two-step sign-in (lost phone) and signs it out everywhere. If the role
   * requires two-step sign-in, the owner must set it up again at the next sign-in.
   */
  async adminReset(actor: RequestUser, targetId: string, reason: string) {
    if (actor.role !== 'super_admin') throw new ForbiddenException('Only administrators can reset two-step sign-in')
    if (actor.id === targetId) {
      throw new BadRequestException(
        'You cannot reset your own two-step sign-in. Use a backup code, or ask another administrator.',
      )
    }
    const cleanReason = reason.trim()
    if (cleanReason.length < 5) throw new BadRequestException('Give a reason of at least 5 characters')
    const target = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true, role: true, department: true, mfaEnabled: true, fullName: true, email: true },
    })
    if (!target) throw new NotFoundException('User not found')
    if (!this.availableFor(target.role)) throw new BadRequestException('Students do not use two-step sign-in')
    if (!adminCanAccessUser(actor, target.department)) {
      throw new ForbiddenException('This account is outside your administrative scope')
    }
    if (target.role === 'super_admin' && actor.scope !== 'institution') {
      throw new ForbiddenException('Only an institution administrator can reset another administrator')
    }
    if (!target.mfaEnabled) throw new BadRequestException('Two-step sign-in is not on for this account')

    await this.prisma.$transaction(async (tx) => {
      await tx.userMfa.deleteMany({ where: { userId: target.id } })
      await tx.user.update({
        where: { id: target.id },
        data: { mfaEnabled: false, authVersion: { increment: 1 } },
      })
      await tx.authSession.deleteMany({ where: { userId: target.id } })
    })
    await this.redis?.releaseRateLimit(`mfa:fail:${target.id}`)
    this.events?.emit('auth.session-replaced', { userId: target.id, reason: 'mfa_reset' })
    await this.audit(
      actor.id,
      actor.role,
      'admin.user.mfa_reset',
      {
        targetUserId: target.id,
        targetName: target.fullName,
        targetRole: target.role,
        reason: cleanReason,
      },
      target.id,
    )
    await this.notifications?.notify(target.id, {
      type: 'account_status_changed',
      title: 'Your two-step sign-in was reset',
      body: 'An administrator reset your two-step sign-in. Sign in again and set it up on your phone.',
      link: '/profile',
    })
    const updated = await this.prisma.user.findUnique({
      where: { id: target.id },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        isActive: true,
        mfaEnabled: true,
        createdAt: true,
        updatedAt: true,
      },
    })
    return updated
  }

  // ── Helpers ──

  /**
   * Bumps `authVersion` so sessions created with the password alone stop working, keeps the caller's own
   * session (its generation is moved forward) and deletes the rest.
   */
  private async endOtherSessions(tx: Prisma.TransactionClient, user: RequestUser, data: Prisma.UserUpdateInput) {
    const updated = await tx.user.update({
      where: { id: user.id },
      data: { ...data, authVersion: { increment: 1 } },
      select: { authVersion: true },
    })
    if (user.authSessionId) {
      await tx.authSession.updateMany({
        where: { id: user.authSessionId, userId: user.id },
        data: { generation: updated.authVersion },
      })
    }
    await tx.authSession.deleteMany({
      where: { userId: user.id, ...(user.authSessionId ? { id: { not: user.authSessionId } } : {}) },
    })
  }

  private assertAvailable(role: string) {
    if (!this.availableFor(role)) throw new ForbiddenException('Two-step sign-in is for staff accounts')
  }

  private async assertEnabled(userId: string) {
    const account = await this.prisma.user.findUnique({ where: { id: userId }, select: { mfaEnabled: true } })
    if (!account?.mfaEnabled) throw new BadRequestException('Two-step sign-in is not on')
  }

  private async limit(key: string, limit: number, windowSeconds: number) {
    if (!this.redis) return
    if (!(await this.redis.consumeRateLimit(key, limit, windowSeconds))) {
      throw tooMany('Too many attempts. Try again in a few minutes.')
    }
  }

  private encryptionSecret(): string {
    return (
      this.config.get<string>('MFA_ENCRYPTION_SECRET') ??
      this.config.get<string>('AI_KEY_ENCRYPTION_SECRET') ??
      this.config.getOrThrow<string>('BETTER_AUTH_SECRET')
    )
  }

  private seal(secret: string): string {
    return sealSecret(secret, this.encryptionSecret())
  }

  private open(sealed: string): string | null {
    return openSecret(sealed, this.encryptionSecret())
  }

  /** Fail-open audit: a log outage must never block a sign-in. Codes and secrets are never recorded. */
  private async audit(
    actorId: string,
    actorRole: string,
    action: string,
    metadata: Prisma.InputJsonValue,
    entityId = actorId,
  ) {
    try {
      await this.prisma.auditLog.create({
        data: { actorId, actorRole, action, entityType: 'user', entityId, metadata },
      })
    } catch (error) {
      this.logger.error(`Could not write ${action} audit row for ${actorId}: ${describe(error)}`)
    }
  }
}

function tokenKey(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 48)
}

function lockedError() {
  return new HttpException(
    {
      code: MFA_ERROR_CODES.LOCKED,
      message: 'Too many wrong codes. Wait about 15 minutes, then try again.',
      remainingMinutes: Math.ceil(FAILURE_WINDOW_SECONDS / 60),
    },
    HttpStatus.TOO_MANY_REQUESTS,
  )
}

function tooMany(message: string) {
  return new HttpException(message, HttpStatus.TOO_MANY_REQUESTS)
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
