import type { RequestUser } from '../auth/authenticated-principal'
import { ItAccountsService, accountWhere, deviceKind, sessionWhere } from './it-accounts.service'
import { describeDevice } from './device-label'
import { ItInsightsService } from './it-insights.service'
import { SystemHealthService } from './system-health.service'

type Row = Record<string, any>

const it_: RequestUser = { id: 'it-1', role: 'teacher', isItCoordinator: true, authSessionId: 'sess-it' }
const admin: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution', authSessionId: 'sess-admin' }

function accountsHarness() {
  const users = new Map<string, Row>([
    [
      'stu-1',
      {
        id: 'stu-1',
        fullName: 'Ana Student',
        role: 'student',
        studentId: '2026-00001',
        email: null,
        program: 'BSIT',
        isActive: true,
        mustChangePassword: false,
        mfaEnabled: false,
        isItCoordinator: false,
        authVersion: 0,
      },
    ],
    [
      'prof-1',
      {
        id: 'prof-1',
        fullName: 'Ben Professor',
        role: 'teacher',
        studentId: null,
        email: 'ben@x.edu',
        program: null,
        isActive: true,
        mustChangePassword: false,
        mfaEnabled: false,
        isItCoordinator: false,
        authVersion: 0,
      },
    ],
    [
      'it-2',
      {
        id: 'it-2',
        fullName: 'Cy Coordinator',
        role: 'teacher',
        studentId: null,
        email: 'cy@x.edu',
        program: null,
        isActive: true,
        mustChangePassword: false,
        mfaEnabled: true,
        isItCoordinator: true,
        authVersion: 0,
      },
    ],
    [
      'it-1',
      {
        id: 'it-1',
        fullName: 'Ivy IT',
        role: 'teacher',
        studentId: null,
        email: 'ivy@x.edu',
        program: null,
        isActive: true,
        mustChangePassword: false,
        mfaEnabled: true,
        isItCoordinator: true,
        authVersion: 0,
      },
    ],
    [
      'admin-1',
      {
        id: 'admin-1',
        fullName: 'Dee Admin',
        role: 'super_admin',
        studentId: null,
        email: 'dee@x.edu',
        program: null,
        isActive: true,
        mustChangePassword: false,
        mfaEnabled: true,
        isItCoordinator: false,
        authVersion: 0,
      },
    ],
  ])
  const sessions: Row[] = [
    { id: 's1', userId: 'stu-1', deviceId: 'mobile-abc', updatedAt: new Date(), expiresAt: new Date(Date.now() + 1e7) },
    { id: 's2', userId: 'stu-1', deviceId: 'web-xyz', updatedAt: new Date(), expiresAt: new Date(Date.now() + 1e7) },
    { id: 's3', userId: 'admin-1', deviceId: 'web-a', updatedAt: new Date(), expiresAt: new Date(Date.now() + 1e7) },
  ]
  const audits: Row[] = []
  const prisma: any = {
    user: {
      findUnique: async ({ where }: Row) =>
        users.has(where.id) ? { createdAt: new Date(0), activationPending: false, ...users.get(where.id) } : null,
      update: async ({ where, data }: Row) => {
        const row = users.get(where.id)!
        for (const [k, v] of Object.entries(data))
          row[k] = v && typeof v === 'object' && 'increment' in (v as Row) ? row[k] + (v as Row).increment : v
        return row
      },
    },
    authSession: {
      deleteMany: async ({ where }: Row) => {
        const before = sessions.length
        const keep = sessions.filter(
          (s) => !((where.userId && s.userId === where.userId) || (where.id && s.id === where.id)),
        )
        sessions.splice(0, sessions.length, ...keep)
        return { count: before - keep.length }
      },
      findUnique: async ({ where }: Row) => {
        const s = sessions.find((row) => row.id === where.id)
        return s ? { ...s, user: { ...users.get(s.userId) } } : null
      },
      findMany: async ({ where }: Row) =>
        sessions.filter((s) => (where.userId?.in ? where.userId.in.includes(s.userId) : s.userId === where.userId)),
      groupBy: async ({ where }: Row) =>
        where.userId.in
          .map((id: string) => {
            const own = sessions.filter((s) => s.userId === id)
            return own.length
              ? { userId: id, _count: { _all: own.length }, _max: { updatedAt: own[0].updatedAt } }
              : null
          })
          .filter(Boolean),
    },
    accountActivationToken: { updateMany: async () => ({ count: 0 }) },
    authAccount: { upsert: async () => ({}) },
    auditLog: { create: async ({ data }: Row) => audits.push(data) },
  }
  prisma.$transaction = async (fn: (tx: unknown) => unknown) => fn(prisma)
  const events = { emit: jest.fn() }
  const notifications = { notify: jest.fn(async () => undefined) }
  return {
    service: new ItAccountsService(prisma, events as any, notifications as any),
    users,
    sessions,
    audits,
    events,
    notifications,
  }
}

describe('ItAccountsService', () => {
  it('signs a student out everywhere, audited with the reason', async () => {
    const h = accountsHarness()
    const result = await h.service.act(it_, 'stu-1', 'sign_out', 'Phone stolen during finals', '10.0.0.5')
    expect(result.sessionsEnded).toBe(2)
    expect(h.sessions.filter((s) => s.userId === 'stu-1')).toHaveLength(0)
    expect(h.users.get('stu-1')!.authVersion).toBe(1)
    expect(h.events.emit).toHaveBeenCalledWith('auth.session-replaced', { userId: 'stu-1', reason: 'signed_out_by_it' })
    const entry = h.audits.find((a) => a.action === 'it.account.signed_out')!
    expect(entry.entityId).toBe('stu-1')
    expect(entry.metadata).toMatchObject({
      reason: 'Phone stolen during finals',
      sessionsEnded: 2,
      ipAddress: '10.0.0.5',
    })
  })

  it('disables and re-enables a professor, refusing a repeat', async () => {
    const h = accountsHarness()
    await h.service.act(it_, 'prof-1', 'disable', 'Suspicious sign-ins reported')
    expect(h.users.get('prof-1')!.isActive).toBe(false)
    await expect(h.service.act(it_, 'prof-1', 'disable', 'Suspicious sign-ins reported')).rejects.toThrow(
      /already disabled/,
    )
    await h.service.act(it_, 'prof-1', 'enable', 'Cleared after review')
    expect(h.users.get('prof-1')!.isActive).toBe(true)
  })

  it('issues a temporary password once and forces a change', async () => {
    const h = accountsHarness()
    const result = await h.service.act(it_, 'stu-1', 'reset_password', 'Locked out before the exam')
    expect(result.temporaryPassword).toMatch(/^[A-Za-z2-9]{8}$/)
    expect(h.users.get('stu-1')!.mustChangePassword).toBe(true)
    expect(JSON.stringify(h.audits)).not.toContain(result.temporaryPassword)
  })

  it('leaves super admins, other IT coordinators and yourself to someone else', async () => {
    const h = accountsHarness()
    await expect(h.service.act(it_, 'admin-1', 'disable', 'testing the rule')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'it_account_protected' }),
    })
    await expect(h.service.act(it_, 'it-2', 'sign_out', 'testing the rule')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'it_account_protected' }),
    })
    await expect(h.service.act(it_, 'it-1', 'sign_out', 'testing the rule')).rejects.toThrow(/own account/)
    // A super admin may act on an IT coordinator.
    await expect(h.service.act(admin, 'it-2', 'sign_out', 'Coordinator lost laptop')).resolves.toBeDefined()
  })

  it('needs a real reason', async () => {
    const h = accountsHarness()
    await expect(h.service.act(it_, 'stu-1', 'sign_out', '  ok ')).rejects.toThrow(/reason/)
  })

  it('ends one session and keeps the rest; never your own or an admin’s', async () => {
    const h = accountsHarness()
    const result = await h.service.endSession(it_, 's1', 'Unknown phone on the account')
    expect(result.ended).toBe(true)
    expect(h.sessions.map((s) => s.id)).toEqual(['s2', 's3'])
    expect(h.audits.at(-1)).toMatchObject({ action: 'it.session.ended', entityId: 'stu-1' })
    await expect(h.service.endSession(it_, 's3', 'Unknown phone on the account')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'it_account_protected' }),
    })
    h.sessions.push({
      id: 'sess-it',
      userId: 'it-1',
      deviceId: 'web-me',
      updatedAt: new Date(),
      expiresAt: new Date(Date.now() + 1e7),
    })
    await expect(h.service.endSession(it_, 'sess-it', 'my own session')).rejects.toThrow(/your own session/)
  })

  it('tells phones from browsers by the device id', () => {
    expect(deviceKind('mobile-1')).toBe('mobile')
    expect(deviceKind('web-1')).toBe('web')
    expect(deviceKind(null)).toBe('unknown')
  })

  it('reports devices by kind on the account row after an action', async () => {
    const h = accountsHarness()
    const result = await h.service.act(it_, 'prof-1', 'disable', 'Suspicious sign-ins reported')
    expect(result.account.devices).toEqual({ mobile: 0, web: 0, unknown: 0 })
    expect(result.account.createdAt).toBe(new Date(0).toISOString())
  })
})

describe('IT console filters', () => {
  const now = new Date('2026-12-04T10:00:00Z')

  it('combines account filters into one condition', () => {
    expect(accountWhere({})).toEqual({})
    const where = accountWhere(
      { role: 'student', signedIn: 'no', twoStep: 'off', setup: 'invited', program: 'bsit' },
      now,
    )
    expect(where.AND).toEqual(
      expect.arrayContaining([
        { role: 'student' },
        { NOT: { authSessions: { some: { expiresAt: { gt: now } } } } },
        { mfaEnabled: false },
        { activationPending: true },
        { program: { equals: 'bsit', mode: 'insensitive' } },
      ]),
    )
  })

  it('keeps only unexpired sessions and applies device and time filters', () => {
    expect(sessionWhere({}, now)).toEqual({ expiresAt: { gt: now } })
    const where = sessionWhere({ device: 'mobile', since: 'day', activity: 'quiet' }, now)
    expect(where.AND).toEqual(
      expect.arrayContaining([
        { expiresAt: { gt: now } },
        { deviceId: { startsWith: 'mobile-' } },
        { createdAt: { gte: new Date('2026-12-03T10:00:00Z') } },
        { updatedAt: { lt: new Date('2026-11-27T10:00:00Z') } },
      ]),
    )
  })

  it('describes the device in plain words', () => {
    const chrome =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
    expect(describeDevice(chrome, 'web')).toBe('Chrome on Windows')
    expect(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_1) Version/17.1 Safari/605.1.15', 'web')).toBe(
      'Safari on Mac',
    )
    expect(describeDevice('Dart/3.12 (dart:io)', 'mobile')).toBe('PolyCheck app')
    expect(describeDevice('Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile', 'mobile')).toBe(
      'PolyCheck app on Android',
    )
    expect(describeDevice(null, 'unknown')).toBe('Unknown device')
  })
})

describe('ItInsightsService', () => {
  const audit = (over: Row) => ({
    id: over.id ?? 'a1',
    actorId: 'it-1',
    action: 'it.account.disabled',
    entityId: 'stu-1',
    metadata: { targetName: 'Ana Student', targetRole: 'student', reason: 'Phone stolen', sessionsEnded: 2 },
    createdAt: new Date('2026-12-04T02:00:00Z'),
    ...over,
  })

  function insightsHarness(rows: Row[]) {
    const calls: Row[] = []
    const prisma: any = {
      user: {
        groupBy: async () => [
          { role: 'student', _count: { _all: 40 } },
          { role: 'teacher', _count: { _all: 5 } },
          { role: 'super_admin', _count: { _all: 1 } },
        ],
        count: async () => 2,
        findMany: async () => [{ id: 'it-1', fullName: 'Ivy IT' }],
      },
      authSession: {
        findMany: async () => [{ deviceId: 'mobile-1' }, { deviceId: 'web-1' }, { deviceId: null }],
        groupBy: async () => [{ userId: 'a' }, { userId: 'b' }],
        count: async () => 1,
      },
      auditLog: {
        count: async () => rows.length,
        findMany: async (args: Row) => {
          calls.push(args)
          return rows
        },
      },
    }
    return { service: new ItInsightsService(prisma, {} as any), calls }
  }

  it('counts accounts and signed-in devices for the overview', async () => {
    const { service } = insightsHarness([])
    const overview = await service.overview(new Date('2026-12-04T10:00:00Z'))
    expect(overview.accounts).toMatchObject({ total: 46, students: 40, professors: 5, administrators: 1, disabled: 2 })
    expect(overview.sessions).toMatchObject({ total: 3, people: 2, mobile: 1, web: 1, unknown: 1, startedLast24h: 1 })
  })

  it('lists console changes with who, whom and why, filtered by kind and campus dates', async () => {
    const { service, calls } = insightsHarness([audit({})])
    const page = await service.activity(it_, { kind: 'disabled', mine: true, from: '2026-12-04', to: '2026-12-04' })
    expect(page.items[0]).toMatchObject({
      kind: 'disabled',
      actorName: 'Ivy IT',
      targetName: 'Ana Student',
      reason: 'Phone stolen',
      sessionsEnded: 2,
    })
    expect(calls[0].where).toMatchObject({
      action: 'it.account.disabled',
      actorId: 'it-1',
      createdAt: { gte: new Date('2026-12-03T16:00:00Z'), lt: new Date('2026-12-04T16:00:00Z') },
    })
    await expect(service.activity(it_, { from: '2026-12-05', to: '2026-12-04' })).rejects.toThrow(/end date/)
  })
})

describe('SystemHealthService', () => {
  function healthHarness(settingRows: Row[] = []) {
    const store = new Map<string, unknown>()
    const redis: any = {
      getJson: async (key: string) => store.get(key) ?? null,
      setJson: async (key: string, value: unknown) => {
        store.set(key, JSON.parse(JSON.stringify(value)))
        return true
      },
      acquireLock: async () => 'token',
      releaseLock: async () => true,
      isAvailable: () => true,
      ping: async () => true,
    }
    const prisma: any = {
      institutionSetting: { findMany: async () => settingRows },
      user: { findMany: async () => [{ id: 'it-1' }, { id: 'admin-1' }] },
    }
    const settings = { set: jest.fn(async () => ({})) }
    const notifications = { notify: jest.fn(async () => undefined) }
    const events = { emit: jest.fn() }
    const service = new SystemHealthService(
      prisma,
      redis,
      { snapshot: jest.fn() } as any,
      {} as any,
      { get: () => undefined } as any,
      settings as any,
      undefined,
      notifications as any,
      events as any,
    )
    return { service, store, settings, notifications, events }
  }

  it('alerts once when a check goes down and once when it recovers', async () => {
    const h = healthHarness()
    await h.service.evaluate('database', 'The database is not answering.')
    await h.service.evaluate('database', 'The database is not answering.')
    expect(h.notifications.notify).toHaveBeenCalledTimes(2) // two recipients, one alert
    let history = await h.service.alerts()
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({ check: 'database', state: 'down' })

    await h.service.evaluate('database', null)
    history = await h.service.alerts()
    expect(history[0].state).toBe('recovered')
    expect(history[0].endedAt).toEqual(expect.any(String))
    expect(h.notifications.notify).toHaveBeenCalledTimes(4)
    expect(h.events.emit).toHaveBeenCalledWith('system.alert', expect.objectContaining({ state: 'recovered' }))
  })

  it('starts a scheduled maintenance window when its time comes', async () => {
    const start = Date.parse('2026-12-10T08:00:00Z')
    const h = healthHarness([
      { key: 'maintenance_mode_enabled', value: 'false' },
      { key: 'maintenance_starts_at', value: '2026-12-10T08:00:00Z' },
      { key: 'maintenance_until', value: '2026-12-10T10:00:00Z' },
    ])
    await h.service.runMaintenanceSchedule(start - 60_000)
    expect(h.settings.set).not.toHaveBeenCalled()
    await h.service.runMaintenanceSchedule(start + 1_000)
    expect(h.settings.set).toHaveBeenCalledWith('maintenance_mode_enabled', 'true', 'system', { role: 'system' })
    expect(h.settings.set).toHaveBeenCalledWith('maintenance_starts_at', '', 'system', { role: 'system' })
  })

  it('ends maintenance at its end time unless auto-end is off', async () => {
    const end = Date.parse('2026-12-10T10:00:00Z')
    const on = [
      { key: 'maintenance_mode_enabled', value: 'true' },
      { key: 'maintenance_until', value: '2026-12-10T10:00:00Z' },
    ]
    const h = healthHarness(on)
    await h.service.runMaintenanceSchedule(end + 1_000)
    expect(h.settings.set).toHaveBeenCalledWith('maintenance_mode_enabled', 'false', 'system', { role: 'system' })

    const manual = healthHarness([...on, { key: 'maintenance_auto_end', value: 'false' }])
    await manual.service.runMaintenanceSchedule(end + 1_000)
    expect(manual.settings.set).not.toHaveBeenCalled()
  })
})
