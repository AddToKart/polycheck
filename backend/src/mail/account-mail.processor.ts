import { Injectable, Logger, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { AccountActivationService } from '../account-activation/account-activation.service'
import {
  PasswordResetService,
  PASSWORD_RESET_MAIL_KIND,
  PASSWORD_RESET_TTL_MINUTES,
} from '../password-reset/password-reset.service'
import { MfaService, MFA_CODE_MAIL_KIND, MFA_EMAIL_CODE_TTL_MINUTES } from '../mfa/mfa.service'
import { PrismaService } from '../prisma/prisma.service'
import { buildActivationEmail } from './activation-email'
import { buildPasswordResetEmail } from './password-reset-email'
import { buildMfaCodeEmail } from './mfa-code-email'
import { MailService } from './mail.service'
import { MailSendError } from './mail.types'

export const MAIL_MAX_ATTEMPTS = 5

/**
 * What happened to one outbox row:
 * `sent` delivered to the provider; `retry` a transient failure (row is back to
 * `queued`); `failed` permanently failed; `deferred` not attempted (mail not
 * configured or the daily budget is spent — the row stays `queued`);
 * `skipped` nothing to do (already handled or claimed by another worker).
 */
export type MailOutcome = 'sent' | 'retry' | 'failed' | 'deferred' | 'skipped'

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
}

/**
 * Sends one `AccountMail` row. The raw activation token is created here, at
 * send time, so it is never persisted and the link lifetime starts when the
 * email actually leaves. `queuedAt` doubles as "last state change": a claim and
 * a retry both refresh it, which lets the sweeper recover rows stuck in
 * `sending` after a crash without misreading a row that merely waited long.
 */
@Injectable()
export class AccountMailProcessor {
  private readonly logger = new Logger(AccountMailProcessor.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly activation: AccountActivationService,
    private readonly passwordReset: PasswordResetService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly mfa?: MfaService,
  ) {}

  /** Best effort: a branding lookup failure must never block (or fail) an activation email. */
  private async institutionName(): Promise<string | undefined> {
    try {
      const row = await this.prisma.institutionSetting.findUnique({
        where: { key: 'institution_name' },
        select: { value: true },
      })
      return row?.value?.trim() || undefined
    } catch {
      return undefined
    }
  }

  dailyCap(): number {
    const raw = Number(this.config?.get('MAIL_DAILY_CAP') ?? process.env.MAIL_DAILY_CAP)
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 100
  }

  /** Mails accepted by the provider since 00:00 UTC (Resend's daily quota boundary). */
  async sentToday(now = new Date()): Promise<number> {
    return this.prisma.accountMail.count({
      where: { status: 'sent', sentAt: { gte: startOfUtcDay(now) } },
    })
  }

  async capReached(now = new Date()): Promise<boolean> {
    return (await this.sentToday(now)) >= this.dailyCap()
  }

  async process(id: string): Promise<MailOutcome> {
    if (!this.mail.status().configured) return 'deferred'
    if (await this.capReached()) {
      this.logger.warn('Daily mail budget reached; activation mail stays queued until tomorrow (UTC)')
      return 'deferred'
    }

    const now = new Date()
    const claimed = await this.prisma.accountMail.updateMany({
      where: { id, status: 'queued' },
      data: { status: 'sending', attempts: { increment: 1 }, queuedAt: now, errorCode: null },
    })
    if (claimed.count !== 1) return 'skipped'

    const row = await this.prisma.accountMail.findUnique({
      where: { id },
      select: { id: true, userId: true, kind: true, attempts: true },
    })
    if (!row) return 'skipped'
    let message: { to: string; subject: string; html: string; text: string }
    if (row.kind === 'activation') {
      const built = await this.buildActivation(row.userId)
      if ('failure' in built) return this.fail(id, built.failure)
      message = built.message
    } else if (row.kind === PASSWORD_RESET_MAIL_KIND) {
      const built = await this.buildPasswordReset(row.userId)
      if ('failure' in built) return this.fail(id, built.failure)
      message = built.message
    } else if (row.kind === MFA_CODE_MAIL_KIND) {
      const built = await this.buildMfaCode(row.userId)
      if ('failure' in built) return this.fail(id, built.failure)
      message = built.message
    } else {
      return this.fail(id, 'unsupported_kind')
    }
    try {
      const result = await this.mail.send({
        ...message,
        // One key per attempt: a retry after a lost response must not be replayed
        // against a stale payload (each attempt mints a different link).
        idempotencyKey: `account-mail-${row.id}-${row.attempts}`,
      })
      await this.prisma.accountMail.update({
        where: { id },
        data: { status: 'sent', sentAt: new Date(), providerId: result.providerId, errorCode: null },
      })
      return 'sent'
    } catch (error) {
      const code = error instanceof MailSendError ? error.code : 'send_error'
      const retryable = error instanceof MailSendError ? error.retryable : true
      if (retryable && row.attempts < MAIL_MAX_ATTEMPTS) {
        await this.prisma.accountMail.update({
          where: { id },
          data: { status: 'queued', queuedAt: new Date(), errorCode: code },
        })
        return 'retry'
      }
      return this.fail(id, retryable ? 'max_attempts' : code)
    }
  }

  private async buildActivation(
    userId: string,
  ): Promise<{ message: { to: string; subject: string; html: string; text: string } } | { failure: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, fullName: true, email: true, role: true, isActive: true, activationPending: true },
    })
    if (!user || user.role !== 'student' || !user.isActive || !user.activationPending) {
      return { failure: 'not_pending' }
    }
    const to = user.email?.trim()
    if (!to) return { failure: 'no_email' }

    const issued = await this.activation.issueToken(user.id)
    if (!issued) return { failure: 'not_pending' }

    const link = `${this.frontendBase()}/activate#token=${issued.raw}`
    const email = buildActivationEmail({
      fullName: user.fullName,
      link,
      expiresAt: issued.expiresAt,
      institutionName: await this.institutionName(),
    })
    return { message: { to, subject: email.subject, html: email.html, text: email.text } }
  }

  /** The reset link goes to the contact email the student bound on their own profile, never the login email. */
  private async buildPasswordReset(
    userId: string,
  ): Promise<{ message: { to: string; subject: string; html: string; text: string } } | { failure: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, fullName: true, contactEmail: true, role: true, isActive: true, activationPending: true },
    })
    if (!user || user.role !== 'student' || !user.isActive || user.activationPending) {
      return { failure: 'not_eligible' }
    }
    const to = user.contactEmail?.trim()
    if (!to) return { failure: 'no_email' }

    const issued = await this.passwordReset.issueToken(user.id)
    if (!issued) return { failure: 'not_eligible' }

    const link = `${this.frontendBase()}/reset-password#token=${issued.raw}`
    const email = buildPasswordResetEmail({
      fullName: user.fullName,
      link,
      validMinutes: PASSWORD_RESET_TTL_MINUTES,
      institutionName: await this.institutionName(),
    })
    return { message: { to, subject: email.subject, html: email.html, text: email.text } }
  }

  /** Two-step sign-in code for a staff account; the code is minted here, at send time, and stored hashed. */
  private async buildMfaCode(
    userId: string,
  ): Promise<{ message: { to: string; subject: string; html: string; text: string } } | { failure: string }> {
    if (!this.mfa) return { failure: 'unsupported_kind' }
    const issued = await this.mfa.issueEmailCode(userId)
    if (!issued) return { failure: 'not_eligible' }
    const email = buildMfaCodeEmail({
      fullName: issued.fullName,
      code: issued.code,
      validMinutes: MFA_EMAIL_CODE_TTL_MINUTES,
      institutionName: await this.institutionName(),
    })
    return { message: { to: issued.to, subject: email.subject, html: email.html, text: email.text } }
  }

  /**
   * Crash recovery: rows stuck in `sending` longer than ten minutes go back to
   * `queued` (the claim refreshes `queuedAt`, so this never touches a row that
   * is being sent right now).
   */
  async releaseStaleSending(now = new Date()): Promise<number> {
    const result = await this.prisma.accountMail.updateMany({
      where: { status: 'sending', queuedAt: { lt: new Date(now.getTime() - 10 * 60_000) } },
      data: { status: 'queued', queuedAt: now },
    })
    return result.count
  }

  /** Queued rows nobody has picked up for two minutes (a lost event or a restart). */
  async findOverdueQueued(now = new Date(), limit = 200): Promise<string[]> {
    const rows = await this.prisma.accountMail.findMany({
      where: { status: 'queued', queuedAt: { lt: new Date(now.getTime() - 2 * 60_000) } },
      orderBy: { queuedAt: 'asc' },
      take: limit,
      select: { id: true },
    })
    return rows.map((row) => row.id)
  }

  private async fail(id: string, errorCode: string): Promise<MailOutcome> {
    await this.prisma.accountMail.update({ where: { id }, data: { status: 'failed', errorCode } })
    return 'failed'
  }

  private frontendBase(): string {
    const configured = this.config?.get<string>('FRONTEND_URL') ?? process.env.FRONTEND_URL ?? 'http://localhost:3000'
    return configured.trim().replace(/\/+$/, '')
  }
}
