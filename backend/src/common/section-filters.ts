import { campusCourseByCode, listTerms, parseTerm, pickCurrentTerm } from '@polycheck/shared'
import type { FacetOption, ListFacets, SectionScopeFilter } from '@polycheck/shared'
import type { Prisma } from '../prisma/client'
import type { PrismaService } from '../prisma/prisma.service'

/** The setting an administrator may use to choose the current term. */
export const CURRENT_TERM_SETTING = 'current_term'

/** What a list needs to know about each section in the viewer's scope. */
export const filterableSectionSelect = {
  id: true,
  section: true,
  course: true,
  semester: true,
  subjectId: true,
  teacherId: true,
  subject: { select: { name: true, code: true } },
  teacher: { select: { fullName: true } },
} satisfies Prisma.SectionSelect

export type FilterableSection = Prisma.SectionGetPayload<{ select: typeof filterableSectionSelect }>

/**
 * The semester spellings that make up the chosen term within a scope, or null when the choice
 * covers every term. `current` follows the same rule as the lists.
 */
export async function semestersForTerm(
  prisma: PrismaService,
  choice: string | undefined,
  scope: Prisma.SectionWhereInput,
): Promise<{ appliedTerm: string | null; semesters: string[] | null }> {
  if (!choice || choice === 'all') return { appliedTerm: null, semesters: null }
  const rows = await prisma.section.findMany({ where: scope, select: { semester: true }, distinct: ['semester'] })
  const names = rows.map((row) => row.semester)
  const key = choice === 'current' ? pickCurrentTerm(listTerms(names), await readChosenTerm(prisma))?.key : choice
  if (!key) return { appliedTerm: null, semesters: null }
  return { appliedTerm: key, semesters: names.filter((name) => parseTerm(name)?.key === key) }
}

export async function readChosenTerm(prisma: PrismaService): Promise<string | null> {
  const setting = await prisma.institutionSetting.findUnique({
    where: { key: CURRENT_TERM_SETTING },
    select: { value: true },
  })
  return setting?.value || null
}

const byLabel = (left: FacetOption, right: FacetOption) =>
  left.label.localeCompare(right.label, undefined, { numeric: true })

function distinct(options: FacetOption[]): FacetOption[] {
  return [...new Map(options.map((option) => [option.value, option])).values()].sort(byLabel)
}

const sectionName = (section: FilterableSection) =>
  [section.course, section.section].filter(Boolean).join(' ') || section.section

/** The filter choices that exist among the sections this account may see. */
export function buildFacets(sections: FilterableSection[], chosenTerm: string | null): ListFacets {
  const terms = listTerms(sections.map((section) => section.semester))
  return {
    terms,
    currentTermKey: pickCurrentTerm(terms, chosenTerm)?.key ?? null,
    courses: distinct(
      sections.flatMap((section) =>
        section.course
          ? [{ value: section.course, label: campusCourseByCode(section.course)?.code ?? section.course }]
          : [],
      ),
    ),
    subjects: distinct(
      sections.map((section) => ({
        value: section.subjectId,
        label: `${section.subject.code} · ${section.subject.name}`,
      })),
    ),
    sections: sections
      .map((section) => ({
        value: section.id,
        label: `${sectionName(section)} · ${section.subject.code}`,
        termKey: parseTerm(section.semester)?.key ?? '',
        course: section.course ?? '',
        subjectId: section.subjectId,
        professorId: section.teacherId,
      }))
      .sort(byLabel),
    professors: distinct(sections.map((section) => ({ value: section.teacherId, label: section.teacher.fullName }))),
  }
}

/**
 * Narrows the viewer's sections. Choosing one section always shows it, even when it belongs to an
 * earlier term than the one the screen starts on, so a link to a section never comes up empty.
 */
export function narrowSections(
  sections: FilterableSection[],
  filter: SectionScopeFilter,
  facets: ListFacets,
): { sections: FilterableSection[]; appliedTerm: string | null } {
  const requested = filter.term === 'current' ? facets.currentTermKey : filter.term
  const followsDefault = filter.term === 'current' && Boolean(filter.sectionId)
  const appliedTerm = requested && requested !== 'all' && !followsDefault ? requested : null
  const course = filter.course?.trim().toLowerCase()
  return {
    appliedTerm,
    sections: sections.filter(
      (section) =>
        (!appliedTerm || parseTerm(section.semester)?.key === appliedTerm) &&
        (!course || (section.course ?? '').toLowerCase() === course) &&
        (!filter.subjectId || section.subjectId === filter.subjectId) &&
        (!filter.sectionId || section.id === filter.sectionId) &&
        (!filter.professorId || section.teacherId === filter.professorId),
    ),
  }
}

export function pageOf<T>(items: T[], page = 1, pageSize = 20) {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const current = Math.min(Math.max(1, page), totalPages)
  return {
    items: items.slice((current - 1) * pageSize, current * pageSize),
    page: current,
    pageSize,
    totalPages,
    total: items.length,
  }
}
