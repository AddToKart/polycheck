import { Test } from '@nestjs/testing'
import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { compare, hashSync } from '@node-rs/bcrypt'
import { PrismaService } from '../prisma/prisma.service'
import { RedisService } from '../infrastructure/redis.service'
import { AuthService } from './auth.service'
import { BetterAuthService } from './better-auth.service'
import type { User } from '../prisma/client'
import { DUMMY_PASSWORD_HASH, PASSWORD_HASH_COST } from './password-policy'
import { ConfigService } from '@nestjs/config'
import { NotificationsService } from '../notifications/notifications.service'
import { DeviceBindingService } from '../users/device-binding.service'
import { SystemMaintenanceService } from '../maintenance-mode/system-maintenance.service'

const VALID_PASSWORD = 'correct-horse-battery-staple'
const VALID_HASH = hashSync(VALID_PASSWORD, { cost: 10 })

/** Lets real macrotasks (bcrypt chunks) run while fake timers are installed. */
async function waitForCalls(mock: { mock: { calls: unknown[] } }, count: number, timeoutMs = 5_000) {
  // Wall-clock bound, not iteration bound: native bcrypt (`@node-rs/bcrypt`)
  // resolves from the libuv threadpool after ~50-100 ms of real work, whereas
  // the previous pure-JS implementation resolved on the next microtask. A
  // fixed number of `setImmediate` spins exhausted long before the hash
  // finished. `process.hrtime` is monotonic and is not faked by Jest.
  const deadline = process.hrtime.bigint() + BigInt(timeoutMs) * 1_000_000n
  while (mock.mock.calls.length < count && process.hrtime.bigint() < deadline) {
    await new Promise((resolve) => setImmediate(resolve))
  }
  expect(mock.mock.calls.length).toBeGreaterThanOrEqual(count)
}

function buildUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    studentId: 'S-001',
    fullName: 'Jane Doe',
    email: null,
    authEmail: 'u-user-1@auth.polycheck.invalid',
    authEmailVerified: false,
    password: VALID_HASH,
    role: 'student',
    program: 'BSIT',
    yearLevel: 2,
    department: null,
    photoUrl: null,
    scope: null,
    teacherPublicKey: null,
    isActive: true,
    mustChangePassword: false,
    authVersion: 0,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-07-01'),
    ...overrides,
  } as User
}

describe('AuthService', () => {
  it('uses the same bcrypt work factor for real and unknown-account checks', () => {
    // `@node-rs/bcrypt` does not export `getRounds`; the work factor is the
    // third `$`-delimited segment of the encoded hash.
    expect(Number(DUMMY_PASSWORD_HASH.split('$')[2])).toBe(PASSWORD_HASH_COST)
    expect(PASSWORD_HASH_COST).toBe(12)
  })

  let service: AuthService
  let prisma: {
    user: { findUnique: jest.Mock; update: jest.Mock }
    session: { findMany: jest.Mock }
    authAccount: { upsert: jest.Mock }
    authSession: { deleteMany: jest.Mock; updateMany: jest.Mock; findFirst: jest.Mock }
    $transaction: jest.Mock
  }
  let redis: {
    consumeRateLimit: jest.Mock
    getJson: jest.Mock
    setJson: jest.Mock
    delete: jest.Mock
    setIfAbsent: jest.Mock
    acquireLock: jest.Mock
    releaseLock: jest.Mock
  }
  let betterAuth: {
    signInWithDevice: jest.Mock
    auth: { api: { signInEmail: jest.Mock; signOut: jest.Mock } }
  }
  let events: { emit: jest.Mock }
  let notifications: { notify: jest.Mock }
  let deviceBinding: {
    assertLoginAllowed: jest.Mock
    registerBinding: jest.Mock
    armLogoutCooldown: jest.Mock
    getEffectiveTeacherPermissions: jest.Mock
  }
  let maintenance: { current: jest.Mock; bypasses: jest.Mock }

  beforeEach(async () => {
    prisma = {
      user: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({ authVersion: 1 }) },
      session: { findMany: jest.fn().mockResolvedValue([]) },
      authAccount: { upsert: jest.fn().mockResolvedValue({}) },
      authSession: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findFirst: jest.fn().mockResolvedValue({ id: 'session-new' }),
      },
      $transaction: jest.fn(async (callback: (tx: unknown) => unknown) => callback(prisma)),
    }
    redis = {
      consumeRateLimit: jest.fn().mockResolvedValue(true),
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn(),
      delete: jest.fn().mockResolvedValue(true),
      setIfAbsent: jest.fn().mockResolvedValue(true),
      acquireLock: jest.fn().mockResolvedValue('lock-token'),
      releaseLock: jest.fn().mockResolvedValue(true),
    }
    betterAuth = {
      signInWithDevice: jest.fn().mockResolvedValue({
        headers: new Headers({ 'set-auth-token': 'signed-bearer-token' }),
      }),
      auth: {
        api: {
          signInEmail: jest.fn(),
          signOut: jest.fn().mockResolvedValue({
            headers: new Headers({ 'set-cookie': 'polycheck_access=; Max-Age=0; Path=/' }),
          }),
        },
      },
    }
    events = { emit: jest.fn() }
    notifications = { notify: jest.fn().mockResolvedValue(undefined) }
    deviceBinding = {
      assertLoginAllowed: jest.fn().mockResolvedValue(undefined),
      registerBinding: jest.fn().mockResolvedValue(undefined),
      armLogoutCooldown: jest.fn().mockResolvedValue(null),
      getEffectiveTeacherPermissions: jest.fn().mockResolvedValue({
        canResetStudentPasswords: true,
        canEmergencyUnbindDevices: true,
      }),
    }
    maintenance = {
      current: jest.fn().mockResolvedValue({ enabled: false }),
      bypasses: jest.fn().mockReturnValue(false),
    }

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
        { provide: BetterAuthService, useValue: betterAuth },
        { provide: EventEmitter2, useValue: events },
        { provide: NotificationsService, useValue: notifications },
        { provide: DeviceBindingService, useValue: deviceBinding },
        { provide: SystemMaintenanceService, useValue: maintenance },
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: jest.fn((key: string) =>
              key === 'PRIVACY_NOTICE_VERSION' ? '2026-08-04' : 'https://polycheck.test/privacy',
            ),
          },
        },
      ],
    }).compile()

    service = moduleRef.get(AuthService)
  })

  describe('loginStudent', () => {
    it('returns token and sanitized user for valid student credentials', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())
      const result = await service.loginStudent('S-001', VALID_PASSWORD)
      expect(result.token).toBe('signed-bearer-token')
      expect(result.user.id).toBe('user-1')
      expect(result.user.role).toBe('student')
      expect(result.user.mustChangePassword).toBe(false)
      expect(result.user).not.toHaveProperty('password')
      expect(betterAuth.signInWithDevice).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ email: 'u-user-1@auth.polycheck.invalid' }),
        expect.any(Headers),
        null,
      )
      // A successful login no longer replaces other sessions: the gates decide
      // before the session is created.
      expect(events.emit).not.toHaveBeenCalledWith('auth.session-replaced', expect.anything())
    })

    it('rejects invalid password even when student exists', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())
      await expect(service.loginStudent('S-001', 'wrong-password')).rejects.toThrow(UnauthorizedException)
      expect(betterAuth.signInWithDevice).not.toHaveBeenCalled()
    })

    it('rejects unknown student and exercises DUMMY_HASH compare (timing safety)', async () => {
      prisma.user.findUnique.mockResolvedValue(null)
      await expect(service.loginStudent('S-999', VALID_PASSWORD)).rejects.toThrow(UnauthorizedException)
      expect(redis.consumeRateLimit).toHaveBeenCalledWith('login:student:identity:S-999', 10, 60)
      expect(redis.consumeRateLimit).toHaveBeenCalledWith('login:student:ip:unknown', 30, 60)
    })

    it('forbids when account role is not student', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ role: 'teacher', email: 't@example.edu' }))
      await expect(service.loginStudent('S-001', VALID_PASSWORD)).rejects.toThrow(ForbiddenException)
    })

    it('forbids when account is disabled', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ isActive: false }))
      await expect(service.loginStudent('S-001', VALID_PASSWORD)).rejects.toThrow(ForbiddenException)
    })

    it('returns 429 when rate limit exceeded', async () => {
      redis.consumeRateLimit.mockResolvedValue(false)
      await expect(service.loginStudent('S-001', VALID_PASSWORD)).rejects.toThrow(HttpException)
      try {
        await service.loginStudent('S-001', VALID_PASSWORD)
      } catch (error) {
        expect((error as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS)
      }
    })
  })

  describe('loginFaculty', () => {
    const facultyUser = () =>
      buildUser({
        id: 'teacher-1',
        studentId: null,
        email: 'teacher@example.edu',
        role: 'teacher',
        department: 'CS',
      })

    it('returns auth result for valid faculty credentials (email normalized lowercase)', async () => {
      prisma.user.findUnique.mockResolvedValue(facultyUser())
      const result = await service.loginFaculty('Teacher@Example.edu', VALID_PASSWORD)
      expect(result.token).toBe('signed-bearer-token')
      expect(prisma.user.findUnique.mock.calls[0][0]).toEqual({ where: { email: 'teacher@example.edu' } })
      // Staff logins are never serialized by the student login lock.
      expect(redis.acquireLock).not.toHaveBeenCalled()
      // Staff accounts may hold concurrent sessions: the login replacement
      // broadcast (and its sibling-session revocation server-side) is
      // student-only.
      expect(events.emit).not.toHaveBeenCalledWith('auth.session-replaced', expect.anything())
    })

    it('does not broadcast the login replacement for a super admin login', async () => {
      prisma.user.findUnique.mockResolvedValue(
        buildUser({
          id: 'admin-1',
          email: 'admin@example.edu',
          role: 'super_admin',
          studentId: null,
          department: null,
          scope: 'institution',
        }),
      )
      await service.loginFaculty('admin@example.edu', VALID_PASSWORD)
      expect(events.emit).not.toHaveBeenCalledWith('auth.session-replaced', expect.anything())
    })

    it('creates no session until the second step passes when two-step sign-in is on', async () => {
      const user = { ...facultyUser(), mfaEnabled: true }
      prisma.user.findUnique.mockResolvedValue(user)
      const challenge = new UnauthorizedException({ code: 'mfa_required', mfaToken: 't', mfaMethods: ['totp'] })
      const mfa = {
        assertLoginStep: jest.fn().mockRejectedValueOnce(challenge).mockResolvedValueOnce(undefined),
        profileFlags: jest.fn().mockResolvedValue({ mfaEnabled: true, mfaSetupRequired: false }),
      }
      const withMfa = new AuthService(
        prisma as never,
        redis as never,
        betterAuth as never,
        events as never,
        { getOrThrow: jest.fn() } as never,
        notifications as never,
        deviceBinding as never,
        maintenance as never,
        mfa as never,
      )
      await expect(withMfa.loginFaculty('teacher@example.edu', VALID_PASSWORD)).rejects.toBe(challenge)
      expect(betterAuth.signInWithDevice).not.toHaveBeenCalled()

      const result = await withMfa.loginFaculty(
        'teacher@example.edu',
        VALID_PASSWORD,
        'ip',
        new Headers(),
        undefined,
        '123456',
      )
      expect(mfa.assertLoginStep).toHaveBeenLastCalledWith(user, '123456')
      expect(betterAuth.signInWithDevice).toHaveBeenCalledTimes(1)
      expect(result.user.mfaEnabled).toBe(true)
      expect(result.user.mfaSetupRequired).toBe(false)
    })

    it('rejects invalid password', async () => {
      prisma.user.findUnique.mockResolvedValue(facultyUser())
      await expect(service.loginFaculty('teacher@example.edu', 'bad')).rejects.toThrow(UnauthorizedException)
    })

    it('exercises DUMMY_HASH timing when faculty not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null)
      await expect(service.loginFaculty('ghost@example.edu', VALID_PASSWORD)).rejects.toThrow(UnauthorizedException)
    })

    it('forbids student trying to use faculty login', async () => {
      prisma.user.findUnique.mockResolvedValue(facultyUser())
      // override: a student email-but-student-role account
      prisma.user.findUnique.mockResolvedValueOnce(
        buildUser({ email: 'teacher@example.edu', role: 'student', studentId: 'S-001' }),
      )
      await expect(service.loginFaculty('teacher@example.edu', VALID_PASSWORD)).rejects.toThrow(ForbiddenException)
    })

    it('forbids disabled faculty account', async () => {
      prisma.user.findUnique.mockResolvedValue({ ...facultyUser(), isActive: false })
      await expect(service.loginFaculty('teacher@example.edu', VALID_PASSWORD)).rejects.toThrow(ForbiddenException)
    })

    it('rate limits per normalized email and client address', async () => {
      redis.consumeRateLimit.mockResolvedValue(false)
      await expect(service.loginFaculty('Teacher@Example.edu', VALID_PASSWORD, '127.0.0.1')).rejects.toThrow(
        HttpException,
      )
      expect(redis.consumeRateLimit).toHaveBeenCalledWith('login:faculty:identity:teacher@example.edu', 10, 60)
      expect(redis.consumeRateLimit).toHaveBeenCalledWith('login:faculty:ip:127.0.0.1', 30, 60)
    })
  })

  describe('getProfile', () => {
    it('returns sanitized user for existing id', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())
      const profile = await service.getProfile('user-1')
      expect(profile.id).toBe('user-1')
      expect(profile).not.toHaveProperty('password')
    })

    it('throws NotFoundException when user missing', async () => {
      prisma.user.findUnique.mockResolvedValue(null)
      await expect(service.getProfile('missing')).rejects.toThrow(NotFoundException)
    })
  })

  describe('changePassword', () => {
    it('rotates a forced temporary password and keeps the current session', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce(buildUser({ mustChangePassword: true }))
        .mockResolvedValueOnce(buildUser({ mustChangePassword: false }))

      const result = await service.changePassword('user-1', { newPassword: 'Replacement1!Secure' }, 'auth-sess-1')

      expect(result).toMatchObject({ id: 'user-1', mustChangePassword: false })
      expect(prisma.user.update.mock.calls[0][0].data).toMatchObject({
        mustChangePassword: false,
        authVersion: { increment: 1 },
      })
      expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
        where: { id: 'auth-sess-1', userId: 'user-1' },
        data: { generation: 1 },
      })
      const updateData = prisma.user.update.mock.calls[0][0].data
      await expect(compare('Replacement1!Secure', updateData.password)).resolves.toBe(true)
      expect(prisma.authAccount.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { providerId_accountId: { providerId: 'credential', accountId: 'user-1' } },
          update: expect.objectContaining({ password: updateData.password }),
        }),
      )
      expect(prisma.authSession.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', id: { not: 'auth-sess-1' } },
      })
    })

    it('verifies the current password for voluntary changes and rejects a mismatch', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ mustChangePassword: false }))

      await expect(
        service.changePassword(
          'user-1',
          { currentPassword: 'wrong-password', newPassword: 'Replacement1!Secure' },
          'auth-sess-1',
        ),
      ).rejects.toThrow(UnauthorizedException)
      expect(prisma.user.update).not.toHaveBeenCalled()

      await service.changePassword(
        'user-1',
        { currentPassword: VALID_PASSWORD, newPassword: 'Replacement1!Secure' },
        'auth-sess-1',
      )
      expect(prisma.user.update).toHaveBeenCalled()
    })

    it('requires the current password once the account is no longer forced', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ mustChangePassword: false }))

      await expect(service.changePassword('user-1', { newPassword: 'Replacement1!Secure' })).rejects.toThrow(
        'Current password is required',
      )
      expect(prisma.user.update).not.toHaveBeenCalled()
    })

    it('rate limits password change attempts', async () => {
      redis.consumeRateLimit.mockResolvedValueOnce(false)

      await expect(service.changePassword('user-1', { newPassword: 'Replacement1!Secure' })).rejects.toThrow(
        HttpException,
      )
      expect(prisma.user.findUnique).not.toHaveBeenCalled()
    })
  })

  describe('device-integrity login gates', () => {
    it('rejects a gated login before creating a session', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())
      deviceBinding.assertLoginAllowed.mockRejectedValueOnce(
        new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'active_session_elsewhere',
          activeDeviceKind: 'mobile',
          activeSessionLastActiveAt: '2026-11-10T09:15:00.000Z',
          message: 'Active session elsewhere',
        }),
      )

      await expect(
        service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
          channel: 'web',
          deviceId: 'web-abc',
        }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'active_session_elsewhere',
          activeDeviceKind: 'mobile',
          activeSessionLastActiveAt: '2026-11-10T09:15:00.000Z',
        }),
      })
      expect(betterAuth.signInWithDevice).not.toHaveBeenCalled()
      expect(deviceBinding.registerBinding).not.toHaveBeenCalled()
      expect(prisma.user.update).not.toHaveBeenCalled()
    })

    it('applies the gate to web logins and threads the browser device id', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())

      await service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
        channel: 'web',
        deviceId: 'web-abc',
      })

      expect(deviceBinding.assertLoginAllowed).toHaveBeenCalledWith('user-1', 'web-abc')
      expect(betterAuth.signInWithDevice).toHaveBeenCalledWith(
        'user-1',
        expect.any(Object),
        expect.any(Headers),
        'web-abc',
      )
      expect(deviceBinding.registerBinding).not.toHaveBeenCalled()
    })

    it('binds the installation id after a successful mobile login', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())

      await service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
        channel: 'mobile',
        deviceId: 'mobile-abc',
      })

      expect(deviceBinding.assertLoginAllowed).toHaveBeenCalledWith('user-1', 'mobile-abc')
      expect(betterAuth.signInWithDevice).toHaveBeenCalledWith(
        'user-1',
        expect.any(Object),
        expect.any(Headers),
        'mobile-abc',
      )
      expect(deviceBinding.registerBinding).toHaveBeenCalledWith('user-1', 'mobile-abc', 'student')
    })

    it('fails closed on the gate when a login carries no device id', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())

      await service.loginStudent('S-001', VALID_PASSWORD)

      expect(deviceBinding.assertLoginAllowed).toHaveBeenCalledWith('user-1', null)
      expect(betterAuth.signInWithDevice).toHaveBeenCalledWith('user-1', expect.any(Object), expect.any(Headers), null)
      expect(deviceBinding.registerBinding).not.toHaveBeenCalled()
    })

    it('acquires the per-account lock before the device gate and releases it after the login completes', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())

      await service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
        channel: 'web',
        deviceId: 'web-abc',
      })

      expect(redis.acquireLock).toHaveBeenCalledWith('student-login:user-1', 60)
      expect(redis.acquireLock.mock.invocationCallOrder[0]).toBeLessThan(
        deviceBinding.assertLoginAllowed.mock.invocationCallOrder[0],
      )
      expect(betterAuth.signInWithDevice.mock.invocationCallOrder[0]).toBeLessThan(
        redis.releaseLock.mock.invocationCallOrder[0],
      )
      expect(redis.releaseLock).toHaveBeenCalledWith('student-login:user-1', 'lock-token')
    })

    it('releases the lock when the device gate rejects the login', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())
      deviceBinding.assertLoginAllowed.mockRejectedValueOnce(
        new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          code: 'active_session_elsewhere',
          message: 'Active session elsewhere',
        }),
      )

      await expect(
        service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
          channel: 'web',
          deviceId: 'web-abc',
        }),
      ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'active_session_elsewhere' }) })

      expect(betterAuth.signInWithDevice).not.toHaveBeenCalled()
      expect(redis.releaseLock).toHaveBeenCalledWith('student-login:user-1', 'lock-token')
    })

    it('retries lock contention with backoff and continues once the lease is free', async () => {
      jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] })
      try {
        prisma.user.findUnique.mockResolvedValue(buildUser())
        redis.acquireLock.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce('lock-token')

        const pending = service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
          channel: 'web',
          deviceId: 'web-abc',
        })
        await waitForCalls(redis.acquireLock, 1)
        await jest.advanceTimersByTimeAsync(10_000)

        await expect(pending).resolves.toMatchObject({ token: 'signed-bearer-token' })
        expect(redis.acquireLock).toHaveBeenCalledTimes(3)
        // Two gate evaluations: the pre-lease check and the post-create
        // re-assert that closes the BE-11 cross-device race.
        expect(deviceBinding.assertLoginAllowed).toHaveBeenCalledTimes(2)
        expect(betterAuth.signInWithDevice).toHaveBeenCalledTimes(1)
        expect(redis.releaseLock).toHaveBeenCalledWith('student-login:user-1', 'lock-token')
      } finally {
        jest.useRealTimers()
      }
    })

    it('returns 409 after exhausting contention without gating or creating a session', async () => {
      jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] })
      try {
        prisma.user.findUnique.mockResolvedValue(buildUser())
        redis.acquireLock.mockResolvedValue(null)

        const pending = service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
          channel: 'web',
          deviceId: 'web-abc',
        })
        const rejection = expect(pending).rejects.toMatchObject({
          status: HttpStatus.CONFLICT,
          response: {
            statusCode: HttpStatus.CONFLICT,
            message: 'Another sign-in attempt is in progress. Please try again.',
          },
        })
        await waitForCalls(redis.acquireLock, 1)
        await jest.advanceTimersByTimeAsync(10_000)
        await rejection

        expect(redis.acquireLock).toHaveBeenCalledTimes(10)
        expect(deviceBinding.assertLoginAllowed).not.toHaveBeenCalled()
        expect(betterAuth.signInWithDevice).not.toHaveBeenCalled()
        expect(redis.releaseLock).not.toHaveBeenCalled()
      } finally {
        jest.useRealTimers()
      }
    })

    it('fails open without serialization when Redis is unavailable', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
      try {
        prisma.user.findUnique.mockResolvedValue(buildUser())
        redis.acquireLock.mockRejectedValueOnce(new ServiceUnavailableException('Redis is unavailable'))

        await expect(
          service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
            channel: 'web',
            deviceId: 'web-abc',
          }),
        ).resolves.toMatchObject({ token: 'signed-bearer-token' })

        expect(deviceBinding.assertLoginAllowed).toHaveBeenCalledWith('user-1', 'web-abc')
        expect(betterAuth.signInWithDevice).toHaveBeenCalled()
        expect(redis.releaseLock).not.toHaveBeenCalled()
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('continuing without serialization'))
      } finally {
        warn.mockRestore()
      }
    })

    describe('post-create re-assert (BE-11)', () => {
      it('rejects a racing cross-device login after its session is created and deletes only that row', async () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
        try {
          prisma.user.findUnique.mockResolvedValue(buildUser())
          // The token-addressed delete succeeds, so no fallback lookup runs.
          prisma.authSession.deleteMany.mockResolvedValue({ count: 1 })
          // The pre-check passes (no session yet), the loser's create succeeds,
          // then the winner's row is visible to the re-assert.
          deviceBinding.assertLoginAllowed.mockResolvedValueOnce(undefined).mockRejectedValueOnce(
            new ForbiddenException({
              statusCode: 403,
              error: 'Forbidden',
              code: 'active_session_elsewhere',
              activeDeviceKind: 'mobile',
              activeSessionLastActiveAt: '2026-11-10T09:15:00.000Z',
              message: 'Active session elsewhere',
            }),
          )

          await expect(
            service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
              channel: 'web',
              deviceId: 'web-loser',
            }),
          ).rejects.toMatchObject({
            response: expect.objectContaining({
              code: 'active_session_elsewhere',
              activeDeviceKind: 'mobile',
            }),
          })

          // Only this login's session row is removed — the winner's survives.
          expect(prisma.authSession.deleteMany).toHaveBeenCalledWith({
            where: { userId: 'user-1', token: 'signed-bearer-token' },
          })
          expect(prisma.authSession.deleteMany).toHaveBeenCalledTimes(1)
          expect(prisma.authSession.findFirst).not.toHaveBeenCalled()
          expect(warn).toHaveBeenCalledWith(expect.stringContaining('racing student login'))
          // The losing device never binds, and the lock is always released.
          expect(deviceBinding.registerBinding).not.toHaveBeenCalled()
          expect(redis.releaseLock).toHaveBeenCalledWith('student-login:user-1', 'lock-token')
        } finally {
          warn.mockRestore()
        }
      })

      it('falls back to the newest same-device row when no bearer token was issued', async () => {
        prisma.user.findUnique.mockResolvedValue(buildUser())
        betterAuth.signInWithDevice.mockResolvedValue({ headers: new Headers() })
        deviceBinding.assertLoginAllowed.mockResolvedValueOnce(undefined).mockRejectedValueOnce(
          new ForbiddenException({
            statusCode: 403,
            error: 'Forbidden',
            code: 'device_cooldown_active',
            message: 'Cooldown',
          }),
        )

        await expect(
          service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
            channel: 'web',
            deviceId: 'web-abc',
          }),
        ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'device_cooldown_active' }) })

        expect(prisma.authSession.findFirst).toHaveBeenCalledWith({
          where: { userId: 'user-1', deviceId: 'web-abc' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true },
        })
        expect(prisma.authSession.deleteMany).toHaveBeenCalledWith({
          where: { id: 'session-new', userId: 'user-1' },
        })
      })

      it('does not fail a legitimate login when the re-check hits a transient error', async () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
        try {
          prisma.user.findUnique.mockResolvedValue(buildUser())
          deviceBinding.assertLoginAllowed
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new ServiceUnavailableException('Redis is unavailable'))

          await expect(
            service.loginStudent('S-001', VALID_PASSWORD, '127.0.0.1', new Headers(), {
              channel: 'web',
              deviceId: 'web-abc',
            }),
          ).resolves.toMatchObject({ token: 'signed-bearer-token' })

          expect(prisma.authSession.deleteMany).not.toHaveBeenCalled()
          expect(warn).toHaveBeenCalledWith(expect.stringContaining('Skipped the post-create device re-check'))
        } finally {
          warn.mockRestore()
        }
      })

      it('skips the re-assert for device-less logins so the null-device rule cannot reject its own row', async () => {
        prisma.user.findUnique.mockResolvedValue(buildUser())

        await expect(service.loginStudent('S-001', VALID_PASSWORD)).resolves.toMatchObject({
          token: 'signed-bearer-token',
        })

        expect(deviceBinding.assertLoginAllowed).toHaveBeenCalledTimes(1)
        expect(deviceBinding.assertLoginAllowed).toHaveBeenCalledWith('user-1', null)
      })

      it('never applies the re-assert to staff logins', async () => {
        prisma.user.findUnique.mockResolvedValue(
          buildUser({
            id: 'teacher-1',
            studentId: null,
            email: 'teacher@example.edu',
            role: 'teacher',
            department: 'CS',
          }),
        )

        await service.loginFaculty('teacher@example.edu', VALID_PASSWORD, '127.0.0.1', new Headers(), {
          channel: 'mobile',
        })

        expect(deviceBinding.assertLoginAllowed).not.toHaveBeenCalled()
        expect(prisma.authSession.deleteMany).not.toHaveBeenCalled()
      })
    })

    it('adds effective delegated permissions for teacher logins and profiles', async () => {
      const teacher = buildUser({
        id: 'teacher-1',
        studentId: null,
        email: 'teacher@example.edu',
        role: 'teacher',
        department: 'CS',
      })
      prisma.user.findUnique.mockResolvedValue(teacher)

      const login = await service.loginFaculty('teacher@example.edu', VALID_PASSWORD)
      expect(login.user.delegatedPermissions).toEqual({
        canResetStudentPasswords: true,
        canEmergencyUnbindDevices: true,
      })

      const profile = await service.getProfile('teacher-1')
      expect(profile).toMatchObject({
        id: 'teacher-1',
        delegatedPermissions: { canResetStudentPasswords: true, canEmergencyUnbindDevices: true },
      })
    })
  })

  describe('privacy consent', () => {
    it('returns the configured public notice without authentication state', () => {
      expect(service.privacyNotice()).toEqual({
        version: '2026-08-04',
        url: 'https://polycheck.test/privacy',
        summary: expect.stringContaining('attendance time'),
      })
    })

    it('records acceptance of exactly the current notice version', async () => {
      const accepted = buildUser({
        privacyConsentVersion: '2026-08-04',
        privacyConsentedAt: new Date('2026-08-04T12:00:00Z'),
      })
      prisma.user.update.mockResolvedValue(accepted)

      const result = await service.acceptPrivacyConsent('user-1', '2026-08-04')

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: {
          privacyConsentVersion: '2026-08-04',
          privacyConsentedAt: expect.any(Date),
        },
      })
      expect(result.privacyConsentVersion).toBe('2026-08-04')
    })

    it('rejects stale or invented notice versions without writing', async () => {
      await expect(service.acceptPrivacyConsent('user-1', '2026-01-01')).rejects.toThrow(ForbiddenException)
      expect(prisma.user.update).not.toHaveBeenCalled()
    })
  })

  describe('provisionKey', () => {
    it('stores the public key and returns a message', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())
      prisma.user.update.mockResolvedValue({ ...buildUser(), teacherPublicKey: 'pubkey' })
      const result = await service.provisionKey('user-1', 'pubkey')
      expect(result.message).toBe('Public key provisioned successfully')
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { teacherPublicKey: 'pubkey' },
      })
      expect(notifications.notify).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ type: 'key_provisioned', link: '/faculty' }),
      )
    })

    it('throws NotFoundException when user missing', async () => {
      prisma.user.findUnique.mockResolvedValue(null)
      await expect(service.provisionKey('missing', 'pubkey')).rejects.toThrow(NotFoundException)
    })

    it('invalidates active-session caches when replacing an existing signing key', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ teacherPublicKey: 'old-pubkey' }))
      prisma.user.update.mockResolvedValue(buildUser({ teacherPublicKey: 'new-pubkey' }))
      prisma.session.findMany.mockResolvedValue([{ id: 'sess-1' }, { id: 'sess-2' }])

      await service.provisionKey('user-1', 'new-pubkey')

      expect(redis.acquireLock).toHaveBeenCalledWith('key-rotation:user-1', expect.any(Number))
      expect(prisma.session.findMany).toHaveBeenCalledWith({
        where: { teacherId: 'user-1', isActive: true },
        select: { id: true },
      })
      expect(redis.delete).toHaveBeenCalledWith('active-session:sess-1')
      expect(redis.delete).toHaveBeenCalledWith('active-session:sess-2')
      expect(redis.releaseLock).toHaveBeenCalledWith('key-rotation:user-1', 'lock-token')
    })

    it('rejects a key rotation while another rotation holds the lock', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ teacherPublicKey: 'old-pubkey' }))
      redis.acquireLock.mockResolvedValue(null)

      await expect(service.provisionKey('user-1', 'new-pubkey')).rejects.toThrow('already in progress')
      expect(prisma.user.update).not.toHaveBeenCalled()
    })

    it('commits the DB-authoritative key when cache invalidation cannot be confirmed', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ teacherPublicKey: 'old-pubkey' }))
      prisma.session.findMany.mockResolvedValue([{ id: 'sess-1' }])
      redis.delete.mockResolvedValue(false)

      await expect(service.provisionKey('user-1', 'new-pubkey')).resolves.toEqual({
        message: 'Public key provisioned successfully',
      })
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { teacherPublicKey: 'new-pubkey' },
      })
    })

    it('re-reads the previous key after acquiring the rotation lock and invalidates first-provision races', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ teacherPublicKey: 'concurrently-installed-key' }))
      prisma.session.findMany.mockResolvedValue([{ id: 'sess-1' }])

      await service.provisionKey('user-1', 'new-pubkey')

      expect(redis.acquireLock.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.user.findUnique.mock.invocationCallOrder[0],
      )
      expect(redis.delete).toHaveBeenCalledWith('active-session:sess-1')
      expect(events.emit).toHaveBeenCalledWith('auth.key-provisioned', {
        userId: 'user-1',
        hadPreviousKey: true,
      })
    })

    it('does not report a committed key provision as failed when lock cleanup rejects', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())
      prisma.user.update.mockResolvedValue(buildUser({ teacherPublicKey: 'new-pubkey' }))
      redis.releaseLock.mockRejectedValue(new Error('redis disconnected'))

      await expect(service.provisionKey('user-1', 'new-pubkey')).resolves.toEqual({
        message: 'Public key provisioned successfully',
      })
      expect(prisma.user.update).toHaveBeenCalled()
    })
  })

  describe('revokeKey', () => {
    it('nulls the current signing key and emits an audit event', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1', teacherPublicKey: 'pubkey' })
      prisma.user.update.mockResolvedValue({ id: 'user-1', teacherPublicKey: null })
      prisma.session.findMany.mockResolvedValue([{ id: 'sess-1' }, { id: 'sess-2' }])
      const result = await service.revokeKey('user-1')
      expect(result.revoked).toBe(true)
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { teacherPublicKey: null, attendanceQrKeyVersion: { increment: 1 } },
      })
      expect(redis.delete).toHaveBeenCalledWith('active-session:sess-1')
      expect(redis.delete).toHaveBeenCalledWith('active-session:sess-2')
      expect(events.emit).toHaveBeenCalledWith('auth.key-revoked', {
        userId: 'user-1',
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
      })
    })

    it('does not touch the DB when no key is provisioned', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1', teacherPublicKey: null })
      const result = await service.revokeKey('user-1')
      expect(result.revoked).toBe(false)
      expect(prisma.user.update).not.toHaveBeenCalled()
    })

    it('throws NotFoundException when user missing', async () => {
      prisma.user.findUnique.mockResolvedValue(null)
      await expect(service.revokeKey('missing')).rejects.toThrow(NotFoundException)
    })

    it('returns 429 when rate limit exceeded', async () => {
      redis.consumeRateLimit.mockResolvedValueOnce(false)
      await expect(service.revokeKey('user-1')).rejects.toThrow(HttpException)
    })

    it('commits the DB-authoritative revocation when cache invalidation cannot be confirmed', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1', teacherPublicKey: 'pubkey' })
      prisma.session.findMany.mockResolvedValue([{ id: 'sess-1' }])
      redis.delete.mockResolvedValue(false)

      await expect(service.revokeKey('user-1')).resolves.toEqual(expect.objectContaining({ revoked: true }))
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { teacherPublicKey: null, attendanceQrKeyVersion: { increment: 1 } },
      })
      expect(events.emit).toHaveBeenCalledWith('auth.key-revoked', expect.anything())
    })

    it('does not report a committed revocation as failed when lock cleanup rejects', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-1', teacherPublicKey: 'pubkey' })
      prisma.session.findMany.mockResolvedValue([])
      prisma.user.update.mockResolvedValue({ id: 'user-1', teacherPublicKey: null })
      redis.releaseLock.mockRejectedValue(new Error('redis disconnected'))

      await expect(service.revokeKey('user-1')).resolves.toEqual(expect.objectContaining({ revoked: true }))
      expect(events.emit).toHaveBeenCalledWith('auth.key-revoked', expect.anything())
    })
  })

  describe('logout', () => {
    it('revokes the Better Auth session and returns response headers', async () => {
      const headers = new Headers({ authorization: 'Bearer token' })
      const result = await service.logout(headers)
      expect(result.message).toBe('Logged out successfully')
      expect(betterAuth.auth.api.signOut).toHaveBeenCalledWith({ headers, returnHeaders: true })
      expect(result.headers.get('set-cookie')).toContain('polycheck_access=')
      expect(deviceBinding.armLogoutCooldown).not.toHaveBeenCalled()
    })

    it('revokes the student session before arming the cooldown with the client address', async () => {
      const headers = new Headers({ authorization: 'Bearer token' })
      await service.logout(headers, { id: 'user-1', role: 'student' }, 'mobile-abc', true, '203.0.113.10')

      expect(deviceBinding.armLogoutCooldown).toHaveBeenCalledWith('user-1', 'student', 'mobile-abc', '203.0.113.10')
      expect(betterAuth.auth.api.signOut.mock.invocationCallOrder[0]).toBeLessThan(
        deviceBinding.armLogoutCooldown.mock.invocationCallOrder[0],
      )
    })

    it('never arms a cooldown when the sign-out fails', async () => {
      betterAuth.auth.api.signOut.mockRejectedValueOnce(new Error('better auth unavailable'))

      await expect(
        service.logout(new Headers(), { id: 'user-1', role: 'student' }, 'web-abc', true, '203.0.113.10'),
      ).rejects.toThrow('better auth unavailable')

      expect(deviceBinding.armLogoutCooldown).not.toHaveBeenCalled()
    })

    it('never arms when the caller opts out with armDeviceCooldown: false', async () => {
      await service.logout(new Headers(), { id: 'user-1', role: 'student' }, 'web-abc', false)

      expect(deviceBinding.armLogoutCooldown).not.toHaveBeenCalled()
      expect(betterAuth.auth.api.signOut).toHaveBeenCalled()
    })

    it('never arms when the logout carries no device id', async () => {
      await service.logout(new Headers(), { id: 'user-1', role: 'student' })
      await service.logout(new Headers(), { id: 'user-1', role: 'student' }, '   ')

      expect(deviceBinding.armLogoutCooldown).not.toHaveBeenCalled()
      expect(betterAuth.auth.api.signOut).toHaveBeenCalledTimes(2)
    })

    it('never arms a cooldown for staff logouts', async () => {
      await service.logout(new Headers(), { id: 'teacher-1', role: 'teacher' }, 'web-abc')
      await service.logout(new Headers(), { id: 'admin-1', role: 'super_admin' }, 'web-abc', true)
      expect(deviceBinding.armLogoutCooldown).not.toHaveBeenCalled()
      expect(betterAuth.auth.api.signOut).toHaveBeenCalled()
    })

    it('still completes the logout when arming the cooldown fails', async () => {
      deviceBinding.armLogoutCooldown.mockRejectedValueOnce(new Error('db down'))

      await expect(service.logout(new Headers(), { id: 'user-1', role: 'student' }, 'web-abc')).resolves.toEqual(
        expect.objectContaining({ message: 'Logged out successfully' }),
      )
      expect(betterAuth.auth.api.signOut).toHaveBeenCalled()
    })
  })

  describe('maintenance mode interlock', () => {
    it('blocks a valid student login while maintenance is active', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())
      maintenance.current.mockResolvedValue({ enabled: true, message: 'Down for maintenance' })
      await expect(service.loginStudent('S-001', VALID_PASSWORD)).rejects.toBeInstanceOf(ServiceUnavailableException)
      expect(betterAuth.auth.api.signInEmail).not.toHaveBeenCalled()
    })

    it('returns the canonical 503 body with message and estimated resumption', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())
      maintenance.current.mockResolvedValue({
        enabled: true,
        message: 'Down for maintenance',
        estimatedEnd: '2026-11-01T10:00:00.000Z',
      })
      const error = (await service.loginStudent('S-001', VALID_PASSWORD).then(
        () => null,
        (caught: unknown) => caught,
      )) as ServiceUnavailableException
      expect(error).toBeInstanceOf(ServiceUnavailableException)
      expect(error.getStatus()).toBe(503)
      expect(error.getResponse()).toEqual(
        expect.objectContaining({
          code: 'system_maintenance',
          message: 'Down for maintenance',
          estimatedEnd: '2026-11-01T10:00:00.000Z',
        }),
      )
    })

    it('blocks a non-designated teacher login', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ role: 'teacher', scope: null }))
      maintenance.current.mockResolvedValue({ enabled: true, message: 'Down' })
      await expect(service.loginFaculty('teacher@example.edu', VALID_PASSWORD)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      )
    })

    it('lets an IT coordinator sign in', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ role: 'teacher', isItCoordinator: true }))
      maintenance.current.mockResolvedValue({ enabled: true, message: 'Down' })
      const result = await service.loginFaculty('teacher@example.edu', VALID_PASSWORD)
      expect(result.user.role).toBe('teacher')
    })

    it('lets a super admin sign in', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser({ role: 'super_admin', scope: 'institution' }))
      maintenance.current.mockResolvedValue({ enabled: true, message: 'Down' })
      const result = await service.loginFaculty('admin@example.edu', VALID_PASSWORD)
      expect(result.user.role).toBe('super_admin')
    })

    it('keeps invalid credentials as 401 before the maintenance check', async () => {
      prisma.user.findUnique.mockResolvedValue(buildUser())
      maintenance.current.mockResolvedValue({ enabled: true, message: 'Down' })
      await expect(service.loginStudent('S-001', 'wrong-password')).rejects.toThrow(UnauthorizedException)
    })
  })
})
