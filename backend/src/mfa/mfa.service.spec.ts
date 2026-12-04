import type { ExecutionContext } from '@nestjs/common'
import { HttpException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { MFA_ERROR_CODES } from '@polycheck/shared'
import type { RequestUser } from '../auth/authenticated-principal'
import { MfaSetupGuard } from '../common/guards/mfa-setup.guard'
import { ALLOW_PENDING_MFA_SETUP_KEY } from '../common/decorators/allow-pending-mfa-setup.decorator'
import { MfaService } from './mfa.service'
import { totpCodeAt, totpStep, base32Decode } from './totp'

type Row = Record<string, any>

/** Just enough of Prisma and Redis for the two-step flows, kept in memory. */
function harness(options: { mailConfigured?: boolean; professorsRequired?: boolean } = {}) {
  const users = new Map<string, Row>()
  const mfaRows = new Map<string, Row>()
  const sessions: Row[] = []
  const audits: Row[] = []
  const mails: Row[] = []
  const settings = new Map<string, string>()
  if (options.professorsRequired) settings.set('mfa_required_professors', 'true')

  const matchesStep = (row: Row, where: Row) =>
    !where.OR ||
    where.OR.some((c: Row) =>
      c.lastUsedStep === null ? row.lastUsedStep == null : row.lastUsedStep < c.lastUsedStep.lt,
    )

  const applyUpdate = (row: Row, data: Row) => {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === 'object' && 'increment' in value) row[key] = (row[key] ?? 0) + value.increment
      else row[key] = value
    }
  }

  const prisma: any = {
    user: {
      findUnique: async ({ where }: Row) =>
        (where.id ? users.get(where.id) : [...users.values()].find((u) => u.email === where.email)) ?? null,
      update: async ({ where, data }: Row) => {
        const row = users.get(where.id)!
        applyUpdate(row, data)
        return row
      },
    },
    userMfa: {
      findUnique: async ({ where }: Row) => (mfaRows.has(where.userId) ? { ...mfaRows.get(where.userId) } : null),
      upsert: async ({ where, create, update }: Row) => {
        const existing = mfaRows.get(where.userId)
        if (existing) applyUpdate(existing, update)
        else
          mfaRows.set(where.userId, { version: 0, backupCodeHashes: [], lastUsedStep: null, secret: null, ...create })
        return mfaRows.get(where.userId)
      },
      update: async ({ where, data }: Row) => {
        const row = mfaRows.get(where.userId)!
        applyUpdate(row, data)
        return row
      },
      updateMany: async ({ where, data }: Row) => {
        const row = mfaRows.get(where.userId)
        if (!row || !matchesStep(row, where) || (where.version !== undefined && row.version !== where.version)) {
          return { count: 0 }
        }
        applyUpdate(row, data)
        return { count: 1 }
      },
      deleteMany: async ({ where }: Row) => ({ count: mfaRows.delete(where.userId) ? 1 : 0 }),
    },
    authSession: {
      updateMany: async ({ where, data }: Row) => {
        const hit = sessions.filter((s) => s.id === where.id && s.userId === where.userId)
        hit.forEach((s) => Object.assign(s, data))
        return { count: hit.length }
      },
      deleteMany: async ({ where }: Row) => {
        const keep = sessions.filter((s) => !(s.userId === where.userId && (!where.id || s.id !== where.id.not)))
        const removed = sessions.length - keep.length
        sessions.splice(0, sessions.length, ...keep)
        return { count: removed }
      },
    },
    auditLog: { create: async ({ data }: Row) => audits.push(data) },
    accountMail: {
      findFirst: async () => null,
      create: async ({ data }: Row) => {
        const row = { id: `mail-${mails.length + 1}`, ...data }
        mails.push(row)
        return row
      },
    },
    institutionSetting: {
      findUnique: async ({ where }: Row) => (settings.has(where.key) ? { value: settings.get(where.key) } : null),
    },
  }
  prisma.$transaction = async (fn: (tx: unknown) => unknown) => fn(prisma)

  const store = new Map<string, unknown>()
  const counters = new Map<string, number>()
  const redis: any = {
    getJson: async (key: string) => (store.get(key) as unknown) ?? null,
    setJson: async (key: string, value: unknown) => {
      store.set(key, value)
      return true
    },
    delete: async (key: string) => store.delete(key),
    consumeRateLimit: async (key: string, limit: number) => {
      const next = (counters.get(key) ?? 0) + 1
      counters.set(key, next)
      return next <= limit
    },
    readRateLimit: async (key: string) => counters.get(key) ?? 0,
    releaseRateLimit: async (key: string) => void counters.delete(key),
  }
  const config: any = {
    get: (key: string) =>
      ({
        BETTER_AUTH_SECRET: 'test-secret-for-mfa-sealing-0123456789',
        MAIL_DRIVER: options.mailConfigured ? 'log' : 'disabled',
        NODE_ENV: 'test',
      })[key],
    getOrThrow: (key: string) => (key === 'BETTER_AUTH_SECRET' ? 'test-secret-for-mfa-sealing-0123456789' : ''),
  }
  const notifications = { notify: jest.fn(async () => undefined) }
  const events = { emit: jest.fn() }
  const service = new MfaService(prisma, config, redis, notifications as any, events as any)
  return { service, users, mfaRows, sessions, audits, mails, notifications, events, store, counters, settings }
}

const admin: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution', authSessionId: 'sess-a' }
const professor: RequestUser = { id: 'prof-1', role: 'teacher', authSessionId: 'sess-p' }

function seedUser(h: ReturnType<typeof harness>, user: RequestUser, extra: Row = {}) {
  h.users.set(user.id, {
    id: user.id,
    role: user.role,
    email: `${user.id}@example.edu.ph`,
    fullName: `Name ${user.id}`,
    isActive: true,
    mfaEnabled: false,
    authVersion: 0,
    department: null,
    ...extra,
  })
}

/** Runs setup + enable and returns the plain secret and backup codes. */
async function enroll(h: ReturnType<typeof harness>, user: RequestUser, nowMs = Date.now()) {
  const start = await h.service.startSetup(user)
  const secret = start.secret.replace(/\s/g, '')
  const { backupCodes } = await h.service.enable(user, totpCodeAt(secret, totpStep(nowMs)))
  return { secret, backupCodes }
}

async function expectCode(promise: Promise<unknown>, code: string) {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException)
    expect(((error as HttpException).getResponse() as Row).code).toBe(code)
    return error as HttpException
  }
  throw new Error(`expected ${code}`)
}

describe('MfaService', () => {
  it('requires it for super admins, and for professors only when the setting is on', async () => {
    expect(await harness().service.isRequiredFor('super_admin')).toBe(true)
    expect(await harness().service.isRequiredFor('teacher')).toBe(false)
    expect(await harness({ professorsRequired: true }).service.isRequiredFor('teacher')).toBe(true)
    expect(await harness({ professorsRequired: true }).service.isRequiredFor('student')).toBe(false)
  })

  it('setup gives an authenticator link and a valid code turns it on, ending other sessions', async () => {
    const h = harness()
    seedUser(h, admin)
    h.sessions.push(
      { id: 'sess-a', userId: admin.id, generation: 0 },
      { id: 'sess-old', userId: admin.id, generation: 0 },
    )
    const start = await h.service.startSetup(admin)
    expect(start.otpauthUrl).toContain('otpauth://totp/PolyCheck')
    expect(base32Decode(start.secret)).toHaveLength(20)
    // The secret is stored sealed, never as plain text.
    expect(h.mfaRows.get(admin.id)!.pendingSecret).toMatch(/^enc:v1:/)

    const { backupCodes } = await h.service.enable(
      admin,
      totpCodeAt(start.secret.replace(/\s/g, ''), totpStep(Date.now())),
    )
    expect(backupCodes).toHaveLength(10)
    expect(h.users.get(admin.id)!.mfaEnabled).toBe(true)
    expect(h.users.get(admin.id)!.authVersion).toBe(1)
    expect(h.sessions.map((s) => s.id)).toEqual(['sess-a'])
    expect(h.sessions[0].generation).toBe(1)
    expect(h.mfaRows.get(admin.id)!.backupCodeHashes).not.toContain(backupCodes[0])
    expect(h.audits.map((a) => a.action)).toContain('account.mfa_enabled')
  })

  it('refuses a wrong code during setup', async () => {
    const h = harness()
    seedUser(h, admin)
    await h.service.startSetup(admin)
    await expectCode(h.service.enable(admin, '000000'), MFA_ERROR_CODES.INVALID)
    expect(h.users.get(admin.id)!.mfaEnabled).toBe(false)
  })

  it('asks for a code at sign-in, then accepts each app code only once', async () => {
    const h = harness()
    seedUser(h, admin)
    const now = Date.now()
    const { secret } = await enroll(h, admin, now - 30_000)
    const account = h.users.get(admin.id)! as any

    const challenge = await expectCode(h.service.assertLoginStep(account, undefined), MFA_ERROR_CODES.REQUIRED)
    const body = challenge.getResponse() as Row
    expect(body.mfaToken).toEqual(expect.any(String))
    expect(body.mfaMethods).toEqual(['totp', 'backup_code'])
    expect(challenge.getStatus()).toBe(401)

    const code = totpCodeAt(secret, totpStep(now))
    await expect(h.service.assertLoginStep(account, code)).resolves.toBeUndefined()
    // The same code again is refused even though it is still inside its 30 seconds.
    await expectCode(h.service.assertLoginStep(account, code), MFA_ERROR_CODES.INVALID)
  })

  it('accepts each backup code once, however it is typed', async () => {
    const h = harness()
    seedUser(h, admin)
    const { backupCodes } = await enroll(h, admin)
    const account = h.users.get(admin.id)! as any
    const typed = backupCodes[3].toLowerCase().replace('-', ' ')
    await expect(h.service.assertLoginStep(account, typed)).resolves.toBeUndefined()
    expect(h.mfaRows.get(admin.id)!.backupCodeHashes).toHaveLength(9)
    expect(h.audits.map((a) => a.action)).toContain('account.mfa_backup_code_used')
    await expectCode(h.service.assertLoginStep(account, backupCodes[3]), MFA_ERROR_CODES.INVALID)
  })

  it('pauses codes after five wrong ones, records it and tells the owner', async () => {
    const h = harness()
    seedUser(h, admin)
    await enroll(h, admin)
    const account = h.users.get(admin.id)! as any
    for (let i = 0; i < 4; i += 1)
      await expectCode(h.service.assertLoginStep(account, '111111'), MFA_ERROR_CODES.INVALID)
    const locked = await expectCode(h.service.assertLoginStep(account, '111111'), MFA_ERROR_CODES.LOCKED)
    expect(locked.getStatus()).toBe(429)
    expect(h.audits.map((a) => a.action)).toContain('account.mfa_locked')
    expect(h.notifications.notify).toHaveBeenCalled()
    // Even a right code waits out the pause.
    await expectCode(h.service.assertLoginStep(account, '222222'), MFA_ERROR_CODES.LOCKED)
  })

  it('emails a code only with a live sign-in step, and that code signs in once', async () => {
    const h = harness({ mailConfigured: true })
    seedUser(h, admin)
    await enroll(h, admin)
    const account = h.users.get(admin.id)! as any
    await expectCode(h.service.requestEmailCode('not-a-token'), MFA_ERROR_CODES.CHALLENGE_EXPIRED)

    const challenge = await expectCode(h.service.assertLoginStep(account, undefined), MFA_ERROR_CODES.REQUIRED)
    const body = challenge.getResponse() as Row
    expect(body.mfaMethods).toContain('email')
    expect(body.emailHint).toBe('a***@example.edu.ph')

    const sent = await h.service.requestEmailCode(body.mfaToken)
    expect(sent.sentTo).toBe('a***@example.edu.ph')
    expect(h.mails).toHaveLength(1)
    expect(h.mails[0].kind).toBe('mfa_code')

    const issued = await h.service.issueEmailCode(admin.id)
    expect(issued!.code).toMatch(/^\d{6}$/)
    await expect(h.service.assertLoginStep(account, issued!.code)).resolves.toBeUndefined()
    await expectCode(h.service.assertLoginStep(account, issued!.code), MFA_ERROR_CODES.INVALID)
  })

  it('does not let a super admin turn it off, but lets a professor', async () => {
    const h = harness()
    seedUser(h, admin)
    seedUser(h, professor)
    await enroll(h, admin)
    await expectCode(h.service.disable(admin, '123456'), MFA_ERROR_CODES.REQUIRED_FOR_ROLE)

    const now = Date.now()
    const { secret } = await enroll(h, professor, now - 30_000)
    await h.service.disable(professor, totpCodeAt(secret, totpStep(now)))
    expect(h.users.get(professor.id)!.mfaEnabled).toBe(false)
    expect(h.mfaRows.has(professor.id)).toBe(false)
  })

  it('new backup codes need an app code, not a backup code', async () => {
    const h = harness()
    seedUser(h, professor)
    const now = Date.now()
    const { secret, backupCodes } = await enroll(h, professor, now - 30_000)
    await expectCode(h.service.regenerateBackupCodes(professor, backupCodes[0]), MFA_ERROR_CODES.INVALID)
    const fresh = await h.service.regenerateBackupCodes(professor, totpCodeAt(secret, totpStep(now)))
    expect(fresh.backupCodes).toHaveLength(10)
    expect(fresh.backupCodes).not.toContain(backupCodes[1])
  })

  it('an administrator resets another account, signing it out; never their own', async () => {
    const h = harness()
    seedUser(h, admin)
    seedUser(h, professor)
    await enroll(h, professor)
    h.sessions.push({ id: 'p-1', userId: professor.id }, { id: 'p-2', userId: professor.id })

    await expect(h.service.adminReset(admin, admin.id, 'lost phone')).rejects.toThrow(/your own/)
    await expect(h.service.adminReset(admin, professor.id, 'x')).rejects.toThrow(/reason/)

    await h.service.adminReset(admin, professor.id, 'Lost phone, confirmed in person')
    expect(h.users.get(professor.id)!.mfaEnabled).toBe(false)
    expect(h.mfaRows.has(professor.id)).toBe(false)
    expect(h.sessions.filter((s) => s.userId === professor.id)).toHaveLength(0)
    const entry = h.audits.find((a) => a.action === 'admin.user.mfa_reset')!
    expect(entry.actorId).toBe(admin.id)
    expect(entry.entityId).toBe(professor.id)
    expect(entry.metadata.reason).toBe('Lost phone, confirmed in person')
    expect(h.events.emit).toHaveBeenCalledWith('auth.session-replaced', { userId: professor.id, reason: 'mfa_reset' })
  })

  it('profile flags send a super admin without two-step sign-in to setup', async () => {
    const h = harness()
    expect(await h.service.profileFlags({ role: 'super_admin', mfaEnabled: false })).toEqual({
      mfaEnabled: false,
      mfaSetupRequired: true,
    })
    expect(await h.service.profileFlags({ role: 'teacher', mfaEnabled: false })).toEqual({
      mfaEnabled: false,
      mfaSetupRequired: false,
    })
    expect(await h.service.profileFlags({ role: 'student', mfaEnabled: true })).toEqual({
      mfaEnabled: false,
      mfaSetupRequired: false,
    })
  })
})

describe('MfaSetupGuard', () => {
  function context(user: Partial<RequestUser> | undefined, allowed = false): ExecutionContext {
    const handler = () => undefined
    if (allowed) Reflect.defineMetadata(ALLOW_PENDING_MFA_SETUP_KEY, true, handler)
    return {
      getType: () => 'http',
      getHandler: () => handler,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as unknown as ExecutionContext
  }
  const guard = new MfaSetupGuard(new Reflector(), harness().service)

  it('blocks a super admin who has not set it up', async () => {
    await expect(guard.canActivate(context({ id: 'a', role: 'super_admin', mfaEnabled: false }))).rejects.toMatchObject(
      {
        response: expect.objectContaining({ code: MFA_ERROR_CODES.SETUP_REQUIRED }),
      },
    )
  })

  it('lets through enrolled admins, students, professors not required, and the setup routes', async () => {
    await expect(guard.canActivate(context({ id: 'a', role: 'super_admin', mfaEnabled: true }))).resolves.toBe(true)
    await expect(guard.canActivate(context({ id: 's', role: 'student' }))).resolves.toBe(true)
    await expect(guard.canActivate(context({ id: 't', role: 'teacher', mfaEnabled: false }))).resolves.toBe(true)
    await expect(guard.canActivate(context({ id: 'a', role: 'super_admin', mfaEnabled: false }, true))).resolves.toBe(
      true,
    )
  })
})
