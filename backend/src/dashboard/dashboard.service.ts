import { semestersForTerm } from '../common/section-filters'
import { BadRequestException, ForbiddenException, Injectable, Optional } from '@nestjs/common'
import type {
  AdminMonitoring,
  AdminOverview,
  AdminOverviewHealth,
  AdminTodayClass,
  AuditLogEntry,
  DashboardOverview,
} from '@polycheck/shared'
import { hasCheckedIn } from '@polycheck/shared/utils'
import { IN_ACTIVE_SUBJECT } from '../common/active-subject'
import { PrismaService } from '../prisma/prisma.service'
import type { RequestUser } from '../auth/authenticated-principal'
import { parseIsoDate } from '../common/utils/iso-date'
import {
  adminDepartment,
  adminRecordWhere,
  adminScope,
  adminSectionWhere,
  adminSessionWhere,
  adminSubjectWhere,
  adminUserWhere,
} from '../common/admin-scope'
import { oversightSectionWhere } from '../common/course-scope'
import type { Prisma } from '../prisma/client'
// Value imports: Nest needs the classes at run time to inject them. As type-only
// imports they were left undefined, so Redis always showed as down and the
// recent activity list was always empty.
import { AuditLogsService } from '../audit-logs/audit-logs.service'
import { RedisService } from '../infrastructure/redis.service'

const CALENDAR_RESULT_LIMIT = 2_000
const EXPORT_RESULT_LIMIT = 25_000
const EXPORT_BATCH_SIZE = 1_000
const REPORT_RANGE_DAYS = 366
const DASHBOARD_RANGE_DAYS = 90
const LIVE_CLASS_LIMIT = 12
const TODAY_CLASS_LIMIT = 100
const CAMPUS_TIME_ZONE = 'Asia/Manila'

const campusDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CAMPUS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const campusDate = (date = new Date()) => {
  const parts = new Map(campusDateFormatter.formatToParts(date).map((part) => [part.type, part.value]))
  return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`
}

type ReportFilters = {
  startDate?: string
  endDate?: string
  teacherId?: string
  subjectId?: string
  sectionId?: string
  sessionId?: string
  department?: string
  course?: string
  term?: string
  mode?: 'in_person' | 'online'
}

const calendarSessionSelect = {
  id: true,
  subjectName: true,
  date: true,
  startTime: true,
  endTime: true,
  room: true,
  sectionId: true,
  isActive: true,
  endedAt: true,
  isRescheduled: true,
  rescheduledFromDate: true,
  section: {
    select: {
      section: true,
      teacher: { select: { fullName: true } },
      subject: { select: { code: true } },
    },
  },
} as const satisfies Prisma.SessionSelect

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly auditLogs?: AuditLogsService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async adminOverview(user: RequestUser): Promise<AdminOverview> {
    if (user.role !== 'super_admin') {
      throw new ForbiddenException('Only super admins can view the administrative overview')
    }
    const scope = adminScope(user)
    const [activeFaculty, disabledFaculty, activeStudents, disabledStudents, activeSessions, pendingDisputes] =
      await Promise.all([
        this.prisma.user.count({ where: this.userCountWhere(user, { role: 'teacher', isActive: true }) }),
        this.prisma.user.count({ where: this.userCountWhere(user, { role: 'teacher', isActive: false }) }),
        this.prisma.user.count({ where: this.userCountWhere(user, { role: 'student', isActive: true }) }),
        this.prisma.user.count({ where: this.userCountWhere(user, { role: 'student', isActive: false }) }),
        this.prisma.session.count({
          where: this.sessionCountWhere(user, { isActive: true, endedAt: null }),
        }),
        this.prisma.attendanceRecord.count({
          where: this.recordCountWhere(user, { status: 'disputed', disputeResolved: false }),
        }),
      ])
    const [health, recentActivity, monitoring] = await Promise.all([
      this.adminHealth(),
      this.adminRecentActivity(user),
      this.adminMonitoring(user),
    ])

    return {
      scope: scope.kind === 'unrestricted' ? 'institution' : 'department',
      ...(scope.kind === 'department' ? { department: scope.department } : {}),
      counts: {
        activeFaculty,
        disabledFaculty,
        activeStudents,
        disabledStudents,
        activeSessions,
        pendingDisputes,
      },
      health,
      recentActivity,
      monitoring,
    }
  }

  private async adminMonitoring(user: RequestUser): Promise<AdminMonitoring> {
    const date = campusDate()
    const today = this.sessionCountWhere(user, { date, section: IN_ACTIVE_SUBJECT })
    const subjectScope = adminSubjectWhere(user)
    const classSelect = {
      id: true,
      sectionId: true,
      subjectName: true,
      room: true,
      date: true,
      startTime: true,
      endTime: true,
      mode: true,
      isActive: true,
      endedAt: true,
      section: { select: { section: true, course: true, teacher: { select: { fullName: true } } } },
    } satisfies Prisma.SessionSelect
    const [live, todays, classesToday, classesHeldToday, todayGroups, pendingExcuses, subjectsAwaitingApproval] =
      await Promise.all([
        // A class left running from an earlier day is still running.
        this.prisma.session.findMany({
          where: this.sessionCountWhere(user, { isActive: true, endedAt: null, section: IN_ACTIVE_SUBJECT }),
          select: classSelect,
          orderBy: [{ date: 'desc' }, { startTime: 'desc' }, { id: 'asc' }],
          take: LIVE_CLASS_LIMIT,
        }),
        this.prisma.session.findMany({
          where: today,
          select: classSelect,
          orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
          take: TODAY_CLASS_LIMIT,
        }),
        this.prisma.session.count({ where: today }),
        this.prisma.session.count({
          where: { AND: [today, { OR: [{ isActive: true }, { endedAt: { not: null } }] }] },
        }),
        this.prisma.attendanceRecord.groupBy({
          by: ['status'],
          where: this.recordCountWhere(user, { session: { date } }),
          _count: { _all: true },
        }),
        this.prisma.attendanceRecord.count({
          where: this.recordCountWhere(user, { excuseStatus: 'requested' }),
        }),
        this.prisma.subject.count({
          where: { AND: [subjectScope ?? {}, { approvedAt: null, archivedAt: null }] },
        }),
      ])
    const shown = [...live, ...todays.filter((session) => !live.some((running) => running.id === session.id))]
    // Starting a class writes a row for every student, so the rows are the class list.
    const rows =
      shown.length === 0
        ? []
        : await this.prisma.attendanceRecord.findMany({
            where: { sessionId: { in: shown.map((session) => session.id) } },
            select: {
              sessionId: true,
              status: true,
              checkInTime: true,
              checkInStatus: true,
              checkOutTime: true,
              checkOutStatus: true,
            },
          })
    const attendanceToday = {
      present: 0,
      late: 0,
      incomplete: 0,
      absent: 0,
      excused: 0,
      pending: 0,
      disputed: 0,
    }
    for (const group of todayGroups) attendanceToday[group.status] += group._count._all

    const rowsBySession = new Map<string, typeof rows>()
    for (const row of rows) {
      const list = rowsBySession.get(row.sessionId)
      if (list) list.push(row)
      else rowsBySession.set(row.sessionId, [row])
    }
    const describe = (session: (typeof shown)[number]): AdminTodayClass => {
      const classRows = rowsBySession.get(session.id) ?? []
      const online = session.mode === 'online'
      return {
        sessionId: session.id,
        sectionId: session.sectionId,
        subjectName: session.subjectName,
        sectionName: session.section.section,
        course: session.section.course ?? undefined,
        teacherName: session.section.teacher.fullName,
        room: online ? undefined : (session.room ?? undefined),
        startTime: session.startTime,
        endTime: session.endTime,
        mode: session.mode,
        state: session.isActive && !session.endedAt ? 'running' : session.endedAt ? 'ended' : 'not_started',
        checkedIn: classRows.filter((row) =>
          hasCheckedIn(
            {
              status: row.status,
              checkInTime: row.checkInTime?.toISOString(),
              checkInStatus: row.checkInStatus ?? undefined,
              checkOutTime: row.checkOutTime?.toISOString(),
              checkOutStatus: row.checkOutStatus ?? undefined,
            },
            online,
            'start',
          ),
        ).length,
        classSize: classRows.length,
        ...(session.date && session.date !== date ? { otherDate: session.date } : {}),
      }
    }
    const order = { running: 0, not_started: 1, ended: 2 }
    const todayClasses = shown.map(describe).sort((left, right) => order[left.state] - order[right.state])

    return {
      date,
      liveClasses: live.map((session) => {
        const { state: _state, ...running } = describe(session)
        return running
      }),
      todayClasses,
      classesToday,
      classesHeldToday,
      attendanceToday,
      pendingExcuses,
      subjectsAwaitingApproval,
    }
  }

  async events(user: RequestUser, startDate: string, endDate: string, teacherId?: string) {
    this.assertDateRange(startDate, endDate)
    // Only an administrator may name a professor; the choice narrows their scope and never widens it.
    const professor = user.role === 'super_admin' && teacherId ? [{ teacherId }] : []
    const query = {
      where: {
        ...this.sessionScope(user),
        date: { gte: startDate, lte: endDate },
        ...(professor.length > 0 ? { AND: professor } : {}),
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { id: 'asc' }],
      take: CALENDAR_RESULT_LIMIT,
    } satisfies Prisma.SessionFindManyArgs
    const sessions =
      user.role === 'student'
        ? (
            await this.prisma.session.findMany({
              ...query,
              select: {
                ...calendarSessionSelect,
                attendanceRecords: {
                  where: { studentId: user.id },
                  select: { status: true },
                  take: 1,
                },
              },
            })
          ).map((session) => ({ session, studentStatus: session.attendanceRecords[0]?.status }))
        : (await this.prisma.session.findMany({ ...query, select: calendarSessionSelect })).map((session) => ({
            session,
            studentStatus: undefined,
          }))
    return sessions.map(({ session, studentStatus }) => ({
      id: session.id,
      title: session.subjectName,
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
      room: session.room ?? undefined,
      sectionId: session.sectionId,
      subjectName: session.subjectName,
      sectionName: session.section.section,
      type: 'session' as const,
      status: session.isActive ? ('active' as const) : session.endedAt ? ('completed' as const) : ('inactive' as const),
      teacherName: session.section.teacher.fullName,
      subjectCode: session.section.subject.code,
      studentStatus,
      isRescheduled: session.isRescheduled,
      rescheduledFromDate: session.rescheduledFromDate ?? undefined,
    }))
  }

  async overview(
    user: RequestUser,
    requested: Pick<ReportFilters, 'startDate' | 'endDate' | 'term'> = {},
  ): Promise<DashboardOverview> {
    // A term covers its own sections' classes, however long ago they started.
    const term = requested.term
      ? await semestersForTerm(this.prisma, requested.term, this.sectionScope(user))
      : { appliedTerm: null, semesters: null }
    let range = term.semesters
      ? { startDate: campusDate(), endDate: campusDate() }
      : this.resolveDateRange(requested.startDate, requested.endDate, DASHBOARD_RANGE_DAYS, 7)
    const sessionScope = this.sessionScope(user)
    const recordScope = await this.recordScope(user)
    const [counts, sessionsToday, pendingDisputes, recentAttendance, recentDisputes, trendSessions] = await Promise.all(
      [
        this.overviewCounts(user),
        this.prisma.session.count({
          where: { AND: [sessionScope, { date: campusDate() }] },
        }),
        this.prisma.attendanceRecord.count({
          where: { AND: [recordScope, { status: 'disputed', disputeResolved: false }] },
        }),
        this.prisma.attendanceRecord.findMany({
          where: { AND: [recordScope, { status: { not: 'pending' } }] },
          select: {
            id: true,
            sessionId: true,
            sectionId: true,
            studentName: true,
            timestamp: true,
            status: true,
            session: { select: { subjectName: true } },
          },
          orderBy: { timestamp: 'desc' },
          take: 10,
        }),
        this.prisma.attendanceRecord.findMany({
          where: { AND: [recordScope, { status: 'disputed', disputeResolved: false }] },
          select: { id: true, sectionId: true, studentName: true, timestamp: true, disputeReason: true },
          orderBy: { timestamp: 'desc' },
          take: 5,
        }),
        this.prisma.session.findMany({
          where: {
            AND: [
              sessionScope,
              term.semesters
                ? { section: { semester: { in: term.semesters } }, date: { lte: range.endDate } }
                : { date: { gte: range.startDate, lte: range.endDate } },
            ],
          },
          select: { id: true, date: true },
        }),
      ],
    )
    const trendGroups = await this.prisma.attendanceRecord.groupBy({
      by: ['sessionId', 'status'],
      where: { AND: [recordScope, { sessionId: { in: trendSessions.map((session) => session.id) } }] },
      _count: { _all: true },
    })
    const trendDates = new Map(trendSessions.map((session) => [session.id, session.date]))
    type TrendBucket = {
      date: string
      present: number
      late: number
      absent: number
      disputed: number
      excused: number
      incomplete: number
    }
    const trends = new Map<string, TrendBucket>()
    if (term.semesters && trendSessions.length > 0) {
      range = { ...range, startDate: trendSessions.map((session) => session.date).sort()[0] }
    }
    // A term can span many months, so it lists only the days that had classes.
    const days = term.semesters
      ? [...new Set(trendSessions.map((session) => session.date))].sort()
      : this.dateSequence(range.startDate, range.endDate)
    for (const date of days) {
      trends.set(date, { date, present: 0, late: 0, absent: 0, disputed: 0, excused: 0, incomplete: 0 })
    }
    for (const group of trendGroups) {
      const date = trendDates.get(group.sessionId)
      // Pending stays out of the trend stacks (totals already expose it);
      // every other status maps to its contract bucket, excused included.
      if (!date || group.status === 'pending') continue
      trends.get(date)![group.status] += group._count._all
    }
    return {
      counts: { ...counts, sessionsToday, pendingDisputes },
      trendRange: range,
      appliedTerm: term.appliedTerm,
      trends: [...trends.values()],
      recentAttendance: recentAttendance.map(({ session, timestamp, ...record }) => ({
        ...record,
        subjectName: session.subjectName,
        timestamp: timestamp.toISOString(),
      })),
      recentDisputes: recentDisputes.map((record) => ({
        ...record,
        disputeReason: record.disputeReason ?? undefined,
        timestamp: record.timestamp.toISOString(),
      })),
    }
  }

  async exportCsv(user: RequestUser, filters: ReportFilters = {}) {
    const term = await semestersForTerm(this.prisma, filters.term, IN_ACTIVE_SUBJECT)
    const defaultDays = filters.term ? REPORT_RANGE_DAYS : 30
    const range = this.resolveDateRange(filters.startDate, filters.endDate, REPORT_RANGE_DAYS, defaultDays)
    const where = await this.filteredRecordScope(user, filters, range, term.semesters)
    const total = await this.prisma.attendanceRecord.count({ where })
    if (total > EXPORT_RESULT_LIMIT) {
      throw new BadRequestException(
        `Export is limited to ${EXPORT_RESULT_LIMIT.toLocaleString()} records; narrow the filters`,
      )
    }
    const escape = (value: unknown) => {
      const text = String(value ?? '')
      const formulaSafe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
      return `"${formulaSafe.replaceAll('"', '""')}"`
    }
    const lines = [
      ['Student', 'Student ID', 'Subject', 'Date', 'Start time', 'Status', 'Checked in at', 'Latitude', 'Longitude']
        .map(escape)
        .join(','),
    ]
    let cursor: string | undefined
    while (lines.length - 1 < total) {
      const remaining = total - (lines.length - 1)
      const records = await this.prisma.attendanceRecord.findMany({
        where,
        select: {
          id: true,
          studentName: true,
          studentId: true,
          status: true,
          timestamp: true,
          latitude: true,
          longitude: true,
          session: { select: { date: true, startTime: true, subjectName: true } },
        },
        orderBy: { id: 'asc' },
        take: Math.min(EXPORT_BATCH_SIZE, remaining),
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      })
      if (records.length === 0) break
      for (const record of records) {
        lines.push(
          [
            record.studentName,
            record.studentId,
            record.session.subjectName,
            record.session.date,
            record.session.startTime,
            record.status,
            record.timestamp.toISOString(),
            record.latitude,
            record.longitude,
          ]
            .map(escape)
            .join(','),
        )
      }
      cursor = records.at(-1)!.id
    }
    return lines.join('\n')
  }

  async search(user: RequestUser, q: string) {
    const query = q?.trim()
    if (!query || query.length < 2) throw new BadRequestException('Search requires at least 2 characters')

    const sectionScope = this.sectionScope(user)
    const sessionScope = this.sessionScope(user)
    const studentsQuery =
      user.role === 'student'
        ? Promise.resolve([])
        : this.prisma.user.findMany({
            where: {
              role: 'student',
              ...(user.role === 'teacher' ? { enrollments: { some: { section: { teacherId: user.id } } } } : {}),
              ...(user.role === 'super_admin' ? { ...(adminUserWhere(user) ?? {}) } : {}),
              OR: [
                { fullName: { contains: query, mode: 'insensitive' } },
                { studentId: { contains: query, mode: 'insensitive' } },
              ],
            },
            select: {
              id: true,
              studentId: true,
              fullName: true,
              program: true,
            },
            orderBy: { fullName: 'asc' },
            take: 10,
          })
    const [sections, sessions, students] = await Promise.all([
      this.prisma.section.findMany({
        where: {
          AND: [
            sectionScope,
            {
              OR: [
                { section: { contains: query, mode: 'insensitive' } },
                { room: { contains: query, mode: 'insensitive' } },
                {
                  subject: {
                    is: {
                      OR: [
                        { name: { contains: query, mode: 'insensitive' } },
                        { code: { contains: query, mode: 'insensitive' } },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
        select: {
          id: true,
          subjectId: true,
          section: true,
          room: true,
        },
        orderBy: { section: 'asc' },
        take: 8,
      }),
      this.prisma.session.findMany({
        where: {
          AND: [
            sessionScope,
            { OR: [{ subjectName: { contains: query, mode: 'insensitive' } }, { date: { contains: query } }] },
          ],
        },
        select: {
          id: true,
          sectionId: true,
          subjectName: true,
          date: true,
          startTime: true,
          endTime: true,
          room: true,
          isActive: true,
          isRescheduled: true,
          rescheduledFromDate: true,
        },
        orderBy: [{ date: 'desc' }, { startTime: 'asc' }, { id: 'asc' }],
        take: 8,
      }),
      studentsQuery,
    ])
    return {
      students: students.map((student) => ({
        id: student.id,
        studentId: student.studentId,
        fullName: student.fullName,
        program: student.program,
      })),
      sections: sections.map((section) => ({
        id: section.id,
        subjectId: section.subjectId,
        section: section.section,
        room: section.room,
      })),
      sessions: sessions.map((session) => ({
        id: session.id,
        sectionId: session.sectionId,
        subjectName: session.subjectName,
        date: session.date,
        startTime: session.startTime,
        endTime: session.endTime,
        room: session.room,
        isActive: session.isActive,
        isRescheduled: session.isRescheduled,
        rescheduledFromDate: session.rescheduledFromDate,
      })),
    }
  }

  private async overviewCounts(user: RequestUser) {
    if (user.role === 'teacher') {
      const sectionWhere: Prisma.SectionWhereInput = { teacherId: user.id, ...IN_ACTIVE_SUBJECT }
      const [sections, subjects, students] = await Promise.all([
        this.prisma.section.count({ where: sectionWhere }),
        this.prisma.section.groupBy({ by: ['subjectId'], where: sectionWhere }),
        this.prisma.enrollment.groupBy({ by: ['studentId'], where: { section: sectionWhere } }),
      ])
      return { faculty: 1, students: students.length, subjects: subjects.length, sections }
    }

    const teacherWhere: Prisma.UserWhereInput = { role: 'teacher', ...(adminUserWhere(user) ?? {}) }
    const studentWhere: Prisma.UserWhereInput = { role: 'student', ...(adminUserWhere(user) ?? {}) }
    const sectionWhere = this.sectionScope(user)
    const [faculty, students, subjects, sections] = await Promise.all([
      this.prisma.user.count({ where: teacherWhere }),
      this.prisma.user.count({ where: studentWhere }),
      this.prisma.subject.count({
        where: user.scope === 'institution' ? {} : { sections: { some: sectionWhere } },
      }),
      this.prisma.section.count({ where: sectionWhere }),
    ])
    return { faculty, students, subjects, sections }
  }

  private async filteredRecordScope(
    user: RequestUser,
    filters: ReportFilters,
    range: { startDate: string; endDate: string },
    semesters: string[] | null = null,
  ): Promise<Prisma.AttendanceRecordWhereInput> {
    if (user.role === 'teacher' && filters.teacherId && filters.teacherId !== user.id) {
      throw new ForbiddenException('Teachers can only export their own attendance')
    }
    // Same scope rule as the reports list: a department-scoped admin is pinned
    // to their own department, a designated department head to theirs, and only
    // an institution-scoped admin may pick a department filter.
    const department = user.role === 'super_admin' ? (adminDepartment(user) ?? filters.department) : undefined
    const oversight = user.role === 'teacher' ? oversightSectionWhere(user) : null
    const sessionWhere: Prisma.SessionWhereInput = {
      AND: [
        this.sessionScope(user),
        { date: { gte: range.startDate, lte: range.endDate } },
        ...(filters.teacherId ? [{ teacherId: filters.teacherId }] : []),
        ...(filters.subjectId ? [{ section: { subjectId: filters.subjectId } }] : []),
        ...(filters.sectionId ? [{ sectionId: filters.sectionId }] : []),
        ...(filters.sessionId ? [{ id: filters.sessionId }] : []),
        ...(filters.mode ? [{ mode: filters.mode }] : []),
        ...(department
          ? [{ section: { teacher: { department: { equals: department, mode: 'insensitive' as const } } } }]
          : []),
        ...(oversight ? [{ section: oversight }] : []),
        ...(filters.course?.trim()
          ? [{ section: { course: { equals: filters.course.trim(), mode: 'insensitive' as const } } }]
          : []),
        ...(semesters ? [{ section: { semester: { in: semesters } } }] : []),
      ],
    }
    return {
      AND: [
        await this.recordScope(user),
        { session: sessionWhere },
        ...(filters.sectionId ? [{ sectionId: filters.sectionId }] : []),
        ...(filters.sessionId ? [{ sessionId: filters.sessionId }] : []),
      ],
    }
  }

  private resolveDateRange(
    requestedStart: string | undefined,
    requestedEnd: string | undefined,
    maximumDays: number,
    defaultDays: number,
  ) {
    const endDate = requestedEnd ?? campusDate()
    const end = this.parseDate(endDate)
    const defaultStart = new Date(end)
    defaultStart.setUTCDate(defaultStart.getUTCDate() - (defaultDays - 1))
    const startDate = requestedStart ?? defaultStart.toISOString().slice(0, 10)
    const start = this.parseDate(startDate)
    if (end < start) throw new BadRequestException('endDate must be on or after startDate')
    const days = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1
    if (days > maximumDays) throw new BadRequestException(`Date ranges are limited to ${maximumDays} days`)
    return { startDate, endDate }
  }

  private parseDate(value: string) {
    const date = parseIsoDate(value)
    if (!date) throw new BadRequestException('Dates must use a real YYYY-MM-DD calendar date')
    return date
  }

  private dateSequence(startDate: string, endDate: string) {
    const dates: string[] = []
    const cursor = this.parseDate(startDate)
    const end = this.parseDate(endDate)
    while (cursor <= end) {
      dates.push(cursor.toISOString().slice(0, 10))
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
    return dates
  }

  private sectionScope(user: RequestUser): Prisma.SectionWhereInput {
    return { AND: [this.ownSections(user), IN_ACTIVE_SUBJECT] }
  }

  private sessionScope(user: RequestUser): Prisma.SessionWhereInput {
    return { AND: [this.ownSessions(user), { section: IN_ACTIVE_SUBJECT }] }
  }

  private ownSections(user: RequestUser): Prisma.SectionWhereInput {
    if (user.role === 'super_admin') {
      return adminSectionWhere(user)
    }
    if (user.role === 'teacher') return { teacherId: user.id }
    return { enrollments: { some: { studentId: user.id } } }
  }

  private ownSessions(user: RequestUser): Prisma.SessionWhereInput {
    if (user.role === 'super_admin') {
      return adminSessionWhere(user)
    }
    if (user.role === 'teacher') return { teacherId: user.id }
    return { section: { enrollments: { some: { studentId: user.id } } } }
  }

  private async recordScope(user: RequestUser): Promise<Prisma.AttendanceRecordWhereInput> {
    return { AND: [this.ownRecords(user), { section: IN_ACTIVE_SUBJECT }] }
  }

  private ownRecords(user: RequestUser): Prisma.AttendanceRecordWhereInput {
    if (user.role === 'super_admin') {
      return adminRecordWhere(user)
    }
    if (user.role === 'teacher') return { session: { teacherId: user.id } }
    return { studentId: user.id }
  }

  private userCountWhere(user: RequestUser, filter: Prisma.UserWhereInput): Prisma.UserWhereInput {
    const scope = adminUserWhere(user)
    return scope ? { AND: [scope, filter] } : filter
  }

  private sessionCountWhere(user: RequestUser, filter: Prisma.SessionWhereInput): Prisma.SessionWhereInput {
    return { AND: [adminSessionWhere(user), filter] }
  }

  private recordCountWhere(
    user: RequestUser,
    filter: Prisma.AttendanceRecordWhereInput,
  ): Prisma.AttendanceRecordWhereInput {
    return { AND: [adminRecordWhere(user), filter, { section: IN_ACTIVE_SUBJECT }] }
  }

  private async adminHealth(): Promise<AdminOverviewHealth> {
    let database = false
    try {
      await this.prisma.$queryRaw`SELECT 1`
      database = true
    } catch {
      database = false
    }
    let redis = false
    try {
      redis = Boolean(await this.redis?.ping())
    } catch {
      redis = false
    }
    return {
      status: database && redis ? 'ok' : 'unavailable',
      timestamp: new Date().toISOString(),
      database,
      redis,
    }
  }

  private async adminRecentActivity(user: RequestUser): Promise<AuditLogEntry[]> {
    if (!this.auditLogs) return []
    const page = await this.auditLogs.list(user, { page: 1, pageSize: 10 })
    return page.items
  }

  private assertDateRange(startDate: string, endDate: string) {
    const start = this.parseDate(startDate)
    const end = this.parseDate(endDate)
    if (end < start) throw new BadRequestException('endDate must be on or after startDate')
    if (end.getTime() - start.getTime() > 366 * 86_400_000) {
      throw new BadRequestException('Calendar ranges are limited to one year')
    }
  }
}
