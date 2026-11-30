import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { listTerms, parseTerm, pickCurrentTerm } from '@polycheck/shared'
import type {
  ProfessorSchedule,
  ScheduleClassInput,
  ScheduleMode,
  SchedulePreview,
  SchedulePreviewRequest,
  ScheduleProfessor,
  ScheduleSaveRequest,
  ScheduleSaveResult,
  ScheduledClass,
  Term,
} from '@polycheck/shared'
import type { RequestUser } from '../auth/authenticated-principal'
import { IN_ACTIVE_SUBJECT } from '../common/active-subject'
import { adminSectionWhere, adminUserWhere } from '../common/admin-scope'
import { catalogText } from '../common/catalog'
import {
  DEFAULT_ENROLLMENT_CODE_EXPIRY_DAYS,
  enrollmentCodeExpiryAfter,
  generateEnrollmentCode,
} from '../common/enrollment-code'
import { schedulesManagedByAdmin } from '../common/schedule-policy'
import { readChosenTerm } from '../common/section-filters'
import { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { SettingsService } from '../settings/settings.service'
import { planSchedule, readTerm, type ExistingClass, type PlanContext, type SchedulePlan } from './schedule-plan'

const classInclude = {
  subject: { select: { code: true, name: true } },
  teacher: { select: { fullName: true } },
  schedule: true,
  _count: { select: { sessions: true, attendanceRecords: true } },
} satisfies Prisma.SectionInclude

type ClassRow = Prisma.SectionGetPayload<{ include: typeof classInclude }>
type Database = PrismaService | Prisma.TransactionClient

const toExisting = (section: ClassRow): ExistingClass => ({
  id: section.id,
  subjectId: section.subjectId,
  subjectCode: section.subject.code,
  subjectName: section.subject.name,
  section: section.section,
  course: section.course,
  semester: section.semester,
  teacherId: section.teacherId,
  teacherName: section.teacher.fullName,
  meetings: section.schedule.map((meeting) => ({
    day: meeting.day,
    startTime: meeting.startTime,
    endTime: meeting.endTime,
    room: meeting.room ?? section.room ?? '',
  })),
  hasHistory: section._count.sessions > 0 || section._count.attendanceRecords > 0,
})

const changedMessage = {
  code: 'schedule_preview_changed',
  message: 'Something changed since the preview. Check the new preview, then save again.',
}

@Injectable()
export class ClassSchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async mode(): Promise<ScheduleMode> {
    return { adminManaged: await schedulesManagedByAdmin(this.prisma) }
  }

  /** Active professors, with how many classes each has in the term. */
  async professors(user: RequestUser, termKey?: string): Promise<ScheduleProfessor[]> {
    this.assertAdmin(user)
    const [professors, sections, chosen] = await Promise.all([
      this.prisma.user.findMany({
        where: { role: 'teacher', isActive: true, ...(adminUserWhere(user) ?? {}) },
        select: { id: true, fullName: true, email: true },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.section.findMany({
        where: { ...adminSectionWhere(user), ...IN_ACTIVE_SUBJECT },
        select: { teacherId: true, semester: true },
      }),
      readChosenTerm(this.prisma),
    ])
    const wanted = this.termFrom(
      termKey,
      sections.map((section) => section.semester),
      chosen,
    )
    return professors.map((professor) => ({
      id: professor.id,
      fullName: professor.fullName,
      ...(professor.email ? { email: professor.email } : {}),
      classCount: sections.filter(
        (section) => section.teacherId === professor.id && (!wanted || parseTerm(section.semester)?.key === wanted.key),
      ).length,
    }))
  }

  async professorSchedule(user: RequestUser, teacherId: string, termKey?: string): Promise<ProfessorSchedule> {
    this.assertAdmin(user)
    const professor = await this.findProfessor(this.prisma, user, teacherId)
    const [sections, chosen] = await Promise.all([
      this.prisma.section.findMany({
        where: { teacherId, ...IN_ACTIVE_SUBJECT },
        include: classInclude,
        orderBy: [{ subject: { code: 'asc' } }, { course: 'asc' }, { section: 'asc' }],
      }),
      readChosenTerm(this.prisma),
    ])
    const term = this.termFrom(
      termKey,
      sections.map((section) => section.semester),
      chosen,
    )
    const classes: ScheduledClass[] = sections
      .filter((section) => !term || parseTerm(section.semester)?.key === term.key)
      .map((section) => {
        const item = toExisting(section)
        return {
          sectionId: item.id,
          subjectId: item.subjectId,
          subjectCode: item.subjectCode,
          subjectName: item.subjectName,
          course: item.course ?? '',
          section: item.section,
          semester: item.semester,
          meetings: item.meetings,
          studentCount: section.studentCount,
          hasHistory: item.hasHistory,
        }
      })
    return {
      professor: {
        id: professor.id,
        fullName: professor.fullName,
        ...(professor.email ? { email: professor.email } : {}),
      },
      term,
      classes,
    }
  }

  async preview(user: RequestUser, request: SchedulePreviewRequest): Promise<SchedulePreview> {
    this.assertInstitutionAdmin(user)
    const context = await this.context(this.prisma, user, request.teacherId, request)
    return planSchedule(request, context, { reportMissing: true }).preview
  }

  async save(user: RequestUser, request: ScheduleSaveRequest): Promise<ScheduleSaveResult> {
    this.assertInstitutionAdmin(user)
    const expiry = await this.codeExpiry()
    return this.transaction(request, async (tx) => {
      const context = await this.context(tx, user, request.teacherId, request)
      const plan = planSchedule(request, context, { reportMissing: true })
      // Saving does exactly what was previewed, or nothing.
      if (plan.preview.checksum !== request.checksum) {
        throw new ConflictException(changedMessage)
      }
      this.assertSavable(plan)
      return this.apply(tx, user, plan, request.teacherId, expiry)
    })
  }

  async addClass(user: RequestUser, input: ScheduleClassInput): Promise<ScheduleSaveResult> {
    this.assertInstitutionAdmin(user)
    const request: SchedulePreviewRequest = { teacherId: input.teacherId, term: input.term, rows: [input.row] }
    const expiry = await this.codeExpiry()
    return this.transaction(request, async (tx) => {
      const context = await this.context(tx, user, input.teacherId, request)
      const plan = planSchedule(request, context)
      if (plan.planned[0]?.existing) {
        throw new ConflictException('This professor already has that class. Edit it instead.')
      }
      this.assertSavable(plan)
      return this.apply(tx, user, plan, input.teacherId, expiry)
    })
  }

  async editClass(user: RequestUser, sectionId: string, input: ScheduleClassInput): Promise<ScheduleSaveResult> {
    this.assertInstitutionAdmin(user)
    const request: SchedulePreviewRequest = { teacherId: input.teacherId, term: input.term, rows: [input.row] }
    const expiry = await this.codeExpiry()
    return this.transaction(request, async (tx) => {
      const section = await this.findClass(tx, user, sectionId)
      if (section.teacherId !== input.teacherId) {
        throw new BadRequestException('Moving a class to another professor is not supported yet.')
      }
      const editing = toExisting(section)
      if (parseTerm(editing.semester)?.key !== readTerm(request)?.key) {
        throw new BadRequestException('The term of a class cannot be changed.')
      }
      const context = await this.context(tx, user, input.teacherId, request)
      const plan = planSchedule(request, context, { editing })
      if (plan.preview.counts.blocked === 0 && plan.preview.counts.changed === 0) {
        return { added: 0, changed: 0, unchanged: 1, newSubjects: 0 }
      }
      this.assertSavable(plan)
      return this.apply(tx, user, plan, input.teacherId, expiry)
    })
  }

  /** Only a class nothing has happened to can be removed. */
  async removeClass(user: RequestUser, sectionId: string): Promise<{ message: string }> {
    this.assertInstitutionAdmin(user)
    await this.prisma.$transaction(async (tx) => {
      const section = await this.findClass(tx, user, sectionId)
      if (toExisting(section).hasHistory) {
        throw new BadRequestException(
          'This class has meetings or attendance on record, so it cannot be removed. Its records are kept.',
        )
      }
      await tx.scheduleDay.deleteMany({ where: { sectionId } })
      await tx.enrollment.deleteMany({ where: { sectionId } })
      await tx.sectionRole.deleteMany({ where: { sectionId } })
      await tx.sessionPermission.deleteMany({ where: { sectionId } })
      await tx.proofOfClass.deleteMany({ where: { sectionId } })
      await tx.section.delete({ where: { id: sectionId } })
      await this.audit(tx, user, section.teacherId, {
        removed: 1,
        sectionId,
        subjectCode: section.subject.code,
        section: section.section,
      })
    })
    return { message: 'Class removed' }
  }

  private assertAdmin(user: RequestUser) {
    if (user.role !== 'super_admin') throw new ForbiddenException('Only administrators can see class schedules here')
  }

  /** Department administrators read; only the institution administrator changes schedules. */
  private assertInstitutionAdmin(user: RequestUser) {
    if (user.role !== 'super_admin' || user.scope !== 'institution') {
      throw new ForbiddenException('Only the institution administrator can change class schedules')
    }
  }

  private termFrom(termKey: string | undefined, semesters: string[], chosen: string | null): Term | null {
    const terms = listTerms(semesters)
    if (termKey === 'all') return null
    if (termKey && termKey !== 'current') {
      return terms.find((term) => term.key === termKey) ?? { key: termKey, label: termKey }
    }
    return pickCurrentTerm(terms, chosen)
  }

  private async findProfessor(db: Database, user: RequestUser, teacherId: string) {
    const professor = await db.user.findFirst({
      where: { id: teacherId, role: 'teacher', isActive: true, ...(adminUserWhere(user) ?? {}) },
      select: { id: true, fullName: true, email: true },
    })
    if (!professor) throw new NotFoundException('Choose an active professor account')
    return professor
  }

  private async findClass(db: Database, user: RequestUser, sectionId: string) {
    const section = await db.section.findFirst({
      where: { id: sectionId, ...adminSectionWhere(user), ...IN_ACTIVE_SUBJECT },
      include: classInclude,
    })
    if (!section) throw new NotFoundException('Class not found')
    return section
  }

  private async context(
    db: Database,
    user: RequestUser,
    teacherId: string,
    request: SchedulePreviewRequest,
  ): Promise<PlanContext> {
    const professor = await this.findProfessor(db, user, teacherId)
    const term = readTerm(request)
    const semesters = term
      ? (await db.section.findMany({ where: IN_ACTIVE_SUBJECT, select: { semester: true }, distinct: ['semester'] }))
          .map((row) => row.semester)
          .filter((semester) => parseTerm(semester)?.key === term.key)
      : []
    const [subjects, classes, rooms] = await Promise.all([
      db.subject.findMany({
        where: { archivedAt: null },
        select: { id: true, code: true, name: true, approvedAt: true },
      }),
      db.section.findMany({
        where: { ...IN_ACTIVE_SUBJECT, semester: { in: semesters } },
        include: classInclude,
        orderBy: { id: 'asc' },
      }),
      db.room.findMany({ where: { isActive: true }, select: { id: true, code: true } }),
    ])
    return {
      professor,
      subjects: subjects.map((subject) => ({
        id: subject.id,
        code: subject.code,
        name: subject.name,
        approved: Boolean(subject.approvedAt),
      })),
      classes: classes.map(toExisting),
      rooms,
    }
  }

  private assertSavable(plan: SchedulePlan) {
    const problem = plan.preview.problems[0] ?? plan.planned.find((item) => item.row.problems.length)?.row.problems[0]
    if (problem) throw new BadRequestException(problem)
    if (plan.preview.counts.added + plan.preview.counts.changed === 0) {
      throw new BadRequestException('There is nothing to save: every class already matches.')
    }
  }

  private async codeExpiry() {
    const days = await this.settings.getInteger('enrollment_code_expiry_days', DEFAULT_ENROLLMENT_CODE_EXPIRY_DAYS)
    return enrollmentCodeExpiryAfter(days)
  }

  /**
   * One lock per term, so two uploads cannot both give one class to different professors: the
   * second waits, re-reads and finds the class taken.
   */
  private async transaction<T>(request: SchedulePreviewRequest, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    const lock = `class-schedules:${readTerm(request)?.key ?? 'unknown'}`
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lock}))`
          return work(tx)
        },
        { maxWait: 10_000, timeout: 60_000 },
      )
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(changedMessage)
      }
      throw error
    }
  }

  private async apply(
    tx: Prisma.TransactionClient,
    user: RequestUser,
    plan: SchedulePlan,
    teacherId: string,
    codeExpiry: Date,
  ): Promise<ScheduleSaveResult> {
    const semester = plan.term!.label
    const subjectIds = new Map<string, string>()
    const approve = new Set<string>()
    let added = 0
    let changed = 0
    let newSubjects = 0

    for (const item of plan.planned) {
      const { row } = item
      if (row.status !== 'added' && row.status !== 'changed') continue

      let subjectId = item.subjectId ?? subjectIds.get(catalogText(row.subjectCode).toLowerCase())
      if (!subjectId) {
        // A subject the office schedules is approved as it is created.
        const subject = await tx.subject.create({
          data: {
            code: row.subjectCode,
            name: row.subjectTitle,
            approvedAt: new Date(),
            approvedById: user.id,
            createdById: user.id,
          },
          select: { id: true },
        })
        subjectId = subject.id
        subjectIds.set(catalogText(row.subjectCode).toLowerCase(), subjectId)
        newSubjects += 1
      } else if (item.subjectId) {
        approve.add(item.subjectId)
      }

      const meetings = row.meetings.map((meeting, index) => ({
        day: meeting.day,
        startTime: meeting.startTime,
        endTime: meeting.endTime,
        room: meeting.room || null,
        roomId: item.roomIds[index] ?? null,
      }))
      // The class's usual room is its first meeting's; blank means no room is known yet.
      const room = { room: row.meetings[0]?.room ?? '', roomId: item.roomIds[0] ?? null }

      if (item.existing) {
        // Meetings already held or scheduled, and their attendance, are not touched.
        await tx.scheduleDay.deleteMany({ where: { sectionId: item.existing.id } })
        await tx.section.update({
          where: { id: item.existing.id },
          data: {
            course: row.course,
            section: row.section,
            ...room,
            schedule: { create: meetings },
          },
        })
        changed += 1
      } else {
        await tx.section.create({
          data: {
            subjectId,
            teacherId,
            section: row.section,
            course: row.course,
            semester,
            ...room,
            enrollmentCode: generateEnrollmentCode(),
            enrollmentCodeExpiry: codeExpiry,
            schedule: { create: meetings },
          },
        })
        added += 1
      }
    }

    if (approve.size > 0) {
      await tx.subject.updateMany({
        where: { id: { in: [...approve] }, approvedAt: null },
        data: { approvedAt: new Date(), approvedById: user.id },
      })
    }

    const result = { added, changed, unchanged: plan.preview.counts.unchanged, newSubjects }
    await this.audit(tx, user, teacherId, { termKey: plan.term!.key, ...result })
    return result
  }

  private async audit(tx: Prisma.TransactionClient, user: RequestUser, teacherId: string, metadata: object) {
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        action: 'schedule.saved',
        entityType: 'class_schedule',
        entityId: teacherId,
        metadata: metadata as Prisma.InputJsonValue,
      },
    })
  }
}
