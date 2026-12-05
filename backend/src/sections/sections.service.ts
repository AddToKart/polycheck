import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common'
import { IN_ACTIVE_SUBJECT } from '../common/active-subject'
import {
  listTerms,
  pickCurrentTerm,
  sessionTimeIssue,
  type EnrollCandidatePage,
  type TermList,
} from '@polycheck/shared'
import { readChosenTerm } from '../common/section-filters'
import { oversightSectionWhere } from '../common/course-scope'
import { PrismaService } from '../prisma/prisma.service'
import { assertProfessorsEditSchedules } from '../common/schedule-policy'
import {
  DEFAULT_ENROLLMENT_CODE_EXPIRY_DAYS,
  enrollmentCodeExpiryAfter,
  generateEnrollmentCode,
} from '../common/enrollment-code'
import type { RequestUser } from '../auth/authenticated-principal'
import type { CreateSectionDto } from './dto/create-section.dto'
import type { UpdateSectionDto } from './dto/update-section.dto'
import { DayOfWeek, Prisma } from '../prisma/client'
import { ErrorCode } from '../common/constants/error-codes'
import { timingSafeEqual } from 'crypto'
import { adminCanAccessSection, adminEnrollmentWhere, adminSectionWhere } from '../common/admin-scope'
import { lockSection, lockStudentSection } from '../common/student-section-lock'
import { RoomsService } from '../rooms/rooms.service'
import { SettingsService } from '../settings/settings.service'
import { assertEligibleForSection, programMismatch, retakeStudentIds } from './enrollment-eligibility'

/** Matches shown when adding a student by hand; more means the professor should type more. */
const ENROLL_CANDIDATE_LIMIT = 10

const sectionInclude = {
  subject: { select: { id: true, name: true, code: true, archivedAt: true } },
  teacher: { select: { id: true, fullName: true, email: true, department: true } },
  schedule: true,
} as const

type SectionWithIncludes = Prisma.SectionGetPayload<{ include: typeof sectionInclude }>

@Injectable()
export class SectionsService {
  constructor(
    private prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly rooms: RoomsService,
  ) {}

  /** The terms found in the viewer's own classes, newest first. */
  async terms(user: RequestUser): Promise<TermList> {
    const scope: Prisma.SectionWhereInput =
      user.role === 'super_admin'
        ? adminSectionWhere(user)
        : user.role === 'teacher'
          ? (oversightSectionWhere(user) ?? { teacherId: user.id })
          : { enrollments: { some: { studentId: user.id } } }
    const [sections, chosenTerm] = await Promise.all([
      this.prisma.section.findMany({
        where: { ...scope, ...IN_ACTIVE_SUBJECT },
        select: { semester: true },
        distinct: ['semester'],
      }),
      readChosenTerm(this.prisma),
    ])
    const terms = listTerms(sections.map((section) => section.semester))
    return { terms, currentTermKey: pickCurrentTerm(terms, chosenTerm)?.key ?? null }
  }

  async findAll(user: RequestUser, subjectId?: string) {
    if (user.role === 'super_admin') {
      const sections = await this.prisma.section.findMany({
        where: {
          ...(subjectId ? { subjectId } : {}),
          ...adminSectionWhere(user),
          ...IN_ACTIVE_SUBJECT,
        },
        include: sectionInclude,
        orderBy: [{ semester: 'desc' }, { section: 'asc' }],
      })
      return sections.map((section) => this.presentSection(section, false, true))
    }

    if (user.role === 'teacher') {
      const sections = await this.prisma.section.findMany({
        where: { teacherId: user.id, ...(subjectId ? { subjectId } : {}), ...IN_ACTIVE_SUBJECT },
        include: sectionInclude,
        orderBy: [{ semester: 'desc' }, { section: 'asc' }],
      })
      return sections.map((section) => this.presentSection(section))
    }

    // student — enrolled sections only
    const enrollments = await this.prisma.enrollment.findMany({
      where: { studentId: user.id },
      select: { sectionId: true },
    })
    const sectionIds = enrollments.map((e) => e.sectionId)

    const sections = await this.prisma.section.findMany({
      where: { id: { in: sectionIds }, ...(subjectId ? { subjectId } : {}), ...IN_ACTIVE_SUBJECT },
      include: sectionInclude,
      orderBy: [{ semester: 'desc' }, { section: 'asc' }],
    })
    return sections.map((section) => this.presentSection(section, false))
  }

  async findOne(id: string, user: RequestUser) {
    const section = await this.prisma.section.findUnique({
      where: { id },
      include: sectionInclude,
    })
    if (!section) throw new NotFoundException('Section not found')

    if (user.role === 'teacher' && section.teacherId !== user.id) {
      throw new ForbiddenException('You can only view your own sections')
    }
    if (user.role === 'super_admin' && !adminCanAccessSection(user, section.teacher.department)) {
      throw new ForbiddenException('This section is outside your administrative scope')
    }

    // Students can only view sections they're enrolled in
    if (user.role === 'student') {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { studentId_sectionId: { studentId: user.id, sectionId: id } },
      })
      if (!enrollment) throw new ForbiddenException('You are not enrolled in this section')
    }

    if (user.role === 'student' && section.subject.archivedAt) throw new NotFoundException('Section not found')

    return this.presentSection(section, user.role === 'teacher', user.role === 'super_admin')
  }

  async create(dto: CreateSectionDto, user: RequestUser) {
    if (user.role !== 'teacher') throw new ForbiddenException('Only teachers can create sections')
    await assertProfessorsEditSchedules(this.prisma, user.role)
    // Verify the subject exists and this professor may use it
    const subject = await this.prisma.subject.findUnique({
      where: { id: dto.subjectId },
      select: {
        approvedAt: true,
        createdById: true,
        sections: { where: { teacherId: user.id }, select: { id: true }, take: 1 },
      },
    })
    if (!subject) throw new BadRequestException('Subject not found')
    if (!subject.approvedAt && subject.createdById !== user.id && !subject.sections.length) {
      throw new ForbiddenException(
        'This subject is waiting for the administrator’s approval. Until then only the professor who added it can use it.',
      )
    }

    const { schedule, subjectId, section, course, semester } = dto
    this.assertScheduleRanges(schedule)
    const enrollmentCodeExpiry = await this.enrollmentCodeExpiry()

    // Room catalog links: a picked room writes the canonical code snapshot and
    // the FK; free text that matches nothing stays free text. No occupancy
    // gate here — a section is a schedule template, sessions enforce conflicts.
    const defaultRoom = await this.rooms.resolve(this.prisma, dto.roomId, dto.room)
    const slotRooms = await this.resolveSlotRooms(schedule)

    const created = await this.prisma.section.create({
      data: {
        subjectId,
        section,
        course: course?.trim() || null,
        room: defaultRoom?.code ?? dto.room,
        ...(defaultRoom ? { roomId: defaultRoom.id } : {}),
        semester,
        teacherId: user.id,
        enrollmentCode: generateEnrollmentCode(),
        enrollmentCodeExpiry,
        schedule: {
          create: schedule.map((s) => ({
            day: s.day as DayOfWeek,
            startTime: s.startTime,
            endTime: s.endTime,
            room: slotRooms.get(s)?.code ?? s.room,
            ...(slotRooms.get(s) ? { roomId: slotRooms.get(s)!.id } : {}),
          })),
        },
      },
      include: sectionInclude,
    })
    return this.presentSection(created)
  }

  /** Resolves each schedule slot's roomId/room against the catalog (≤7 lookups). */
  private async resolveSlotRooms(schedule: Array<{ roomId?: string; room?: string }>) {
    const resolved = new Map<{ roomId?: string; room?: string }, { id: string; code: string }>()
    for (const slot of schedule) {
      if (slot.roomId) {
        const found = await this.prisma.room.findUnique({ where: { id: slot.roomId } })
        if (!found) throw new BadRequestException('A schedule room no longer exists')
        if (!found.isActive) throw new BadRequestException('A schedule room has been deactivated')
        resolved.set(slot, { id: found.id, code: found.code })
        continue
      }
      if (slot.room?.trim()) {
        const found = await this.rooms.resolve(this.prisma, undefined, slot.room)
        if (found) resolved.set(slot, found)
      }
    }
    return resolved
  }

  async update(id: string, dto: UpdateSectionDto, user: RequestUser) {
    await assertProfessorsEditSchedules(this.prisma, user.role)
    const section = await this.findOne(id, user)

    if (user.role !== 'teacher' || section.teacherId !== user.id) {
      throw new ForbiddenException('You can only update your own sections')
    }

    const { schedule, course, roomId, room, ...sectionData } = dto
    if (schedule) this.assertScheduleRanges(schedule)

    // Room catalog links (same rule as create): a picked room rewrites the
    // canonical code snapshot alongside the FK.
    let resolvedDefault: { id: string; code: string } | null = null
    if (roomId !== undefined || room !== undefined) {
      resolvedDefault = await this.rooms.resolve(this.prisma, roomId, room ?? section.room)
    }
    const slotRooms = schedule ? await this.resolveSlotRooms(schedule) : undefined

    const updated = await this.prisma.$transaction(async (tx) => {
      if (schedule) {
        await tx.scheduleDay.deleteMany({ where: { sectionId: id } })
        await tx.scheduleDay.createMany({
          data: schedule.map((s) => ({
            sectionId: id,
            day: s.day as DayOfWeek,
            startTime: s.startTime!,
            endTime: s.endTime!,
            room: slotRooms?.get(s)?.code ?? s.room,
            ...(slotRooms?.get(s) ? { roomId: slotRooms.get(s)!.id } : {}),
          })),
        })
      }
      return tx.section.update({
        where: { id },
        data: {
          ...sectionData,
          // Omitted course leaves the stored value untouched; an explicitly
          // empty value clears it (legacy sections may have no course).
          ...(course !== undefined ? { course: course.trim() || null } : {}),
          ...(resolvedDefault ? { room: resolvedDefault.code, roomId: resolvedDefault.id } : {}),
        },
        include: sectionInclude,
      })
    })
    return this.presentSection(updated)
  }

  async remove(id: string, user: RequestUser) {
    const section = await this.findOne(id, user)

    if (user.role !== 'teacher' || section.teacherId !== user.id) {
      throw new ForbiddenException('You can only delete your own sections')
    }
    await assertProfessorsEditSchedules(this.prisma, user.role)

    // Guard against deleting sections that have active session history
    const sessionCount = await this.prisma.session.count({ where: { sectionId: id } })
    if (sessionCount > 0) {
      throw new BadRequestException('Cannot delete a section with existing session history')
    }

    // Clean up all related tables in a transaction
    await this.prisma.$transaction([
      this.prisma.scheduleDay.deleteMany({ where: { sectionId: id } }),
      this.prisma.enrollment.deleteMany({ where: { sectionId: id } }),
      this.prisma.sectionRole.deleteMany({ where: { sectionId: id } }),
      this.prisma.sessionPermission.deleteMany({ where: { sectionId: id } }),
      this.prisma.proofOfClass.deleteMany({ where: { sectionId: id } }),
      this.prisma.section.delete({ where: { id } }),
    ])

    return { message: 'Section deleted' }
  }

  async getStudents(sectionId: string, user: RequestUser) {
    const section = await this.findOne(sectionId, user)

    if (user.role === 'teacher' && section.teacherId !== user.id) {
      throw new ForbiddenException('You can only view students in your own sections')
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: { sectionId },
      include: {
        student: {
          select: {
            id: true,
            studentId: true,
            fullName: true,
            email: true,
            program: true,
            yearLevel: true,
            photoUrl: true,
            // For the roster's account filter: invited, active or disabled.
            isActive: true,
            activationPending: true,
          },
        },
      },
      orderBy: { student: { fullName: 'asc' } },
    })

    // Single grouped query for attendance counts (eliminates N+1)
    const attendanceCounts = await this.prisma.attendanceRecord.groupBy({
      by: ['studentId', 'status'],
      where: { sectionId },
      _count: { status: true },
    })

    const attendanceMap = new Map<string, { present: number; late: number; absent: number; disputed: number }>()
    for (const count of attendanceCounts) {
      const entry = attendanceMap.get(count.studentId) ?? { present: 0, late: 0, absent: 0, disputed: 0 }
      if (count.status === 'present') entry.present += count._count.status
      else if (count.status === 'late') entry.late += count._count.status
      else if (count.status === 'absent') entry.absent += count._count.status
      else if (count.status === 'disputed') entry.disputed += count._count.status
      attendanceMap.set(count.studentId, entry)
    }

    const retakes = await retakeStudentIds(
      this.prisma,
      enrollments.map((enrollment) => enrollment.studentId),
      { id: sectionId, subjectId: section.subjectId, semester: section.semester },
    )

    const result = enrollments.map((enrollment) => ({
      ...enrollment.student,
      // Roster rows are always students; the shared `Student` contract needs it.
      role: 'student' as const,
      attendance: attendanceMap.get(enrollment.studentId) ?? { present: 0, late: 0, absent: 0, disputed: 0 },
      // Marks for the professor: took this subject in an earlier term, or is in another program.
      isRetake: retakes.has(enrollment.studentId),
      differentProgram: programMismatch(enrollment.student.program, section.course) !== null,
    }))

    return result
  }

  async enrollViaCode(sectionId: string, studentId: string, enrollmentCode: string) {
    const section = await this.prisma.section.findUnique({ where: { id: sectionId } })
    if (!section) throw new NotFoundException('Section not found')

    if (!this.enrollmentCodesMatch(section.enrollmentCode, enrollmentCode)) {
      throw new BadRequestException('Invalid enrollment code')
    }

    if (section.enrollmentCodeExpiry && section.enrollmentCodeExpiry < new Date()) {
      throw new BadRequestException('Enrollment code has expired')
    }

    // Fast-path rejection with 403 precedence over the membership conflict.
    // `createEnrollment` re-checks inside its locked transaction (V3 TOCTOU).
    await this.assertNotTombstoned(sectionId, studentId)

    // Check if already enrolled
    const existing = await this.prisma.enrollment.findUnique({
      where: { studentId_sectionId: { studentId, sectionId } },
    })
    if (existing) throw new ConflictException('Already enrolled in this section')

    return this.createEnrollment(studentId, sectionId)
  }

  /**
   * V3 anti-zombie gate: a student the instructor removed cannot re-enter an
   * unexpired enrollment code. Only an explicit teacher action (section
   * enrollment of that student, bulk import) lifts the block.
   *
   * The authoritative check runs inside `createEnrollment`'s locked
   * transaction; the callers' pre-check only exists so the 403 keeps
   * precedence over the enrollment-code errors/409 for an unblocked path.
   */
  private async assertNotTombstoned(
    sectionId: string,
    studentId: string,
    db: Pick<Prisma.TransactionClient, 'enrollmentTombstone'> = this.prisma,
  ) {
    const tombstone = await db.enrollmentTombstone.findFirst({
      where: { sectionId, studentId },
      select: { id: true },
    })
    if (tombstone) {
      throw new ForbiddenException({
        message: 'You were removed from this section by the instructor and cannot re-enroll with this code',
        code: ErrorCode.STUDENT_BLOCKED_FROM_SECTION,
      })
    }
  }

  /**
   * Constant-time enrollment-code comparison. The stored code is normalized
   * exactly like the submitted one so the hash comparison never leaks
   * length-independent equality through timing; a length mismatch short
   * circuits `timingSafeEqual` (which throws on differing lengths) while
   * still producing the identical error.
   */
  private enrollmentCodesMatch(stored: string | null, submitted: string): boolean {
    if (!stored) return false
    const expected = Buffer.from(stored.trim().toUpperCase(), 'utf8')
    const received = Buffer.from(submitted.trim().toUpperCase(), 'utf8')
    if (expected.length !== received.length) return false
    return timingSafeEqual(expected, received)
  }

  async enrollByCode(studentId: string, enrollmentCode: string) {
    const normalizedCode = enrollmentCode.trim().toUpperCase()
    const section = await this.prisma.section.findUnique({
      where: { enrollmentCode: normalizedCode },
      include: { subject: { select: { archivedAt: true } } },
    })
    if (!section || !section.enrollmentCode || section.subject?.archivedAt) {
      throw new BadRequestException('Invalid enrollment code')
    }
    if (section.enrollmentCodeExpiry && section.enrollmentCodeExpiry < new Date()) {
      throw new BadRequestException('Enrollment code has expired')
    }
    await this.assertNotTombstoned(section.id, studentId)
    return this.createEnrollment(studentId, section.id)
  }

  /**
   * Students a professor can add to their own section by hand: active students not already in it whose name,
   * student number or school email contains the search, ten at most. Searching on the server keeps the screen
   * from downloading every student, and finds students who are not yet in any of the professor's classes.
   */
  async findEnrollCandidates(sectionId: string, teacherId: string, q: string): Promise<EnrollCandidatePage> {
    const section = await this.prisma.section.findUnique({ where: { id: sectionId }, select: { teacherId: true } })
    if (!section) throw new NotFoundException('Section not found')
    if (section.teacherId !== teacherId) {
      throw new ForbiddenException('You can only enroll students in your own sections')
    }
    const query = q.trim()
    const rows = await this.prisma.user.findMany({
      where: {
        role: 'student',
        isActive: true,
        enrollments: { none: { sectionId } },
        OR: [
          { fullName: { contains: query, mode: 'insensitive' } },
          { studentId: { contains: query, mode: 'insensitive' } },
          { email: { contains: query, mode: 'insensitive' } },
        ],
      },
      select: { id: true, studentId: true, fullName: true, program: true, yearLevel: true },
      orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
      take: ENROLL_CANDIDATE_LIMIT + 1,
    })
    return {
      students: rows.slice(0, ENROLL_CANDIDATE_LIMIT).map((row) => ({
        id: row.id,
        studentId: row.studentId ?? '',
        fullName: row.fullName,
        program: row.program,
        yearLevel: row.yearLevel,
      })),
      more: rows.length > ENROLL_CANDIDATE_LIMIT,
    }
  }

  async enrollStudent(
    sectionId: string,
    teacherId: string,
    studentId: string,
    _studentName?: string,
    allowDifferentProgram = false,
  ) {
    const section = await this.prisma.section.findUnique({ where: { id: sectionId } })
    if (!section) throw new NotFoundException('Section not found')

    if (section.teacherId !== teacherId) {
      throw new ForbiddenException('You can only enroll students in your own sections')
    }

    const student = await this.prisma.user.findUnique({ where: { id: studentId } })
    if (!student || student.role !== 'student') {
      throw new BadRequestException('Invalid student')
    }

    // Explicit teacher action re-admits a previously removed student.
    return this.createEnrollment(studentId, sectionId, {
      clearTombstone: true,
      allowDifferentProgram,
      audience: 'teacher',
    })
  }

  async removeStudent(sectionId: string, teacherId: string, studentId: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockSection(tx, sectionId)
      await lockStudentSection(tx, studentId, sectionId)
      const section = await tx.section.findUnique({ where: { id: sectionId } })
      if (!section) throw new NotFoundException('Section not found')
      if (section.teacherId !== teacherId) {
        throw new ForbiddenException('You can only remove students from your own sections')
      }
      const enrollment = await tx.enrollment.findUnique({
        where: { studentId_sectionId: { studentId, sectionId } },
      })
      if (!enrollment) throw new NotFoundException('Student is not enrolled in this section')

      await tx.sectionRole.deleteMany({ where: { sectionId, studentId } })
      await tx.sessionPermission.updateMany({
        where: { sectionId, studentId },
        data: { isActive: false, revokedAt: new Date() },
      })
      await tx.enrollment.delete({ where: { studentId_sectionId: { studentId, sectionId } } })
      // V3 anti-zombie: record the removal so an unexpired enrollment code
      // cannot re-admit the student. Teacher enrollment clears this row.
      await tx.enrollmentTombstone.upsert({
        where: { sectionId_studentId: { sectionId, studentId } },
        create: { sectionId, studentId, removedById: teacherId },
        update: { removedById: teacherId, removedAt: new Date() },
      })
      await tx.section.update({
        where: { id: sectionId },
        data: { studentCount: { decrement: 1 } },
      })
    })

    return { message: 'Student removed from section' }
  }

  async resetEnrollmentCode(sectionId: string, teacherId: string) {
    const section = await this.prisma.section.findUnique({ where: { id: sectionId } })
    if (!section) throw new NotFoundException('Section not found')
    if (section.teacherId !== teacherId) throw new ForbiddenException()

    const newCode = generateEnrollmentCode()
    const enrollmentCodeExpiry = await this.enrollmentCodeExpiry()
    await this.prisma.section.update({
      where: { id: sectionId },
      data: {
        enrollmentCode: newCode,
        enrollmentCodeExpiry,
      },
    })

    return { enrollmentCode: newCode }
  }

  async disableEnrollmentCode(sectionId: string, teacherId: string) {
    const section = await this.prisma.section.findUnique({ where: { id: sectionId } })
    if (!section) throw new NotFoundException('Section not found')
    if (section.teacherId !== teacherId) throw new ForbiddenException()

    await this.prisma.section.update({
      where: { id: sectionId },
      data: { enrollmentCode: null, enrollmentCodeExpiry: null },
    })

    return { message: 'Enrollment code disabled' }
  }

  async getEnrollments(sectionId: string, user: RequestUser) {
    const section = await this.findOne(sectionId, user)
    if (user.role === 'teacher' && section.teacherId !== user.id) {
      throw new ForbiddenException()
    }

    return this.prisma.enrollment.findMany({
      where: { sectionId },
      include: {
        student: {
          select: { id: true, studentId: true, fullName: true, program: true, yearLevel: true },
        },
      },
      orderBy: { enrolledAt: 'asc' },
    })
  }

  async findEnrollments(user: RequestUser) {
    let where: Prisma.EnrollmentWhereInput

    if (user.role === 'student') {
      where = { studentId: user.id }
    } else if (user.role === 'teacher') {
      where = { section: { teacherId: user.id } }
    } else if (user.scope === 'institution') {
      where = {}
    } else {
      where = adminEnrollmentWhere(user)
    }

    return this.prisma.enrollment.findMany({
      where,
      orderBy: { enrolledAt: 'asc' },
    })
  }

  /** Institution-configured code lifetime, falling back to two weeks. */
  private async enrollmentCodeExpiry(): Promise<Date> {
    const days = await this.settings.getInteger('enrollment_code_expiry_days', DEFAULT_ENROLLMENT_CODE_EXPIRY_DAYS)
    return enrollmentCodeExpiryAfter(days)
  }

  private async createEnrollment(
    studentId: string,
    sectionId: string,
    options: { clearTombstone?: boolean; allowDifferentProgram?: boolean; audience?: 'student' | 'teacher' } = {},
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockSection(tx, sectionId)
        await lockStudentSection(tx, studentId, sectionId)
        const existing = await tx.enrollment.findUnique({
          where: { studentId_sectionId: { studentId, sectionId } },
        })
        if (existing) throw new ConflictException('Already enrolled in this section')

        if (options.clearTombstone) {
          // The instructor explicitly re-admitted this student: lift the
          // enrollment-code block inside the guarded transaction.
          await tx.enrollmentTombstone.deleteMany({ where: { sectionId, studentId } })
        } else {
          // V3 TOCTOU: the caller's pre-check ran before either lock, so a
          // removal that committed in between would let a tombstoned student
          // back in. Re-check under both locks, in the same order as
          // removeStudent, so the two cannot interleave.
          await this.assertNotTombstoned(sectionId, studentId, tx)
        }

        // Who may join: the right program, and the subject once a term. Under both locks, so two
        // requests for two sections of one subject cannot both pass.
        const student = await tx.user.findUnique({ where: { id: studentId }, select: { id: true, program: true } })
        const target = await tx.section.findUnique({
          where: { id: sectionId },
          select: { id: true, subjectId: true, semester: true, course: true, section: true },
        })
        if (!student || !target) throw new NotFoundException('Student or section not found')
        await assertEligibleForSection(tx, student, target, {
          allowDifferentProgram: options.allowDifferentProgram,
          audience: options.audience ?? 'student',
        })

        const enrollment = await tx.enrollment.create({ data: { studentId, sectionId } })
        await tx.section.update({
          where: { id: sectionId },
          data: { studentCount: { increment: 1 } },
        })
        return enrollment
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Already enrolled in this section')
      }
      throw error
    }
  }

  private presentSection(section: SectionWithIncludes, includeEnrollmentCode = true, includeTeacherContact = false) {
    return {
      id: section.id,
      subjectId: section.subjectId,
      ...(section.subject?.archivedAt ? { subjectArchivedAt: section.subject.archivedAt } : {}),
      section: section.section,
      course: section.course ?? undefined,
      room: section.room,
      ...(section.roomId ? { roomId: section.roomId } : {}),
      schedule: section.schedule,
      semester: section.semester,
      teacherId: section.teacherId,
      teacherName: section.teacher.fullName,
      // Administrative inspector only: who teaches this section, with contact
      // details. Teachers/students never receive another account's email.
      ...(includeTeacherContact
        ? { teacherEmail: section.teacher.email ?? undefined, teacherDepartment: section.teacher.department }
        : {}),
      ...(includeEnrollmentCode
        ? {
            enrollmentCode: section.enrollmentCode ?? undefined,
            enrollmentCodeExpiry: section.enrollmentCodeExpiry ?? undefined,
          }
        : {}),
      studentCount: section.studentCount,
      createdAt: section.createdAt,
      updatedAt: section.updatedAt,
    }
  }

  /**
   * A weekly schedule must describe real classes: each meeting ends after it starts and lasts as long as a
   * class may (the same 15 minutes to 12 hours every session obeys), and two meetings never overlap on the
   * same day, which also refuses the same meeting listed twice.
   */
  private assertScheduleRanges(schedule: Array<{ day?: string; startTime?: string; endTime?: string }>) {
    if (schedule.some((item) => !item.startTime || !item.endTime || item.endTime <= item.startTime)) {
      throw new BadRequestException('Every schedule endTime must be after startTime')
    }
    for (const item of schedule) {
      const issue = sessionTimeIssue(item.startTime as string, item.endTime as string)
      if (issue) throw new BadRequestException(`${item.day ?? 'A'} meeting: ${issue}`)
    }
    for (let first = 0; first < schedule.length; first++) {
      for (let second = first + 1; second < schedule.length; second++) {
        const left = schedule[first]!
        const right = schedule[second]!
        if (left.day !== right.day) continue
        if (
          (left.startTime as string) < (right.endTime as string) &&
          (right.startTime as string) < (left.endTime as string)
        ) {
          throw new BadRequestException(
            `${left.day} meetings ${left.startTime}–${left.endTime} and ${right.startTime}–${right.endTime} overlap`,
          )
        }
      }
    }
  }
}
