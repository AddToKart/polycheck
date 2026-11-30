import { BadRequestException, Injectable } from '@nestjs/common'
import { auditCategory, type AuditOutcome } from '@polycheck/shared'
import type { RequestUser } from '../auth/authenticated-principal'
import { adminUserWhere } from '../common/admin-scope'
import { parseIsoDate } from '../common/utils/iso-date'
import type { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import type { AuditLogQueryDto } from './audit-logs.controller'
import { describeEntry, lookupNames, targetsOf } from './audit-describe'
import { isRequestAction, quietWhere, ruleFor, rulesWhere } from './audit-rules'

const MAX_AUDIT_RANGE_DAYS = 366

@Injectable()
export class AuditLogsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: RequestUser, query: AuditLogQueryDto) {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 25
    const matching = await this.buildWhere(user, query)
    const only = (levels: Array<'critical' | 'review'>): Prisma.AuditLogWhereInput => ({
      AND: [matching, rulesWhere(levels)],
    })
    const where = query.highlight
      ? only(query.highlight === 'critical' ? ['critical'] : ['critical', 'review'])
      : matching
    const [items, total, critical, review] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.count({ where: only(['critical']) }),
      this.prisma.auditLog.count({ where: only(['review']) }),
    ])
    const actorIds = [...new Set(items.map((item) => item.actorId))]
    const actors = await this.prisma.user.findMany({
      where: { id: { in: actorIds } },
      select: { id: true, fullName: true },
    })
    const actorNames = new Map(actors.map((actor) => [actor.id, actor.fullName]))

    const entries = items.map((item) => {
      const metadata = this.metadata(item.metadata)
      const subject = { action: item.action, entityType: item.entityType, entityId: item.entityId, metadata }
      return { item, metadata, subject, targets: targetsOf(subject) }
    })
    const names = await lookupNames(
      this.prisma,
      entries.map((entry) => entry.targets),
    )

    return {
      items: entries.map(({ item, metadata, subject, targets }) => {
        const outcome = this.outcomeOf(item.action, metadata.outcome)
        const rule = ruleFor({ action: item.action, outcome, metadata })
        return {
          id: item.id,
          actorId: item.actorId,
          actorName: actorNames.get(item.actorId) ?? (item.actorId === 'system' ? 'PolyCheck' : 'Unknown account'),
          actorRole: item.actorRole,
          action: item.action,
          entityType: item.entityType,
          entityId: item.entityId ?? undefined,
          outcome,
          ipAddress: typeof metadata.ip === 'string' ? metadata.ip : undefined,
          createdAt: item.createdAt.toISOString(),
          ...describeEntry(subject, targets, names),
          severity: rule?.level ?? ('normal' as const),
          flag: rule?.flag,
        }
      }),
      attention: { critical, review },
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    }
  }

  private async buildWhere(user: RequestUser, query: AuditLogQueryDto): Promise<Prisma.AuditLogWhereInput> {
    const createdAt = this.dateRange(query.startDate, query.endDate)
    const accessibleUsers = adminUserWhere(user)
    const scopedActors = accessibleUsers
      ? await this.prisma.user.findMany({ where: accessibleUsers, select: { id: true } })
      : null
    const search = query.search?.trim()
    const matchingActors = search
      ? await this.prisma.user.findMany({
          where: {
            ...(accessibleUsers ?? {}),
            fullName: { contains: search, mode: 'insensitive' },
          },
          select: { id: true },
        })
      : []

    const category = auditCategory(query.category)
    const result: Prisma.AuditLogWhereInput | null = !query.outcome
      ? null
      : query.outcome === 'succeeded'
        ? // A named entry is saved only once the thing has happened.
          { OR: [{ metadata: { path: ['outcome'], equals: 'succeeded' } }, { NOT: { action: { contains: ' ' } } }] }
        : { metadata: { path: ['outcome'], equals: query.outcome } }
    // In `AND` so none of these can replace the search's `OR`.
    const and: Prisma.AuditLogWhereInput[] = [
      ...(category ? [{ OR: category.patterns.map((pattern) => ({ action: { contains: pattern } })) }] : []),
      ...(result ? [result] : []),
      // Naming an action asks for exactly those entries.
      ...(query.action ? [] : quietWhere(query.includeRoutine === 'true')),
    ]

    return {
      ...(scopedActors ? { actorId: { in: scopedActors.map((actor) => actor.id) } } : {}),
      ...(query.actorRole ? { actorRole: query.actorRole } : {}),
      ...(and.length > 0 ? { AND: and } : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(query.action ? { action: { contains: query.action.trim(), mode: 'insensitive' } } : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: 'insensitive' } },
              { entityType: { contains: search, mode: 'insensitive' } },
              { entityId: { contains: search, mode: 'insensitive' } },
              { actorId: { in: matchingActors.map((actor) => actor.id) } },
            ],
          }
        : {}),
    }
  }

  private dateRange(startDate?: string, endDate?: string): Prisma.DateTimeFilter | undefined {
    if (!startDate && !endDate) return undefined
    const start = startDate ? parseIsoDate(startDate) : undefined
    const end = endDate ? parseIsoDate(endDate) : undefined
    if ((startDate && !start) || (endDate && !end)) {
      throw new BadRequestException('Dates must use a real YYYY-MM-DD calendar date')
    }
    if (start && end && end < start) throw new BadRequestException('endDate must be on or after startDate')
    if (start && end && end.getTime() - start.getTime() > MAX_AUDIT_RANGE_DAYS * 86_400_000) {
      throw new BadRequestException(`Audit date ranges are limited to ${MAX_AUDIT_RANGE_DAYS} days`)
    }
    const exclusiveEnd = end ? new Date(end) : undefined
    exclusiveEnd?.setUTCDate(exclusiveEnd.getUTCDate() + 1)
    return {
      ...(start ? { gte: start } : {}),
      ...(exclusiveEnd ? { lt: exclusiveEnd } : {}),
    }
  }

  /** A request entry without a result never finished; a named entry records something that happened. */
  private outcomeOf(action: string, saved: unknown): AuditOutcome {
    if (saved === 'succeeded' || saved === 'failed') return saved
    return isRequestAction(action) ? 'initiated' : 'succeeded'
  }

  private metadata(value: Prisma.JsonValue | null): Record<string, unknown> {
    if (!value || Array.isArray(value) || typeof value !== 'object') return {}
    return value
  }
}
