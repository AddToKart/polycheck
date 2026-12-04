import type { RequestUser } from '../auth/authenticated-principal'
import { openSecret } from '../common/utils/secret-box'
import { MeetingAttendanceService } from './meeting-attendance.service'

type Row = Record<string, any>

const professor: RequestUser = { id: 'prof-1', role: 'teacher' }
const SECRET = 'test-secret-that-is-long-enough-for-sealing'

function harness(env: Record<string, string> = {}, session: Row = {}) {
  const reports: Row[] = []
  const connections: Row[] = []
  const audits: Row[] = []
  const store = new Map<string, unknown>()
  const classRow = {
    id: 'sess-1',
    sectionId: 'sec-1',
    teacherId: 'prof-1',
    date: '2026-12-04',
    startTime: '09:00',
    mode: 'online',
    heldOnline: false,
    meetingLink: 'https://teams.microsoft.com/l/meetup-join/abc',
    ...session,
  }
  const prisma: any = {
    session: { findUnique: async () => classRow },
    enrollment: {
      findMany: async () => [
        { student: { id: 'ana', fullName: 'Reyes, Ana', studentId: '2024-00001-SM-0', email: 'ana@student.x.edu' } },
      ],
    },
    user: { findMany: async () => [{ id: 'prof-1', fullName: 'Prof One' }] },
    meetingAttendanceReport: {
      create: async ({ data }: Row) => {
        const row = { id: `r${reports.length + 1}`, createdAt: new Date(), ...data }
        reports.push(row)
        return row
      },
      findMany: async () => reports,
    },
    meetingConnection: {
      findMany: async () => connections,
      findUnique: async () => connections[0] ?? null,
      upsert: async ({ create }: Row) => {
        connections.push({ id: 'c1', createdAt: new Date(), ...create })
        return connections[0]
      },
    },
    auditLog: { create: async ({ data }: Row) => audits.push(data) },
  }
  const config: any = {
    get: (key: string) =>
      ({ BETTER_AUTH_SECRET: SECRET, FRONTEND_URL: 'https://app.test', BETTER_AUTH_URL: 'https://api.test', ...env })[
        key
      ],
    getOrThrow: () => SECRET,
  }
  const redis: any = {
    setJson: async (key: string, value: unknown) => store.set(key, value),
    getJson: async (key: string) => store.get(key) ?? null,
    delete: async (key: string) => store.delete(key),
  }
  return { service: new MeetingAttendanceService(prisma, config, redis), reports, connections, audits, store }
}

const TEAMS_FILE = [
  'Name\tFirst Join\tLast Leave\tIn-Meeting Duration\tEmail\tParticipant ID (UPN)\tRole',
  'Ana Reyes\t12/4/26, 9:02:00 AM\t12/4/26, 10:30:00 AM\t1h 28m\tana@student.x.edu\tana@student.x.edu\tAttendee',
].join('\n')

describe('MeetingAttendanceService', () => {
  it('saves an uploaded file as a report, matched to the class list, and audits it', async () => {
    const h = harness()
    const report = await h.service.upload(professor, 'sess-1', { fileName: 'teams.csv', content: TEAMS_FILE })
    expect(report.provider).toBe('microsoft_teams')
    expect(report.participants[0]).toMatchObject({ studentId: 'ana', minutes: 88 })
    expect(report.notInMeeting).toEqual([])
    expect(h.audits[0]).toMatchObject({ action: 'meeting.attendance.imported', entityId: 'sess-1' })
  })

  it('takes reports only for the professor’s own online classes', async () => {
    await expect(
      harness({}, { mode: 'in_person' }).service.upload(professor, 'sess-1', {
        fileName: 'a.csv',
        content: TEAMS_FILE,
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'meeting_class_not_online' }),
    })
    await expect(
      harness({}, { teacherId: 'someone-else' }).service.upload(professor, 'sess-1', {
        fileName: 'a.csv',
        content: TEAMS_FILE,
      }),
    ).rejects.toThrow(/not your class/)
    await expect(
      harness().service.upload({ id: 'stu', role: 'student' }, 'sess-1', { fileName: 'a.csv', content: TEAMS_FILE }),
    ).rejects.toThrow(/professor/)
  })

  it('says a platform is not set up until its keys are in, and connects through a one-time state', async () => {
    const off = harness()
    expect((await off.service.connections(professor)).every((item) => !item.available)).toBe(true)
    await expect(off.service.connect(professor, 'google_meet')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'meeting_provider_not_set_up' }),
    })

    const on = harness({ GOOGLE_MEET_CLIENT_ID: 'id', GOOGLE_MEET_CLIENT_SECRET: 'secret' })
    const { authorizeUrl } = await on.service.connect(professor, 'google_meet')
    const url = new URL(authorizeUrl)
    expect(url.origin).toBe('https://accounts.google.com')
    expect(url.searchParams.get('redirect_uri')).toBe('https://api.test/api/meeting-attendance/oauth/google/callback')
    expect(url.searchParams.get('scope')).toContain('meetings.space.readonly')
    const state = url.searchParams.get('state')!

    const idToken = `x.${Buffer.from(JSON.stringify({ email: 'prof@gmail.com' })).toString('base64url')}.y`
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r-1', id_token: idToken }), { status: 200 }),
      )
    const next = await on.service.callback('google_meet', { code: 'code', state })
    fetchMock.mockRestore()
    expect(next).toBe('https://app.test/profile?tab=meetings&meeting=connected&provider=google_meet')
    expect(on.connections[0]).toMatchObject({
      userId: 'prof-1',
      provider: 'google_meet',
      accountEmail: 'prof@gmail.com',
    })
    expect(on.connections[0].refreshToken).not.toBe('r-1')
    expect(openSecret(on.connections[0].refreshToken, SECRET)).toBe('r-1')

    // The state works once.
    expect(await on.service.callback('google_meet', { code: 'code', state })).toContain('meeting=expired')
  })

  it('asks for the class link and a connected account before reading a meeting', async () => {
    await expect(harness({}, { meetingLink: null }).service.fetchConnected(professor, 'sess-1')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'meeting_link_unknown' }),
    })
    const h = harness({ MICROSOFT_TEAMS_CLIENT_ID: 'id', MICROSOFT_TEAMS_CLIENT_SECRET: 'secret' })
    await expect(h.service.fetchConnected(professor, 'sess-1')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'meeting_account_not_connected' }),
    })
  })
})
