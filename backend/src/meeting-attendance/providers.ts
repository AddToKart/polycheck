import type { MeetingProvider } from '@polycheck/shared'
import type { RawPerson } from './logic/parse-file'

/**
 * The two meeting platforms PolyCheck can read attendance from with the professor's own account. Plain `fetch`,
 * no SDK. Only read scopes are asked for.
 *
 * Google Meet: Meet REST API (`meetings.space.readonly`): the meeting code in the class link finds the meeting
 * space, then its conference records, participants and each participant's sessions.
 *
 * Microsoft Teams: Microsoft Graph (`OnlineMeetings.Read`, `OnlineMeetingArtifact.Read.All`): the join link finds
 * the meeting, then its attendance reports with every join and leave. Graph has no online meetings for personal
 * Microsoft accounts, so this needs a work or school account (a Microsoft 365 trial works for testing).
 */

export interface ProviderKeys {
  clientId: string
  clientSecret: string
  /** Microsoft only: `organizations` (any work or school account), `common`, or one tenant id. */
  tenant?: string
}

export interface TokenSet {
  accessToken: string
  refreshToken: string | null
  email: string | null
  scope: string | null
}

export interface FetchedMeeting {
  meetingTitle: string | null
  meetingStart: Date | null
  meetingEnd: Date | null
  people: RawPerson[]
}

export class MeetingProviderError extends Error {
  constructor(
    message: string,
    /** `reconnect`: the stored grant no longer works. */
    readonly code: 'reconnect' | 'not_found' | 'failed' = 'failed',
  ) {
    super(message)
  }
}

const GOOGLE_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/meetings.space.readonly']
const MICROSOFT_SCOPES = [
  'openid',
  'email',
  'offline_access',
  'User.Read',
  'OnlineMeetings.Read',
  'OnlineMeetingArtifact.Read.All',
]

const msBase = (keys: ProviderKeys) =>
  `https://login.microsoftonline.com/${encodeURIComponent(keys.tenant || 'organizations')}/oauth2/v2.0`

export function authorizeUrl(
  provider: MeetingProvider,
  keys: ProviderKeys,
  redirectUri: string,
  state: string,
): string {
  if (provider === 'google_meet') {
    const params = new URLSearchParams({
      client_id: keys.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: GOOGLE_SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    })
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`
  }
  const params = new URLSearchParams({
    client_id: keys.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    response_mode: 'query',
    scope: MICROSOFT_SCOPES.join(' '),
    prompt: 'select_account',
    state,
  })
  return `${msBase(keys)}/authorize?${params}`
}

/** The email inside an ID token. The token came straight from the provider over TLS, so it is not re-verified. */
function emailOf(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null
  try {
    const payload = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >
    const email = payload.email ?? payload.preferred_username ?? payload.upn
    return typeof email === 'string' ? email.toLowerCase() : null
  } catch {
    return null
  }
}

async function tokenRequest(
  provider: MeetingProvider,
  keys: ProviderKeys,
  body: Record<string, string>,
): Promise<TokenSet> {
  const url = provider === 'google_meet' ? 'https://oauth2.googleapis.com/token' : `${msBase(keys)}/token`
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: keys.clientId,
      client_secret: keys.clientSecret,
      ...(provider === 'microsoft_teams' ? { scope: MICROSOFT_SCOPES.join(' ') } : {}),
      ...body,
    }),
    signal: AbortSignal.timeout(15_000),
  })
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok || typeof data.access_token !== 'string') {
    const reason = typeof data.error === 'string' ? data.error : `HTTP ${response.status}`
    throw new MeetingProviderError(
      reason === 'invalid_grant'
        ? 'The connection to your account has expired. Connect it again.'
        : `The sign-in could not be completed (${reason}).`,
      reason === 'invalid_grant' ? 'reconnect' : 'failed',
    )
  }
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : null,
    email: emailOf(data.id_token),
    scope: typeof data.scope === 'string' ? data.scope : null,
  }
}

export const exchangeCode = (provider: MeetingProvider, keys: ProviderKeys, code: string, redirectUri: string) =>
  tokenRequest(provider, keys, { grant_type: 'authorization_code', code, redirect_uri: redirectUri })

export const refreshAccess = (provider: MeetingProvider, keys: ProviderKeys, refreshToken: string) =>
  tokenRequest(provider, keys, { grant_type: 'refresh_token', refresh_token: refreshToken })

async function getJson<T>(url: string, accessToken: string): Promise<T> {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  })
  const data = (await response.json().catch(() => ({}))) as T & { error?: { message?: string; code?: string } }
  if (response.status === 401)
    throw new MeetingProviderError('The connection to your account has expired. Connect it again.', 'reconnect')
  if (response.status === 404)
    throw new MeetingProviderError('The meeting was not found with this account.', 'not_found')
  if (!response.ok) {
    const detail = data.error?.message ? `: ${data.error.message}` : ''
    throw new MeetingProviderError(
      `The meeting platform refused the request (HTTP ${response.status})${detail}`.slice(0, 400),
    )
  }
  return data
}

/** The record closest to the class's start, so a meeting link reused every week finds this class's meeting. */
function closest<T>(items: T[], startOf: (item: T) => Date | null, classStart: Date): T | null {
  let best: T | null = null
  let distance = Infinity
  for (const item of items) {
    const start = startOf(item)
    if (!start) continue
    const gap = Math.abs(start.getTime() - classStart.getTime())
    if (gap < distance) {
      best = item
      distance = gap
    }
  }
  // A meeting more than half a day away is another class's.
  return distance <= 12 * 3_600_000 ? best : null
}

const when = (value: unknown) => (typeof value === 'string' && value ? new Date(value) : null)

// ── Google Meet ──

interface GoogleParticipant {
  name: string
  earliestStartTime?: string
  latestEndTime?: string
  signedinUser?: { displayName?: string }
  anonymousUser?: { displayName?: string }
  phoneUser?: { displayName?: string }
}

async function listAll<T>(url: string, field: string, accessToken: string, limit = 20): Promise<T[]> {
  const items: T[] = []
  let token: string | undefined
  for (let page = 0; page < limit; page += 1) {
    const pageUrl = `${url}${url.includes('?') ? '&' : '?'}pageSize=250${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`
    const data = await getJson<Record<string, unknown>>(pageUrl, accessToken)
    items.push(...((data[field] as T[] | undefined) ?? []))
    token = typeof data.nextPageToken === 'string' ? data.nextPageToken : undefined
    if (!token) break
  }
  return items
}

export async function fetchGoogleMeet(
  accessToken: string,
  meetingCode: string,
  classStart: Date,
): Promise<FetchedMeeting> {
  const base = 'https://meet.googleapis.com/v2'
  const space = await getJson<{ name: string }>(`${base}/spaces/${encodeURIComponent(meetingCode)}`, accessToken)
  const records = await listAll<{ name: string; startTime?: string; endTime?: string }>(
    `${base}/conferenceRecords?filter=${encodeURIComponent(`space.name="${space.name}"`)}`,
    'conferenceRecords',
    accessToken,
    5,
  )
  const record = closest(records, (item) => when(item.startTime), classStart)
  if (!record) {
    throw new MeetingProviderError(
      'No meeting was held on this link around the class time, or it has not finished processing yet. Try again a few minutes after the meeting ends.',
      'not_found',
    )
  }
  const participants = await listAll<GoogleParticipant>(
    `${base}/${record.name}/participants`,
    'participants',
    accessToken,
  )
  const people: RawPerson[] = []
  for (const participant of participants) {
    const sessions = await listAll<{ startTime?: string; endTime?: string }>(
      `${base}/${participant.name}/participantSessions`,
      'participantSessions',
      accessToken,
      5,
    )
    const intervals = sessions
      .map((session) => ({ joinedAt: when(session.startTime), leftAt: when(session.endTime) }))
      .filter((interval): interval is { joinedAt: Date; leftAt: Date | null } => interval.joinedAt !== null)
    people.push({
      displayName:
        participant.signedinUser?.displayName ??
        participant.anonymousUser?.displayName ??
        participant.phoneUser?.displayName ??
        'Unknown participant',
      // The Meet API gives a user id, not an email; matching goes by name.
      email: null,
      role: participant.anonymousUser ? 'Guest' : participant.phoneUser ? 'Phone' : null,
      intervals:
        intervals.length > 0
          ? intervals
          : when(participant.earliestStartTime)
            ? [{ joinedAt: when(participant.earliestStartTime)!, leftAt: when(participant.latestEndTime) }]
            : [],
      durationSeconds: null,
    })
  }
  return { meetingTitle: null, meetingStart: when(record.startTime), meetingEnd: when(record.endTime), people }
}

// ── Microsoft Teams ──

interface TeamsRecord {
  emailAddress?: string | null
  role?: string | null
  totalAttendanceInSeconds?: number
  identity?: { displayName?: string }
  attendanceIntervals?: Array<{ joinDateTime?: string; leaveDateTime?: string }>
}

export async function fetchTeamsMeeting(
  accessToken: string,
  joinUrl: string,
  classStart: Date,
): Promise<FetchedMeeting> {
  const base = 'https://graph.microsoft.com/v1.0/me/onlineMeetings'
  const filter = encodeURIComponent(`JoinWebUrl eq '${joinUrl.replace(/'/g, "''")}'`)
  const meetings = await getJson<{ value?: Array<{ id: string; subject?: string }> }>(
    `${base}?$filter=${filter}`,
    accessToken,
  )
  const meeting = meetings.value?.[0]
  if (!meeting) {
    throw new MeetingProviderError(
      'This Teams link was not found with your account. Only the meeting organiser can read its attendance; make sure the class link is a meeting you created.',
      'not_found',
    )
  }
  const reports = await getJson<{
    value?: Array<{ id: string; meetingStartDateTime?: string; meetingEndDateTime?: string }>
  }>(`${base}/${encodeURIComponent(meeting.id)}/attendanceReports`, accessToken)
  const report = closest(reports.value ?? [], (item) => when(item.meetingStartDateTime), classStart)
  if (!report) {
    throw new MeetingProviderError(
      'No attendance report for a meeting around the class time yet. Teams makes it a few minutes after the meeting ends.',
      'not_found',
    )
  }
  const detail = await getJson<{ attendanceRecords?: TeamsRecord[] }>(
    `${base}/${encodeURIComponent(meeting.id)}/attendanceReports/${encodeURIComponent(report.id)}?$expand=attendanceRecords`,
    accessToken,
  )
  const people: RawPerson[] = (detail.attendanceRecords ?? []).map((record) => ({
    displayName: record.identity?.displayName || record.emailAddress || 'Unknown participant',
    email: record.emailAddress?.includes('@') ? record.emailAddress.toLowerCase() : null,
    role: record.role ?? null,
    intervals: (record.attendanceIntervals ?? [])
      .map((interval) => ({ joinedAt: when(interval.joinDateTime), leftAt: when(interval.leaveDateTime) }))
      .filter((interval): interval is { joinedAt: Date; leftAt: Date | null } => interval.joinedAt !== null),
    durationSeconds: typeof record.totalAttendanceInSeconds === 'number' ? record.totalAttendanceInSeconds : null,
  }))
  return {
    meetingTitle: meeting.subject ?? null,
    meetingStart: when(report.meetingStartDateTime),
    meetingEnd: when(report.meetingEndDateTime),
    people,
  }
}
