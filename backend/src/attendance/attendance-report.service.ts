import { BadRequestException, Injectable } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { IN_ACTIVE_SUBJECT } from '../common/active-subject'
import { semestersForTerm } from '../common/section-filters'
import type { RequestUser } from '../auth/authenticated-principal'
import type { AttendanceReportQueryDto } from './dto/attendance.dto'
import { AttendanceScopeService } from './attendance-scope.service'
import { REPORT_DATE_RANGE_DAYS, REPORT_SECTION_LIMIT } from './types'

@Injectable()
export class AttendanceReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: AttendanceScopeService,
  ) {}

  async report(user: RequestUser, query: AttendanceReportQueryDto = {}) {
    const term = await semestersForTerm(this.prisma, query.term, IN_ACTIVE_SUBJECT)
    // A chosen term, including "all", covers the whole report range unless dates are given.
    const defaultDays = query.term ? REPORT_DATE_RANGE_DAYS : 30
    const range = this.scope.resolveDateRange(query.startDate, query.endDate, REPORT_DATE_RANGE_DAYS, defaultDays)
    const filtered = await this.scope.filteredSessionScope(user, query, range)
    const sessionWhere = term.semesters
      ? { AND: [filtered, { section: { semester: { in: term.semesters } } }] }
      : filtered
    const recordWhere = {
      AND: [
        await this.scope.recordScope(user),
        { session: sessionWhere },
        ...(query.sectionId ? [{ sectionId: query.sectionId }] : []),
        ...(query.sessionId ? [{ sessionId: query.sessionId }] : []),
      ],
    }
    const sessionGroups = await this.prisma.session.groupBy({
      by: ['sectionId'],
      where: sessionWhere,
      _count: { _all: true },
      orderBy: { sectionId: 'asc' },
      take: REPORT_SECTION_LIMIT + 1,
    })
    if (sessionGroups.length > REPORT_SECTION_LIMIT) {
      throw new BadRequestException(`Reports are limited to ${REPORT_SECTION_LIMIT} sections; narrow the filters`)
    }
    const statusGroups = await this.prisma.attendanceRecord.groupBy({
      by: ['sectionId', 'status'],
      where: recordWhere,
      _count: { _all: true },
    })
    const sectionIds = [
      ...new Set([...statusGroups.map((group) => group.sectionId), ...sessionGroups.map((group) => group.sectionId)]),
    ]
    const sections = await this.prisma.section.findMany({
      where: { id: { in: sectionIds } },
      select: { id: true, subject: { select: { name: true } } },
    })
    const subjectNames = new Map(sections.map((section) => [section.id, section.subject.name]))
    const summaries = new Map(
      sectionIds.map((sectionId) => [
        sectionId,
        {
          sectionId,
          subjectName: subjectNames.get(sectionId) ?? sectionId,
          totalSessions: 0,
          present: 0,
          late: 0,
          absent: 0,
          disputed: 0,
          pending: 0,
          excused: 0,
          incomplete: 0,
        },
      ]),
    )
    for (const group of sessionGroups) summaries.get(group.sectionId)!.totalSessions = group._count._all
    for (const group of statusGroups) summaries.get(group.sectionId)![group.status] = group._count._all
    const rows = [...summaries.values()].sort((left, right) => left.subjectName.localeCompare(right.subjectName))
    const totals = rows.reduce(
      (total, row) => ({
        totalRecords:
          total.totalRecords +
          row.present +
          row.late +
          row.absent +
          row.pending +
          row.disputed +
          row.excused +
          row.incomplete,
        totalSessions: total.totalSessions + row.totalSessions,
        present: total.present + row.present,
        late: total.late + row.late,
        absent: total.absent + row.absent,
        pending: total.pending + row.pending,
        disputed: total.disputed + row.disputed,
        excused: total.excused + row.excused,
        incomplete: total.incomplete + row.incomplete,
      }),
      {
        totalRecords: 0,
        totalSessions: 0,
        present: 0,
        late: 0,
        absent: 0,
        pending: 0,
        disputed: 0,
        excused: 0,
        incomplete: 0,
      },
    )
    return {
      range,
      totals,
      summaries: rows,
      appliedTerm: term.appliedTerm,
      thresholdPercent: await this.thresholdPercent(),
    }
  }

  /** The institution's required attendance rate, for "below the required rate" filters. */
  private async thresholdPercent() {
    const setting = await this.prisma.institutionSetting?.findUnique({
      where: { key: 'attendance_min_rate_percent' },
      select: { value: true },
    })
    const value = Number(setting?.value ?? 75)
    return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 75
  }

  async summaries(user: RequestUser, query: AttendanceReportQueryDto = {}) {
    return (await this.report(user, query)).summaries
  }
}
