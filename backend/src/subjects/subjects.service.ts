import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common'
import { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { CreateSubjectDto } from './dto/create-subject.dto'
import type { UpdateSubjectDto } from './dto/update-subject.dto'
import type { RequestUser } from '../auth/authenticated-principal'
import { adminSectionWhere, adminSubjectWhere } from '../common/admin-scope'
import { catalogText, NOT_STARTED_SESSION } from '../common/catalog'
import { NotificationsService } from '../notifications/notifications.service'

/** Institution-scope super admin predicate (same gate as institution settings). */
function isCatalogAdmin(user: RequestUser): boolean {
  return user.role === 'super_admin' && user.scope === 'institution'
}

@Injectable()
export class SubjectsService {
  private readonly logger = new Logger(SubjectsService.name)

  constructor(
    private prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async findAll(user: RequestUser, archived = false) {
    // Archived subjects are only listed for the staff who can restore or export them.
    if (archived && user.role === 'student') return []
    return this.prisma.subject.findMany({
      where: this.archiveScope(this.subjectScope(user), archived),
      orderBy: archived ? { archivedAt: 'desc' } : { code: 'asc' },
      // The super admin's catalog view flags teacher-created subjects for review.
      ...(user.role === 'super_admin' ? { include: { createdBy: { select: { id: true, fullName: true } } } } : {}),
    })
  }

  async findOne(id: string, user: RequestUser) {
    // The catalog itself exposes id/name/code/description to every teacher,
    // and the section include below is scoped to their own sections, so a
    // teacher may open any active subject — the adopt flow depends on it
    // (picking a predefined catalog subject used to 404 here). Students keep
    // the enrollment scope; admins keep the department scope.
    const scope =
      user.role === 'super_admin'
        ? adminSubjectWhere(user)
        : user.role === 'teacher'
          ? undefined
          : { sections: { some: { enrollments: { some: { studentId: user.id } } } } }
    const subject = await this.prisma.subject.findFirst({
      where: { id, ...(scope ?? {}) },
      include: {
        sections: {
          where: this.sectionScope(user),
          include: {
            teacher: { select: { id: true, fullName: true, email: true } },
            _count: { select: { enrollments: true } },
          },
          orderBy: { section: 'asc' },
        },
      },
    })
    if (!subject || (user.role === 'student' && subject.archivedAt)) {
      throw new NotFoundException('Subject not found')
    }
    if (user.role === 'student') {
      return {
        ...subject,
        sections: subject.sections.map(
          ({ enrollmentCode: _code, enrollmentCodeExpiry: _expiry, ...section }) => section,
        ),
      }
    }
    return subject
  }

  /**
   * The institution subject catalog ("data bank"): every active subject with
   * no section data attached. Teachers browse this to adopt a subject for
   * their own class; section isolation is preserved because no sections ride
   * along.
   */
  async catalog(user: RequestUser, q?: string) {
    const term = q?.trim()
    const andClauses: Prisma.SubjectWhereInput[] = []
    // The admin scope fragment must survive alongside a search term (spreading
    // two `OR` keys would drop the scope).
    if (user.role === 'super_admin') {
      const scoped = adminSubjectWhere(user)
      if (scoped) andClauses.push(scoped)
    }
    if (term) {
      andClauses.push({
        OR: [{ name: { contains: term, mode: 'insensitive' } }, { code: { contains: term, mode: 'insensitive' } }],
      })
    }
    return this.prisma.subject.findMany({
      where: {
        archivedAt: null,
        AND: andClauses,
      },
      orderBy: { code: 'asc' },
      select: {
        id: true,
        name: true,
        code: true,
        description: true,
        createdAt: true,
        updatedAt: true,
      },
    })
  }

  async create(dto: CreateSubjectDto, user: RequestUser) {
    if (user.role !== 'teacher' && !isCatalogAdmin(user)) {
      throw new ForbiddenException('Only teachers and the institution super admin can create subjects')
    }
    const data = { ...dto, name: catalogText(dto.name), code: catalogText(dto.code) }
    await this.assertCodeFree(data.code)
    try {
      const subject = await this.prisma.subject.create({ data: { ...data, createdById: user.id } })
      // D-A: a subject a teacher created outside the catalog is flagged for
      // the super admin's review (audit + notification), never blocked.
      if (user.role === 'teacher') await this.flagForAdminReview(subject, user)
      return subject
    } catch (error) {
      // Subject codes are institution-wide and unique; a duplicate is a
      // client-fixable conflict, not a 500.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A subject with this code already exists')
      }
      throw error
    }
  }

  private async flagForAdminReview(subject: { id: string; code: string; name: string }, user: RequestUser) {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          actorRole: user.role,
          action: 'subject.created_by_teacher',
          entityType: 'subject',
          entityId: subject.id,
          metadata: { code: subject.code, name: subject.name },
        },
      })
    } catch (error) {
      this.logger.error(`Could not audit the teacher-created subject ${subject.id}: ${errorText(error)}`)
    }
    const admins = await this.prisma.user.findMany({
      where: { role: 'super_admin', scope: 'institution', isActive: true },
      select: { id: true },
    })
    const actor = await this.prisma.user.findUnique({ where: { id: user.id }, select: { fullName: true } })
    for (const admin of admins) {
      await this.notifications?.notify(admin.id, {
        type: 'subject_flagged',
        title: 'New subject awaiting review',
        body: `${actor?.fullName ?? user.email ?? 'A teacher'} created subject ${subject.code} — ${subject.name}. Review it in the subject catalog.`,
        link: '/faculty/subjects',
      })
    }
  }

  async update(id: string, dto: UpdateSubjectDto, user: RequestUser) {
    const subject = await this.prisma.subject.findUnique({
      where: { id },
      select: { createdById: true, name: true, code: true },
    })
    if (!subject) throw new NotFoundException('Subject not found')
    if (subject.createdById !== user.id && !isCatalogAdmin(user)) {
      throw new ForbiddenException('You can only update subjects you created')
    }
    // Once other professors teach it, its name and code are on their classes and forms too.
    if (!isCatalogAdmin(user)) {
      const others = await this.prisma.section.count({ where: { subjectId: id, teacherId: { not: user.id } } })
      if (others > 0) {
        throw new ConflictException({
          message: 'Other professors teach this subject, so only an administrator can change it.',
          code: 'subject_shared',
        })
      }
    }
    // A null field means "unchanged"; the database would refuse it as a value.
    const data: Prisma.SubjectUpdateInput & { name?: string; code?: string } = {
      ...(dto.name != null ? { name: catalogText(dto.name) } : {}),
      ...(dto.code != null ? { code: catalogText(dto.code) } : {}),
      ...(dto.description != null ? { description: dto.description } : {}),
    }
    // Only a different code is checked, so an older look-alike pair can still be renamed apart.
    if (data.code !== undefined && data.code.toLowerCase() !== subject.code?.toLowerCase()) {
      await this.assertCodeFree(data.code, id)
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const saved = await tx.subject.update({ where: { id }, data })
        if (data.name !== undefined && data.name !== subject.name) {
          await tx.session.updateMany({
            where: { section: { subjectId: id }, ...NOT_STARTED_SESSION },
            data: { subjectName: data.name },
          })
        }
        return saved
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A subject with this code already exists')
      }
      throw error
    }
  }

  async remove(id: string, user: RequestUser) {
    const subject = await this.prisma.subject.findUnique({
      where: { id },
      select: { createdById: true, _count: { select: { sections: true } } },
    })
    if (!subject) throw new NotFoundException('Subject not found')
    if (subject.createdById !== user.id && !isCatalogAdmin(user)) {
      throw new ForbiddenException('You can only delete subjects you created')
    }
    if (subject._count.sections > 0) {
      throw new ConflictException('Delete or reassign the subject sections first')
    }
    try {
      await this.prisma.subject.delete({ where: { id } })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new ConflictException('Delete or reassign the subject sections first')
      }
      throw error
    }
    return { message: 'Subject deleted' }
  }

  /** Codes are unique among active subjects, whatever their capitals. The database index only matches exactly. */
  private async assertCodeFree(code: string, excludeId?: string) {
    const clash = await this.prisma.subject.findFirst({
      where: {
        archivedAt: null,
        code: { equals: code, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { code: true, name: true },
    })
    if (clash) throw new ConflictException(`A subject with this code already exists: ${clash.code} (${clash.name})`)
  }

  private archiveScope(scope: Prisma.SubjectWhereInput | undefined, archived: boolean): Prisma.SubjectWhereInput {
    const state: Prisma.SubjectWhereInput = { archivedAt: archived ? { not: null } : null }
    return scope ? { AND: [scope, state] } : state
  }

  private subjectScope(user: RequestUser) {
    if (user.role === 'super_admin') {
      return adminSubjectWhere(user)
    }
    if (user.role === 'teacher') {
      return {
        OR: [{ createdById: user.id }, { sections: { some: { teacherId: user.id } } }],
      }
    }
    return { sections: { some: { enrollments: { some: { studentId: user.id } } } } }
  }

  /**
   * Scope for the subject's included sections.
   *
   * A department-scoped super admin must not learn about another department's
   * sections — nor read their teachers' emails — through a subject they can
   * legitimately open (a subject may be shared across departments). Institution
   * admins stay unscoped; teachers and students keep their own filters, so this
   * only widens the pre-existing `where` shape for the non-admin branches.
   */
  private sectionScope(user: RequestUser): Prisma.SectionWhereInput | undefined {
    if (user.role === 'super_admin') {
      // `undefined` for an institution admin keeps every section (including
      // legacy rows whose teacher has no department).
      const scoped = adminSectionWhere(user)
      return Object.keys(scoped).length > 0 ? scoped : undefined
    }
    if (user.role === 'teacher') return { teacherId: user.id }
    return { enrollments: { some: { studentId: user.id } } }
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
