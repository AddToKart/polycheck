/**
 * Pure rules behind the shared list filters: date choices, which choices fit together, and the
 * labels of the filters in use. The same rules are in the app (`core/widgets/list_controls.dart`).
 */
import type { ListFacets, SectionFacet, SectionScopeFilter, Term } from '@polycheck/shared'
import { formatCampusDate, formatDisplayDate, parseTerm } from '@polycheck/shared/utils'

export interface Option {
  value: string
  label: string
}

export interface SelectFilter {
  kind: 'select'
  id: string
  label: string
  value: string
  options: Option[]
  /** The label of the empty choice, such as "All sections". Omit when the options include it. */
  allLabel?: string
  onChange: (value: string) => void
  /** Main filters sit in the filter row; the rest open under "More filters". */
  main?: boolean
}

export interface DateFilterDefinition {
  kind: 'date'
  id: string
  label: string
  from: string
  to: string
  onChange: (range: { from: string; to: string }) => void
  main?: boolean
}

export type FilterDefinition = SelectFilter | DateFilterDefinition

export interface ActiveFilter {
  key: string
  label: string
  remove: () => void
}

export type DatePreset = '' | 'today' | 'week' | 'month' | 'custom'

export const DATE_PRESETS: Array<{ value: DatePreset; label: string }> = [
  { value: '', label: 'All dates' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'custom', label: 'Custom range' },
]

const isoOf = (date: Date) => date.toISOString().slice(0, 10)

/** The dates a preset covers, counted on the campus calendar. Weeks run Monday to Sunday. */
export function datePresetRange(preset: DatePreset, now = new Date()): { from: string; to: string } {
  const today = formatCampusDate(now)
  if (preset === 'today') return { from: today, to: today }
  const day = new Date(`${today}T00:00:00Z`)
  if (preset === 'week') {
    const monday = new Date(day)
    monday.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
    const sunday = new Date(monday)
    sunday.setUTCDate(monday.getUTCDate() + 6)
    return { from: isoOf(monday), to: isoOf(sunday) }
  }
  if (preset === 'month') {
    return {
      from: isoOf(new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1))),
      to: isoOf(new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0))),
    }
  }
  return { from: '', to: '' }
}

export function datePresetOf(from: string, to: string, now = new Date()): DatePreset {
  if (!from && !to) return ''
  for (const preset of ['today', 'week', 'month'] as const) {
    const range = datePresetRange(preset, now)
    if (range.from === from && range.to === to) return preset
  }
  return 'custom'
}

export function describeDateRange(from: string, to: string, now = new Date()): string {
  const preset = datePresetOf(from, to, now)
  if (preset !== 'custom') return DATE_PRESETS.find((item) => item.value === preset)!.label
  if (from && to) return `${formatDisplayDate(from, { weekday: false })} to ${formatDisplayDate(to, { weekday: false })}`
  return from ? `From ${formatDisplayDate(from, { weekday: false })}` : `Up to ${formatDisplayDate(to, { weekday: false })}`
}

/** The filters in use, as removable labels. */
export function activeFilters(filters: FilterDefinition[]): ActiveFilter[] {
  return filters.flatMap((filter) => {
    if (filter.kind === 'date') {
      if (!filter.from && !filter.to) return []
      return [
        {
          key: filter.id,
          label: `${filter.label}: ${describeDateRange(filter.from, filter.to)}`,
          remove: () => filter.onChange({ from: '', to: '' }),
        },
      ]
    }
    if (!filter.value) return []
    const chosen = filter.options.find((option) => option.value === filter.value)
    return [
      {
        key: filter.id,
        label: `${filter.label}: ${chosen?.label ?? filter.value}`,
        remove: () => filter.onChange(''),
      },
    ]
  })
}

// ── Terms ──

/**
 * The term a screen is showing. An empty choice follows the current term, except when a section
 * was chosen (a link to an earlier section must not come up empty).
 */
export function effectiveTermKey(choice: string, currentTermKey: string | null, sectionId = ''): string | null {
  if (choice === 'all') return null
  if (choice) return choice
  return sectionId ? null : currentTermKey
}

/** The term filter: the current term first (the default), then earlier terms, then all of them. */
export function termOptions(terms: Term[], currentTermKey: string | null): Option[] {
  const current = terms.find((term) => term.key === currentTermKey)
  return [
    { value: '', label: current ? `Current: ${current.label}` : 'All terms' },
    ...terms.filter((term) => term.key !== currentTermKey).map((term) => ({ value: term.key, label: term.label })),
    ...(current ? [{ value: 'all', label: 'All terms' }] : []),
  ]
}

export const sectionInTerm = (semester: string | null | undefined, termKey: string | null) =>
  !termKey || parseTerm(semester)?.key === termKey

/** What the term choice becomes on the server: an empty choice means the current term. */
export const termQuery = (choice: string) => choice || 'current'

/** Section choices that fit the other filters, so a list never offers an impossible pair. */
export function sectionChoices(facets: ListFacets, filter: SectionScopeFilter, termKey: string | null): SectionFacet[] {
  return facets.sections.filter(
    (section) =>
      (!termKey || section.termKey === termKey) &&
      (!filter.course || section.course === filter.course) &&
      (!filter.subjectId || section.subjectId === filter.subjectId) &&
      (!filter.professorId || section.professorId === filter.professorId),
  )
}

export const EMPTY_FACETS: ListFacets = {
  terms: [],
  currentTermKey: null,
  courses: [],
  subjects: [],
  sections: [],
  professors: [],
}
