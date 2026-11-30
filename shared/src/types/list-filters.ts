/**
 * Server-side list filtering (plan/admin-schedule-flow-plan.md, section 6). Lists with a maximum
 * must be searched, filtered, sorted, counted and paged by the server, or older matches are lost.
 * These page endpoints are new; the older array endpoints stay for installed apps.
 */
import type { Term } from '../utils/term'
import type { AttendanceRecord, DisputeReason, ExcuseReason } from './attendance'
import type { AttendanceStandingStatus } from './standing'
import type { StudentAtRisk } from './at-risk'

/** `current` is the current term, `all` (or nothing) every term, otherwise a term key. */
export type TermChoice = 'current' | 'all' | (string & {})

/** The class filters every list shares. They only narrow what the account may already see. */
export interface SectionScopeFilter {
  term?: TermChoice
  course?: string
  subjectId?: string
  sectionId?: string
  professorId?: string
}

export interface FacetOption {
  value: string
  label: string
}

/** The terms that exist in the viewer's classes, and the one screens start on. */
export interface TermList {
  terms: Term[]
  currentTermKey: string | null
}

/** A section choice, with what is needed to narrow it by the other choices. */
export interface SectionFacet extends FacetOption {
  termKey: string
  course: string
  subjectId: string
  professorId: string
}

/** The choices that exist within the viewer's own scope. */
export interface ListFacets {
  terms: Term[]
  currentTermKey: string | null
  courses: FacetOption[]
  subjects: FacetOption[]
  sections: SectionFacet[]
  professors: FacetOption[]
}

export interface FilteredPage<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  /** Counts per status tab, with every other filter applied. */
  statusCounts: Record<string, number>
  /** The term actually used: a term key, or null when every term is included. */
  appliedTerm: string | null
  facets: ListFacets
}

export interface PageQuery {
  q?: string
  page?: number
  pageSize?: number
}

export type AtRiskSort = 'risk' | 'name' | 'rate'

export interface AtRiskPageQuery extends SectionScopeFilter, PageQuery {
  status?: AttendanceStandingStatus
  sort?: AtRiskSort
}

export type AtRiskPage = FilteredPage<StudentAtRisk>

export type ReviewState = 'pending' | 'resolved'
export type ReviewSort = 'newest' | 'oldest' | 'student'

interface ReviewQuery extends SectionScopeFilter, PageQuery {
  state?: ReviewState
  from?: string
  to?: string
  sort?: ReviewSort
}

export interface DisputePageQuery extends ReviewQuery {
  reason?: DisputeReason
}

export interface ExcusePageQuery extends ReviewQuery {
  reason?: ExcuseReason
  evidence?: 'with' | 'without'
}

export type DisputePage = FilteredPage<AttendanceRecord>
export type ExcusePage = FilteredPage<AttendanceRecord>
