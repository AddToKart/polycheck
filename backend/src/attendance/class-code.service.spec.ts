import { encodeBase64Url, shortClassCode } from '@polycheck/shared'
import { ClassCodeService } from './class-code.service'

const tokenFor = (payload: Record<string, unknown>) =>
  `${encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)))}.c2ln`

const basePayload = {
  version: 1,
  sessionId: 's1',
  sectionId: 'sec1',
  teacherId: 't1',
  teacherName: 'Prof',
  subjectId: 'sec1',
  issuedAt: Date.now(),
  validityMinutes: 5,
  gracePeriodMinutes: 5,
  pinRequired: false,
}

function build(tokens: Array<string | null>, setting?: string, allowed = true) {
  const prisma = {
    session: {
      findMany: jest
        .fn()
        .mockResolvedValue(tokens.map((qrToken) => ({ qrToken, startQrToken: null, endQrToken: null }))),
    },
    institutionSetting: { findUnique: jest.fn().mockResolvedValue(setting === undefined ? null : { value: setting }) },
  }
  const redis = { consumeRateLimit: jest.fn().mockResolvedValue(allowed) }
  return { prisma, service: new ClassCodeService(prisma as never, redis as never) }
}

const student = { id: 'stu1', role: 'student' } as never

describe('ClassCodeService', () => {
  const open = tokenFor({ ...basePayload, allowCodeEntry: true })
  const closed = tokenFor({ ...basePayload, sessionId: 's2', allowCodeEntry: false })

  it('finds the QR of one of the student’s running classes', async () => {
    const { service, prisma } = build([closed, open])
    await expect(service.resolve(student, shortClassCode(open).toLowerCase())).resolves.toEqual({ token: open })
    expect(prisma.session.findMany.mock.calls[0][0].where.section).toEqual({
      enrollments: { some: { studentId: 'stu1' } },
    })
  })

  it('refuses a code that is malformed, unknown, not allowed, or switched off', async () => {
    await expect(build([open]).service.resolve(student, 'abc')).rejects.toMatchObject({ status: 400 })
    await expect(build([open]).service.resolve(student, 'ZZZZ-ZZZZ')).rejects.toMatchObject({ status: 404 })
    await expect(build([closed]).service.resolve(student, shortClassCode(closed))).rejects.toMatchObject({
      status: 403,
    })
    await expect(build([open], 'false').service.resolve(student, shortClassCode(open))).rejects.toMatchObject({
      status: 403,
    })
  })

  it('always allows online classes and limits guessing', async () => {
    const online = tokenFor({ ...basePayload, mode: 'online', checkpoint: 'start', validitySeconds: 600 })
    await expect(build([online], 'false').service.resolve(student, shortClassCode(online))).resolves.toEqual({
      token: online,
    })
    await expect(build([open], undefined, false).service.resolve(student, shortClassCode(open))).rejects.toMatchObject({
      status: 429,
    })
  })
})
