import type { MeetingProviderError} from './providers';
import { fetchGoogleMeet, fetchTeamsMeeting } from './providers'

const realFetch = globalThis.fetch

function answer(routes: Array<[RegExp, unknown, number?]>) {
  const mock = jest.fn(async (input: unknown, _init?: unknown) => {
    const url = decodeURIComponent(String(input))
    const route = routes.find(([pattern]) => pattern.test(url))
    if (!route) throw new Error(`Unexpected request ${url}`)
    return new Response(JSON.stringify(route[1]), { status: route[2] ?? 200 })
  })
  globalThis.fetch = mock as unknown as typeof fetch
  return mock
}

const classStart = new Date('2026-12-04T01:00:00Z')

describe('meeting providers', () => {
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  it('reads a Google Meet meeting: space from the code, the record nearest the class, each person’s sessions', async () => {
    const fetchMock = answer([
      [/\/v2\/spaces\/abc-defg-hij$/, { name: 'spaces/S1' }],
      [
        /conferenceRecords\?filter=space\.name="spaces\/S1"/,
        {
          conferenceRecords: [
            { name: 'conferenceRecords/old', startTime: '2026-11-27T01:00:00Z' },
            { name: 'conferenceRecords/today', startTime: '2026-12-04T00:58:00Z', endTime: '2026-12-04T02:30:00Z' },
          ],
        },
      ],
      [
        /conferenceRecords\/today\/participants\?/,
        {
          participants: [
            { name: 'conferenceRecords/today/participants/p1', signedinUser: { displayName: 'Ana Reyes' } },
          ],
        },
      ],
      [
        /participants\/p1\/participantSessions/,
        {
          participantSessions: [
            { startTime: '2026-12-04T01:02:00Z', endTime: '2026-12-04T01:40:00Z' },
            { startTime: '2026-12-04T01:45:00Z', endTime: '2026-12-04T02:30:00Z' },
          ],
        },
      ],
    ])
    const meeting = await fetchGoogleMeet('token', 'abc-defg-hij', classStart)
    expect(meeting.meetingStart?.toISOString()).toBe('2026-12-04T00:58:00.000Z')
    expect(meeting.people).toEqual([
      expect.objectContaining({
        displayName: 'Ana Reyes',
        intervals: expect.arrayContaining([expect.anything(), expect.anything()]),
      }),
    ])
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      headers: expect.objectContaining({ authorization: 'Bearer token' }),
    })
  })

  it('reads a Teams meeting by its join link and the attendance report nearest the class', async () => {
    answer([
      [/onlineMeetings\?\$filter=JoinWebUrl eq 'https:\/\/teams/, { value: [{ id: 'M1', subject: 'FILI 012' }] }],
      [
        /onlineMeetings\/M1\/attendanceReports$/,
        {
          value: [
            { id: 'R1', meetingStartDateTime: '2026-12-04T01:00:00Z', meetingEndDateTime: '2026-12-04T02:30:00Z' },
          ],
        },
      ],
      [
        /attendanceReports\/R1\?\$expand=attendanceRecords/,
        {
          attendanceRecords: [
            {
              emailAddress: 'Ana@Student.x.edu',
              identity: { displayName: 'Ana Reyes' },
              role: 'Attendee',
              totalAttendanceInSeconds: 5000,
              attendanceIntervals: [{ joinDateTime: '2026-12-04T01:02:00Z', leaveDateTime: '2026-12-04T02:30:00Z' }],
            },
          ],
        },
      ],
    ])
    const meeting = await fetchTeamsMeeting('token', 'https://teams.microsoft.com/l/meetup-join/x', classStart)
    expect(meeting.meetingTitle).toBe('FILI 012')
    expect(meeting.people[0]).toMatchObject({ email: 'ana@student.x.edu', durationSeconds: 5000 })
  })

  it('says plainly when the meeting is not this account’s or the grant expired', async () => {
    answer([[/onlineMeetings\?/, { value: [] }]])
    await expect(fetchTeamsMeeting('token', 'https://teams.microsoft.com/l/x', classStart)).rejects.toThrow(/organiser/)
    answer([[/spaces\//, {}, 401]])
    await expect(fetchGoogleMeet('token', 'abc-defg-hij', classStart)).rejects.toMatchObject({
      code: 'reconnect',
    } satisfies Partial<MeetingProviderError>)
  })
})
