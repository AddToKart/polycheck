import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common'
import { IN_ACTIVE_SUBJECT } from '../common/active-subject'
import { PrismaService } from '../prisma/prisma.service'
import type { RequestUser } from '../auth/authenticated-principal'
import type { AttendanceRecord, AttendanceStatus, Prisma } from '../prisma/client'
import { adminRecordWhere, adminSectionWhere } from '../common/admin-scope'
import { reviewPage, type ReviewPageFilter } from '../common/review-page'
import { NotificationsService } from '../notifications/notifications.service'
import { assertWithinRequestWindow } from '../common/request-window'

interface SubmitDisputeInput {
  recordId: string
  reason: string
  description: string
}

interface DisputeSummary {
  sectionId?: string
  sessionId?: string
  status: 'pending' | 'resolved' | 'all'
  search?: string
}

@Injectable()
export class DisputesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async findAll(
    user: RequestUser,
    sessionId?: string,
    status: 'pending' | 'resolved' | 'all' = 'pending',
    search?: string,
  ) {
    const where: Prisma.AttendanceRecordWhereInput = {
      ...(sessionId ? { sessionId } : { section: IN_ACTIVE_SUBJECT }),
      ...(user.role === 'student'
        ? { studentId: user.id }
        : user.role === 'teacher'
          ? { session: { teacherId: user.id } }
          : adminRecordWhere(user)),
    }
    if (status === 'pending') {
      where.status = 'disputed'
      where.disputeResolved = false
    }
    if (status === 'resolved') where.disputeResolved = true
    if (status === 'all') where.OR = [{ status: 'disputed' }, { disputeResolved: true }]
    if (search) where.studentName = { contains: search, mode: 'insensitive' }
    const records = await this.prisma.attendanceRecord.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: 200,
    })
    return records.map((record) => this.present(record))
  }

  /** The dispute queue for professors and administrators, filtered and paged by the server. */
  page(user: RequestUser, query: ReviewPageFilter & { reason?: string }) {
    if (user.role === 'student') throw new ForbiddenException('The dispute queue is for professors and administrators')
    return reviewPage(this.prisma, query, {
      sectionScope: {
        ...(user.role === 'teacher' ? { teacherId: user.id } : adminSectionWhere(user)),
        ...IN_ACTIVE_SUBJECT,
      },
      recordScope: user.role === 'teacher' ? { session: { teacherId: user.id } } : adminRecordWhere(user),
      states: {
        pending: { status: 'disputed', disputeResolved: false },
        resolved: { disputeResolved: true },
      },
      extra: query.reason ? [{ disputeReason: query.reason }] : [],
      present: (record: AttendanceRecord) => this.present(record),
    })
  }

  async submit(user: RequestUser, dto: SubmitDisputeInput) {
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id: dto.recordId },
      include: { session: { select: { teacherId: true, subjectName: true, date: true } } },
    })
    if (!record) throw new NotFoundException('Attendance record not found')
    if (record.studentId !== user.id) throw new ForbiddenException('You can only dispute your own attendance')
    if (record.status === 'pending') throw new BadRequestException('Pending attendance cannot be disputed')
    await assertWithinRequestWindow(this.prisma, record.session.date, 'dispute')
    if (record.status === 'disputed' && !record.disputeResolved) {
      throw new ConflictException('This attendance record already has an unresolved dispute')
    }
    const updated = this.present(
      await this.prisma.attendanceRecord.update({
        where: { id: dto.recordId },
        data: {
          status: 'disputed',
          // Keep what the student had before the dispute so a rejection can
          // restore it (a `disputed` value is not restorable; keep the earlier one).
          disputePreviousStatus: record.status === 'disputed' ? record.disputePreviousStatus : record.status,
          disputeReason: dto.reason,
          disputeDescription: dto.description.trim(),
          disputeResolved: false,
        },
      }),
    )
    await this.notifications?.notify(record.session.teacherId, {
      type: 'dispute_filed',
      title: 'New attendance dispute',
      body: `${record.studentName} filed a dispute for ${record.session.subjectName} on ${record.session.date}.`,
      link: '/faculty/disputes',
    })
    return updated
  }

  async resolve(
    user: RequestUser,
    id: string,
    resolution: 'accept' | 'reject' | 'override',
    newStatus?: AttendanceStatus,
  ) {
    if (user.role !== 'teacher') {
      throw new ForbiddenException('Only teachers can resolve attendance disputes')
    }
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id },
      include: {
        session: { select: { teacherId: true, section: { select: { teacher: { select: { department: true } } } } } },
      },
    })
    if (!record) throw new NotFoundException('Attendance record not found')
    if (user.role === 'teacher' && record.session.teacherId !== user.id)
      throw new ForbiddenException('You can only resolve your own session disputes')
    // Only a dispute that is still open can be resolved. Without this, "override" worked as an unlogged way to
    // rewrite any attendance mark, and a decided dispute could be decided again.
    if (record.status !== 'disputed' || record.disputeResolved) {
      throw new ConflictException({
        message: 'This record has no open dispute to resolve.',
        code: 'dispute_not_open',
      })
    }
    const status: AttendanceStatus | undefined =
      resolution === 'accept'
        ? 'present'
        : resolution === 'reject'
          ? // Restore the status the student had before filing; legacy rows
            // without a stamped value keep the old `absent` outcome.
            (record.disputePreviousStatus ?? 'absent')
          : newStatus
    if (!status) throw new ForbiddenException('An override status is required')
    if (status === 'pending' || status === 'disputed') {
      throw new ForbiddenException('Cannot override status to pending or disputed')
    }
    const updated = await this.prisma.attendanceRecord.update({
      where: { id },
      data: { status, disputeResolved: true, manuallySet: resolution === 'override' },
    })
    await this.notifications?.notify(record.studentId, {
      type: 'dispute_resolved',
      title: 'Dispute resolved',
      body: `Your attendance dispute has been resolved as ${status}.`,
      link: '/student/dashboard',
    })
    return this.present(updated)
  }

  private present(record: AttendanceRecord) {
    return { ...record, coordinates: { latitude: record.latitude, longitude: record.longitude } }
  }
}

export type { SubmitDisputeInput, DisputeSummary }
