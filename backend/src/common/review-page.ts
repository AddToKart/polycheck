import type { FilteredPage, ReviewSort, ReviewState, SectionScopeFilter } from '@polycheck/shared'
import type { Prisma } from '../prisma/client'
import type { PrismaService } from '../prisma/prisma.service'
import {
  buildFacets,
  filterableSectionSelect,
  narrowSections,
  readChosenTerm,
  type FilterableSection,
} from './section-filters'

export interface ReviewPageFilter extends SectionScopeFilter {
  state?: ReviewState
  from?: string
  to?: string
  q?: string
  sort?: ReviewSort
  page?: number
  pageSize?: number
}

interface ReviewQueue<Record, Item> {
  /** The sections that feed the filter choices; already limited to the viewer. */
  sectionScope: Prisma.SectionWhereInput
  /** The records this viewer may see in this queue, whatever the filters say. */
  recordScope: Prisma.AttendanceRecordWhereInput
  /** What makes a record pending or resolved in this queue. */
  states: { [state in ReviewState]: Prisma.AttendanceRecordWhereInput }
  /** Filters only this queue has, such as the reason. */
  extra: Prisma.AttendanceRecordWhereInput[]
  include?: Prisma.AttendanceRecordInclude
  present: (record: Record) => Item
}

const ORDER: { [sort in ReviewSort]: Prisma.AttendanceRecordOrderByWithRelationInput[] } = {
  newest: [{ updatedAt: 'desc' }, { id: 'desc' }],
  oldest: [{ updatedAt: 'asc' }, { id: 'asc' }],
  student: [{ studentName: 'asc' }, { updatedAt: 'desc' }, { id: 'desc' }],
}

/**
 * One page of a review queue (disputes or excuses), filtered, sorted and counted by the database,
 * so a match is found however old it is.
 */
export async function reviewPage<Record, Item>(
  prisma: PrismaService,
  filter: ReviewPageFilter,
  queue: ReviewQueue<Record, Item>,
): Promise<FilteredPage<Item>> {
  const [inScope, chosenTerm] = await Promise.all([
    prisma.section.findMany({
      where: queue.sectionScope,
      select: filterableSectionSelect,
      orderBy: [{ subject: { name: 'asc' } }, { section: 'asc' }],
    }) as Promise<FilterableSection[]>,
    readChosenTerm(prisma),
  ])
  const facets = buildFacets(inScope, chosenTerm)
  const { sections, appliedTerm } = narrowSections(inScope, filter, facets)

  const needle = filter.q?.trim()
  const contains = { contains: needle ?? '', mode: 'insensitive' as const }
  const common: Prisma.AttendanceRecordWhereInput[] = [
    queue.recordScope,
    { sectionId: { in: sections.map((section) => section.id) } },
    ...queue.extra,
    ...(filter.from || filter.to
      ? [
          {
            session: {
              date: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) },
            },
          },
        ]
      : []),
    ...(needle
      ? [
          {
            OR: [
              { studentName: contains },
              { student: { studentId: contains } },
              { session: { subjectName: contains } },
            ],
          },
        ]
      : []),
  ]
  const whereFor = (state: ReviewState): Prisma.AttendanceRecordWhereInput => ({
    AND: [...common, queue.states[state]],
  })

  const [pending, resolved] = await Promise.all([
    prisma.attendanceRecord.count({ where: whereFor('pending') }),
    prisma.attendanceRecord.count({ where: whereFor('resolved') }),
  ])
  const state = filter.state ?? 'pending'
  const total = state === 'pending' ? pending : resolved
  const pageSize = filter.pageSize ?? 20
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(Math.max(1, filter.page ?? 1), totalPages)
  const records = await prisma.attendanceRecord.findMany({
    where: whereFor(state),
    orderBy: ORDER[filter.sort ?? 'newest'],
    skip: (page - 1) * pageSize,
    take: pageSize,
    ...(queue.include ? { include: queue.include } : {}),
  })

  return {
    items: (records as unknown as Record[]).map(queue.present),
    total,
    page,
    pageSize,
    totalPages,
    statusCounts: { pending, resolved },
    appliedTerm,
    facets,
  }
}
