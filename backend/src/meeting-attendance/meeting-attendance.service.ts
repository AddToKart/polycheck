import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { randomBytes } from 'node:crypto'
import {
  googleMeetCodeOf,
  meetingProviderOfLink,
  type MeetingAttendanceReport,
  type MeetingConnectionStatus,
  type MeetingParticipant,
  type MeetingProvider,
  type MeetingReportProvider,
  type MeetingReportSource,
  type MeetingUploadInput,
} from '@polycheck/shared'
import type { RequestUser } from '../auth/authenticated-principal'
import { openSecret, sealSecret } from '../common/utils/secret-box'
import { RedisService } from '../infrastructure/redis.service'
import type { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { RosterEntry } from '../attendance-import/logic/matching'
import { buildReport } from './logic/build-report'
import { MeetingFileError, parseMeetingFile, type RawPerson } from './logic/parse-file'
import {
  MeetingProviderError,
  authorizeUrl,
  exchangeCode,
  fetchGoogleMeet,
  fetchTeamsMeeting,
  refreshAccess,
  type ProviderKeys,
} from './providers'

const PROVIDERS: MeetingProvider[] = ['google_meet', 'microsoft_teams']
const STATE_TTL_SECONDS = 600
/** Plain-text attendance files are small; this leaves room for a big class with many rejoins. */
export const MAX_MEETING_FILE_CHARS = 1_500_000
const REPORTS_PER_CLASS = 20

type ReportRow = Prisma.MeetingAttendanceReportGetPayload<{ select: typeof REPORT_SELECT }>
const REPORT_SELECT = {
  id: true,
  sessionId: true,
  provider: true,
  source: true,
  fileName: true,
  meetingTitle: true,
  meetingStart: true,
  meetingEnd: true,
  participants: true,
  createdById: true,
  createdAt: true,
} as const satisfies Prisma.MeetingAttendanceReportSelect

/**
 * Meeting attendance from Google Meet and Microsoft Teams, as a report beside an online class. Reading a file or
 * a connected account never touches `AttendanceRecord`: the class's QR checkpoints stay the only attendance.
 */
@Injectable()
export class MeetingAttendanceService {
  private readonly logger = new Logger(MeetingAttendanceService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  // ── Reports ──

  async list(user: RequestUser, sessionId: string): Promise<MeetingAttendanceReport[]> {
    const session = await this.readableSession(user, sessionId)
    const [rows, roster] = await Promise.all([
      this.prisma.meetingAttendanceReport.findMany({
        where: { sessionId },
        orderBy: { createdAt: 'desc' },
        take: REPORTS_PER_CLASS,
        select: REPORT_SELECT,
      }),
      this.roster(session.sectionId),
    ])
    const names = await this.namesOf(rows.map((row) => row.createdById))
    return rows.map((row) => this.present(row, roster, names.get(row.createdById) ?? null))
  }

  async upload(user: RequestUser, sessionId: string, input: MeetingUploadInput): Promise<MeetingAttendanceReport> {
    const session = await this.ownOnlineSession(user, sessionId)
    if (input.content.length > MAX_MEETING_FILE_CHARS)
      throw new BadRequestException('The file is too large for an attendance report.')
    let parsed
    try {
      parsed = parseMeetingFile(input.content, { classDate: session.date, fileName: input.fileName })
    } catch (error) {
      if (error instanceof MeetingFileError)
        throw new BadRequestException({ code: 'meeting_file_unreadable', message: error.message })
      throw error
    }
    return this.save(user, session, {
      provider: parsed.provider,
      source: 'upload',
      fileName: input.fileName.slice(0, 200),
      meetingTitle: parsed.meetingTitle,
      meetingStart: parsed.meetingStart,
      meetingEnd: parsed.meetingEnd,
      people: parsed.people,
    })
  }

  /** Reads the meeting on the class's link through the professor's connected account. */
  async fetchConnected(user: RequestUser, sessionId: string): Promise<MeetingAttendanceReport> {
    const session = await this.ownOnlineSession(user, sessionId)
    const provider = meetingProviderOfLink(session.meetingLink)
    if (!provider || !session.meetingLink) {
      throw new BadRequestException({
        code: 'meeting_link_unknown',
        message: 'Add the class’s Google Meet or Microsoft Teams link in Class details first.',
      })
    }
    const keys = this.keysFor(provider)
    if (!keys) throw this.notSetUp(provider)
    const connection = await this.prisma.meetingConnection.findUnique({
      where: { userId_provider: { userId: user.id, provider } },
    })
    const refreshToken = connection ? openSecret(connection.refreshToken, this.secret()) : null
    if (!connection || !refreshToken) {
      throw new ConflictException({
        code: 'meeting_account_not_connected',
        message: `Connect your ${provider === 'google_meet' ? 'Google' : 'Microsoft'} account first (Profile → Meeting accounts).`,
      })
    }
    const classStart = new Date(`${session.date}T${session.startTime}:00+08:00`)
    try {
      const tokens = await refreshAccess(provider, keys, refreshToken)
      if (tokens.refreshToken && tokens.refreshToken !== refreshToken) {
        await this.prisma.meetingConnection.update({
          where: { id: connection.id },
          data: { refreshToken: sealSecret(tokens.refreshToken, this.secret()) },
        })
      }
      const meeting =
        provider === 'google_meet'
          ? await fetchGoogleMeet(tokens.accessToken, this.meetCode(session.meetingLink), classStart)
          : await fetchTeamsMeeting(tokens.accessToken, session.meetingLink, classStart)
      if (meeting.people.length === 0) throw new MeetingProviderError('The meeting had no participants.', 'not_found')
      return await this.save(user, session, { provider, source: 'connected', fileName: null, ...meeting })
    } catch (error) {
      if (!(error instanceof MeetingProviderError)) throw error
      if (error.code === 'reconnect') {
        await this.prisma.meetingConnection.delete({ where: { id: connection.id } }).catch(() => undefined)
      }
      throw new BadRequestException({ code: `meeting_${error.code}`, message: error.message })
    }
  }

  async remove(user: RequestUser, reportId: string) {
    const report = await this.prisma.meetingAttendanceReport.findUnique({
      where: { id: reportId },
      select: { id: true, session: { select: { teacherId: true } } },
    })
    if (!report) throw new NotFoundException('That report was already removed')
    if (user.role !== 'teacher' || report.session.teacherId !== user.id) {
      throw new ForbiddenException('Only the class’s professor can remove its meeting reports')
    }
    await this.prisma.meetingAttendanceReport.delete({ where: { id: report.id } })
    return { deleted: true }
  }

  // ── Connections ──

  async connections(user: RequestUser): Promise<MeetingConnectionStatus[]> {
    const rows = await this.prisma.meetingConnection.findMany({ where: { userId: user.id } })
    return PROVIDERS.map((provider) => {
      const row = rows.find((item) => item.provider === provider)
      return {
        provider,
        available: this.keysFor(provider) !== null,
        connected: Boolean(row),
        accountEmail: row?.accountEmail ?? null,
        connectedAt: row?.createdAt.toISOString() ?? null,
      }
    })
  }

  async connect(user: RequestUser, provider: MeetingProvider, returnTo?: string): Promise<{ authorizeUrl: string }> {
    if (user.role !== 'teacher') throw new ForbiddenException('Only professors connect meeting accounts')
    const keys = this.keysFor(provider)
    if (!keys) throw this.notSetUp(provider)
    if (!this.redis)
      throw new ServiceUnavailableException('Connecting needs the cache, which is not available right now.')
    const state = randomBytes(24).toString('base64url')
    const safeReturn =
      returnTo && /^\/faculty\/[A-Za-z0-9/_?=&.-]*$/.test(returnTo) ? returnTo : '/profile?tab=meetings'
    await this.redis.setJson(
      `meeting-oauth:${state}`,
      { userId: user.id, provider, returnTo: safeReturn },
      STATE_TTL_SECONDS,
    )
    return { authorizeUrl: authorizeUrl(provider, keys, this.redirectUri(provider), state) }
  }

  /** The provider sends the browser here after sign-in. Returns where to send it next. */
  async callback(provider: MeetingProvider, query: { code?: string; state?: string; error?: string }): Promise<string> {
    const front = (this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3000').replace(/\/+$/, '')
    const back = (path: string, outcome: string) =>
      `${front}${path}${path.includes('?') ? '&' : '?'}meeting=${encodeURIComponent(outcome)}&provider=${provider}`
    const stored =
      query.state && this.redis
        ? await this.redis.getJson<{ userId: string; provider: string; returnTo: string }>(
            `meeting-oauth:${query.state}`,
          )
        : null
    if (query.state) await this.redis?.delete(`meeting-oauth:${query.state}`)
    if (!stored || stored.provider !== provider) return back('/profile?tab=meetings', 'expired')
    if (query.error || !query.code) return back(stored.returnTo, 'cancelled')
    const keys = this.keysFor(provider)
    if (!keys) return back(stored.returnTo, 'not_set_up')
    try {
      const tokens = await exchangeCode(provider, keys, query.code, this.redirectUri(provider))
      if (!tokens.refreshToken) return back(stored.returnTo, 'no_offline_access')
      const sealed = sealSecret(tokens.refreshToken, this.secret())
      await this.prisma.meetingConnection.upsert({
        where: { userId_provider: { userId: stored.userId, provider } },
        create: {
          userId: stored.userId,
          provider,
          accountEmail: tokens.email,
          refreshToken: sealed,
          scope: tokens.scope,
        },
        update: { accountEmail: tokens.email, refreshToken: sealed, scope: tokens.scope },
      })
      await this.audit(stored.userId, 'meeting.account.connected', null, { provider, accountEmail: tokens.email })
      return back(stored.returnTo, 'connected')
    } catch (error) {
      this.logger.warn(
        `Meeting account connection failed (${provider}): ${error instanceof Error ? error.message : String(error)}`,
      )
      return back(stored.returnTo, 'failed')
    }
  }

  async disconnect(user: RequestUser, provider: MeetingProvider) {
    const removed = await this.prisma.meetingConnection.deleteMany({ where: { userId: user.id, provider } })
    if (removed.count > 0) await this.audit(user.id, 'meeting.account.disconnected', null, { provider })
    return { disconnected: removed.count > 0 }
  }

  // ── Helpers ──

  private async save(
    user: RequestUser,
    session: { id: string; sectionId: string },
    report: {
      provider: MeetingReportProvider
      source: MeetingReportSource
      fileName: string | null
      meetingTitle: string | null
      meetingStart: Date | null
      meetingEnd: Date | null
      people: RawPerson[]
    },
  ): Promise<MeetingAttendanceReport> {
    const roster = await this.roster(session.sectionId)
    const built = buildReport(report.people, roster)
    const row = await this.prisma.meetingAttendanceReport.create({
      data: {
        sessionId: session.id,
        provider: report.provider,
        source: report.source,
        fileName: report.fileName,
        meetingTitle: report.meetingTitle,
        meetingStart: report.meetingStart,
        meetingEnd: report.meetingEnd,
        participants: built.participants as unknown as Prisma.InputJsonValue,
        createdById: user.id,
      },
      select: REPORT_SELECT,
    })
    await this.audit(
      user.id,
      report.source === 'upload' ? 'meeting.attendance.imported' : 'meeting.attendance.fetched',
      session.id,
      {
        provider: report.provider,
        participants: built.participants.length,
        matched: built.participants.filter((person) => person.studentId).length,
      },
    )
    const names = await this.namesOf([user.id])
    return this.present(row, roster, names.get(user.id) ?? null)
  }

  private present(row: ReportRow, roster: RosterEntry[], createdByName: string | null): MeetingAttendanceReport {
    const participants = (Array.isArray(row.participants) ? row.participants : []) as unknown as MeetingParticipant[]
    const seen = new Set(participants.map((person) => person.studentId).filter(Boolean))
    return {
      id: row.id,
      sessionId: row.sessionId,
      provider: row.provider as MeetingReportProvider,
      source: row.source as MeetingReportSource,
      fileName: row.fileName,
      meetingTitle: row.meetingTitle,
      meetingStart: row.meetingStart?.toISOString() ?? null,
      meetingEnd: row.meetingEnd?.toISOString() ?? null,
      participants,
      notInMeeting: roster
        .filter((student) => !seen.has(student.studentId))
        .map((student) => ({
          studentId: student.studentId,
          fullName: student.fullName,
          studentNumber: student.studentNumber,
        }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
      createdAt: row.createdAt.toISOString(),
      createdByName,
    }
  }

  private async readableSession(user: RequestUser, sessionId: string) {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      select: { id: true, sectionId: true, teacherId: true },
    })
    if (!session) throw new NotFoundException('Class not found')
    if (user.role === 'teacher' && session.teacherId !== user.id) throw new ForbiddenException('This is not your class')
    if (user.role === 'student') throw new ForbiddenException('Only the professor sees meeting reports')
    return session
  }

  private async ownOnlineSession(user: RequestUser, sessionId: string) {
    if (user.role !== 'teacher') throw new ForbiddenException('Only the class’s professor can add meeting reports')
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        sectionId: true,
        teacherId: true,
        date: true,
        startTime: true,
        mode: true,
        heldOnline: true,
        meetingLink: true,
      },
    })
    if (!session) throw new NotFoundException('Class not found')
    if (session.teacherId !== user.id) throw new ForbiddenException('This is not your class')
    if (session.mode !== 'online' && !session.heldOnline) {
      throw new BadRequestException({
        code: 'meeting_class_not_online',
        message: 'Meeting reports are for online classes.',
      })
    }
    return session
  }

  private async roster(sectionId: string): Promise<RosterEntry[]> {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { sectionId },
      select: { student: { select: { id: true, fullName: true, studentId: true, email: true } } },
    })
    return enrollments.map(({ student }) => ({
      studentId: student.id,
      fullName: student.fullName,
      studentNumber: student.studentId,
      email: student.email,
    }))
  }

  private async namesOf(ids: string[]) {
    const unique = [...new Set(ids)]
    const users = unique.length
      ? await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } })
      : []
    return new Map(users.map((user) => [user.id, user.fullName]))
  }

  private meetCode(link: string): string {
    const code = googleMeetCodeOf(link)
    if (!code) {
      throw new MeetingProviderError(
        'The Google Meet link has no meeting code (it looks like meet.google.com/abc-defg-hij).',
        'not_found',
      )
    }
    return code
  }

  private keysFor(provider: MeetingProvider): ProviderKeys | null {
    const prefix = provider === 'google_meet' ? 'GOOGLE_MEET' : 'MICROSOFT_TEAMS'
    const clientId = this.config.get<string>(`${prefix}_CLIENT_ID`)?.trim()
    const clientSecret = this.config.get<string>(`${prefix}_CLIENT_SECRET`)?.trim()
    if (!clientId || !clientSecret) return null
    return {
      clientId,
      clientSecret,
      tenant: this.config.get<string>('MICROSOFT_TEAMS_TENANT')?.trim() || 'organizations',
    }
  }

  private notSetUp(provider: MeetingProvider) {
    return new ServiceUnavailableException({
      code: 'meeting_provider_not_set_up',
      message: `${provider === 'google_meet' ? 'Google Meet' : 'Microsoft Teams'} is not set up on this server yet. Upload the attendance file instead.`,
    })
  }

  /** Where the provider sends the browser back: this API's public address. */
  private redirectUri(provider: MeetingProvider): string {
    const base = (
      this.config.get<string>('MEETING_OAUTH_REDIRECT_BASE') ??
      this.config.get<string>('BETTER_AUTH_URL') ??
      'http://localhost:4000'
    ).replace(/\/+$/, '')
    return `${base}/api/meeting-attendance/oauth/${provider === 'google_meet' ? 'google' : 'microsoft'}/callback`
  }

  private secret(): string {
    return (
      this.config.get<string>('MEETING_TOKEN_SECRET') ??
      this.config.get<string>('AI_KEY_ENCRYPTION_SECRET') ??
      this.config.getOrThrow<string>('BETTER_AUTH_SECRET')
    )
  }

  /** Fail-open, like every other audit write. */
  private async audit(actorId: string, action: string, sessionId: string | null, metadata: Record<string, unknown>) {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId,
          actorRole: 'teacher',
          action,
          entityType: sessionId ? 'session' : 'user',
          entityId: sessionId ?? actorId,
          metadata: metadata as Prisma.InputJsonValue,
        },
      })
    } catch (error) {
      this.logger.warn(`Could not write ${action} audit row: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}
