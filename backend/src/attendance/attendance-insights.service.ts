import { BadRequestException, Injectable } from '@nestjs/common'
import type { MarkCounts, ReportClassRow, ReportOverview, ReportPage, ReportStudentRow } from '@polycheck/shared'
import type { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { RequestUser } from '../auth/authenticated-principal'
import { IN_ACTIVE_SUBJECT } from '../common/active-subject'
import { adminDepartment, adminSectionWhere } from '../common/admin-scope'
import { oversightSectionWhere } from '../common/course-scope'
import { pageOf, semestersForTerm } from '../common/section-filters'
import { AttendanceScopeService } from './attendance-scope.service'
import type { AttendanceReportQueryDto, ReportClassQueryDto, ReportStudentQueryDto } from './dto/attendance.dto'
import {
  addMarks,
  byLowestRate,
  classState,
  courseGroup,
  dayRows,
  emptyMarks,
  groupRows,
  isBelow,
  rateMarks,
  sectionLabel,
  type InsightClass,
  type InsightSection,
} from './report-insights'
import { REPORT_DATE_RANGE_DAYS, REPORT_SECTION_LIMIT, REPORT_SESSION_LIMIT } from './types'

const sectionSelect = {
  id: true,
  section: true,
  course: true,
  subjectId: true,
  subject: { select: { name: true, code: true } },
  teacherId: true,
  teacher: { select: { fullName: true } },
  _count: { select: { enrollments: true } },
} satisfies Prisma.SectionSelect

const sessionSelect = {
  id: true,
  sectionId: true,
  date: true,
  startTime: true,
  endTime: true,
  room: true,
  mode: true,
  isActive: true,
  endedAt: true,
} satisfies Prisma.SessionSelect

const matches = (search: string | undefined, values: Array<string | undefined | null>) => {
  const wanted = search?.trim().toLowerCase()
  return !wanted || values.some((value) => value?.toLowerCase().includes(wanted))
}

/**
 * The institution's attendance in detail: totals and trend, a line per section, professor, course
 * and subject, every class meeting, and every student. All of it uses the same filters and the same
 * access rules as the report and its export.
 */
@Injectable()
export class AttendanceInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: AttendanceScopeService,
  ) {}

  async overview(user: RequestUser, query: AttendanceReportQueryDto = {}): Promise<ReportOverview> {
    const filtered = await this.filter(user, query)
    const [sections, sessions, thresholdPercent, studentGroups] = await Promise.all([
      this.sectionsInScope(user, query, filtered.semesters),
      this.sessions(filtered.sessionWhere),
      this.thresholdPercent(),
      this.prisma.attendanceRecord.groupBy({
        by: ['studentId', 'status'],
        where: filtered.recordWhere,
        _count: { _all: true },
      }),
    ])
    const marks = await this.marksBySession(filtered.recordWhere)
    const classes: InsightClass[] = sessions.map((session) => ({
      sectionId: session.sectionId,
      date: session.date,
      mode: session.mode,
      state: classState(session),
      marks: marks.get(session.id) ?? emptyMarks(),
    }))

    const total = emptyMarks()
    for (const item of classes) addMarks(total, item.marks)
    const students = new Map<string, MarkCounts>()
    for (const group of studentGroups) {
      const own = students.get(group.studentId) ?? emptyMarks()
      own[group.status] += group._count._all
      students.set(group.studentId, own)
    }
    const held = classes.filter((item) => item.state !== 'not_started')

    const bySection = groupRows(
      sections,
      classes,
      thresholdPercent,
      (section) => ({
        key: section.id,
        label: sectionLabel(section),
        detail: `${section.subject.name} · ${section.teacher.fullName}`,
      }),
      true,
    )
    return {
      range: filtered.range,
      appliedTerm: filtered.appliedTerm,
      thresholdPercent,
      totals: {
        ...rateMarks(total),
        classesHeld: held.length,
        classesHeldOnline: held.filter((item) => item.mode === 'online').length,
        classesNotStarted: classes.length - held.length,
        sections: sections.length,
        sectionsWithoutClasses: bySection.filter((row) => row.classesHeld === 0).length,
        professors: new Set(sections.map((section) => section.teacherId)).size,
        students: students.size,
        studentsBelowRequired: [...students.values()].filter((own) =>
          isBelow(rateMarks(own).attendanceRate, thresholdPercent),
        ).length,
        sectionsBelowRequired: bySection.filter((row) => row.belowRequired).length,
      },
      days: dayRows(classes),
      bySection,
      byProfessor: groupRows(sections, classes, thresholdPercent, (section) => ({
        key: section.teacherId,
        label: section.teacher.fullName,
      })),
      byCourse: groupRows(sections, classes, thresholdPercent, courseGroup),
      bySubject: groupRows(sections, classes, thresholdPercent, (section) => ({
        key: section.subjectId,
        label: section.subject.name,
        detail: section.subject.code,
      })),
    }
  }

  async classes(user: RequestUser, query: ReportClassQueryDto = {}): Promise<ReportPage<ReportClassRow>> {
    const filtered = await this.filter(user, query)
    const sessions = await this.sessions(filtered.sessionWhere)
    const [sections, marks] = await Promise.all([
      this.prisma.section.findMany({
        where: { id: { in: [...new Set(sessions.map((session) => session.sectionId))] } },
        select: sectionSelect,
      }),
      this.marksBySession(filtered.recordWhere),
    ])
    const sectionById = new Map(sections.map((section) => [section.id, section]))
    const rows = sessions.flatMap((session): ReportClassRow[] => {
      const section = sectionById.get(session.sectionId)
      if (!section) return []
      return [
        {
          ...rateMarks(marks.get(session.id) ?? emptyMarks()),
          sessionId: session.id,
          sectionId: session.sectionId,
          date: session.date,
          startTime: session.startTime,
          endTime: session.endTime,
          subjectName: section.subject.name,
          subjectCode: section.subject.code,
          sectionName: section.section,
          course: section.course ?? undefined,
          professorName: section.teacher.fullName,
          room: session.mode === 'online' ? undefined : (session.room ?? undefined),
          mode: session.mode,
          state: classState(session),
        },
      ]
    })
    const newestFirst = (left: ReportClassRow, right: ReportClassRow) =>
      right.date.localeCompare(left.date) ||
      right.startTime.localeCompare(left.startTime) ||
      left.sessionId.localeCompare(right.sessionId)
    const sorted = rows
      .filter(
        (row) =>
          (!query.state || row.state === query.state) &&
          matches(query.search, [
            row.subjectName,
            row.subjectCode,
            row.sectionName,
            row.course,
            row.professorName,
            row.room,
          ]),
      )
      .sort((left, right) => {
        if (query.sort === 'oldest') return -newestFirst(left, right)
        if (query.sort === 'lowest_rate') return byLowestRate(left, right) || newestFirst(left, right)
        return newestFirst(left, right)
      })
    return pageOf(sorted, query.page, query.pageSize)
  }

  async students(user: RequestUser, query: ReportStudentQueryDto = {}): Promise<ReportPage<ReportStudentRow>> {
    const filtered = await this.filter(user, query)
    const [groups, thresholdPercent] = await Promise.all([
      this.prisma.attendanceRecord.groupBy({
        by: ['studentId', 'sectionId', 'status'],
        where: filtered.recordWhere,
        _count: { _all: true },
      }),
      this.thresholdPercent(),
    ])
    const totals = new Map<string, { marks: MarkCounts; sections: Set<string> }>()
    for (const group of groups) {
      const own = totals.get(group.studentId) ?? { marks: emptyMarks(), sections: new Set<string>() }
      own.marks[group.status] += group._count._all
      own.sections.add(group.sectionId)
      totals.set(group.studentId, own)
    }
    const accounts = await this.prisma.user.findMany({
      where: { id: { in: [...totals.keys()] } },
      select: { id: true, fullName: true, studentId: true, program: true },
    })
    const rows: ReportStudentRow[] = accounts.map((account) => {
      const own = totals.get(account.id)!
      const rated = rateMarks(own.marks)
      return {
        ...rated,
        studentId: account.id,
        studentName: account.fullName,
        studentNumber: account.studentId ?? undefined,
        program: account.program ?? undefined,
        sections: own.sections.size,
        belowRequired: isBelow(rated.attendanceRate, thresholdPercent),
      }
    })
    const byName = (left: ReportStudentRow, right: ReportStudentRow) =>
      left.studentName.localeCompare(right.studentName) || left.studentId.localeCompare(right.studentId)
    const sorted = rows
      .filter(
        (row) =>
          (query.belowOnly !== 'true' || row.belowRequired) &&
          matches(query.search, [row.studentName, row.studentNumber, row.program]),
      )
      .sort((left, right) => {
        if (query.sort === 'name') return byName(left, right)
        if (query.sort === 'most_absences') return right.absent - left.absent || byName(left, right)
        if (query.sort === 'most_late') return right.late - left.late || byName(left, right)
        return byLowestRate(left, right) || right.absent - left.absent || byName(left, right)
      })
    return pageOf(sorted, query.page, query.pageSize)
  }

  private async filter(user: RequestUser, query: AttendanceReportQueryDto) {
    const term = await semestersForTerm(this.prisma, query.term, IN_ACTIVE_SUBJECT)
    const range = this.scope.resolveDateRange(
      query.startDate,
      query.endDate,
      REPORT_DATE_RANGE_DAYS,
      query.term ? REPORT_DATE_RANGE_DAYS : 30,
    )
    const scoped = await this.scope.filteredSessionScope(user, query, range)
    const sessionWhere: Prisma.SessionWhereInput = term.semesters
      ? { AND: [scoped, { section: { semester: { in: term.semesters } } }] }
      : scoped
    const recordWhere: Prisma.AttendanceRecordWhereInput = {
      AND: [
        await this.scope.recordScope(user),
        { session: sessionWhere },
        ...(query.sectionId ? [{ sectionId: query.sectionId }] : []),
        ...(query.sessionId ? [{ sessionId: query.sessionId }] : []),
      ],
    }
    return { range, appliedTerm: term.appliedTerm, semesters: term.semesters, sessionWhere, recordWhere }
  }

  /**
   * Every section the filters cover, whether or not it has held a class: a section with nothing
   * recorded is something an administrator needs to see.
   */
  private async sectionsInScope(
    user: RequestUser,
    query: AttendanceReportQueryDto,
    semesters: string[] | null,
  ): Promise<InsightSection[]> {
    const oversight = oversightSectionWhere(user)
    const own: Prisma.SectionWhereInput =
      user.role === 'super_admin' ? (adminSectionWhere(user) ?? {}) : (oversight ?? { teacherId: user.id })
    const department = user.role === 'super_admin' ? (adminDepartment(user) ?? query.department) : undefined
    const course = query.course?.trim()
    const sections = await this.prisma.section.findMany({
      where: {
        AND: [
          own,
          IN_ACTIVE_SUBJECT,
          ...(semesters ? [{ semester: { in: semesters } }] : []),
          ...(query.teacherId ? [{ teacherId: query.teacherId }] : []),
          ...(query.subjectId ? [{ subjectId: query.subjectId }] : []),
          ...(query.sectionId ? [{ id: query.sectionId }] : []),
          ...(department ? [{ teacher: { department: { equals: department, mode: 'insensitive' as const } } }] : []),
          ...(course ? [{ course: { equals: course, mode: 'insensitive' as const } }] : []),
        ],
      },
      select: sectionSelect,
      orderBy: { id: 'asc' },
      take: REPORT_SECTION_LIMIT + 1,
    })
    if (sections.length > REPORT_SECTION_LIMIT) {
      throw new BadRequestException(`Reports are limited to ${REPORT_SECTION_LIMIT} sections; narrow the filters`)
    }
    return sections
  }

  private async sessions(where: Prisma.SessionWhereInput) {
    const sessions = await this.prisma.session.findMany({
      where,
      select: sessionSelect,
      orderBy: { id: 'asc' },
      take: REPORT_SESSION_LIMIT + 1,
    })
    if (sessions.length > REPORT_SESSION_LIMIT) {
      throw new BadRequestException(
        `Reports are limited to ${REPORT_SESSION_LIMIT.toLocaleString()} class meetings; narrow the dates`,
      )
    }
    return sessions
  }

  private async marksBySession(where: Prisma.AttendanceRecordWhereInput) {
    const groups = await this.prisma.attendanceRecord.groupBy({
      by: ['sessionId', 'status'],
      where,
      _count: { _all: true },
    })
    const marks = new Map<string, MarkCounts>()
    for (const group of groups) {
      const own = marks.get(group.sessionId) ?? emptyMarks()
      own[group.status] += group._count._all
      marks.set(group.sessionId, own)
    }
    return marks
  }

  private async thresholdPercent() {
    const setting = await this.prisma.institutionSetting.findUnique({
      where: { key: 'attendance_min_rate_percent' },
      select: { value: true },
    })
    const value = Number(setting?.value ?? 75)
    return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 75
  }
}
