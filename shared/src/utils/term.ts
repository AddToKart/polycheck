/**
 * School terms. A section's `semester` is free text, so different spellings of the same term
 * (`1st Semester AY 2026-2027`, `First Semester, AY 2026-2027`) must filter and match as one.
 * Mirrored in `polycheck_mobile/lib/src/core/utils/term.dart`.
 */

export type TermPeriod = 'first' | 'second' | 'summer'

export interface Term {
  /** Stable id used in filters and page addresses, such as `2026-1`. */
  key: string
  /** The one spelling shown to people, such as `1st Semester AY 2026-2027`. */
  label: string
}

const PERIOD_ORDER: Record<TermPeriod, number> = { first: 1, second: 2, summer: 3 }
const PERIOD_LABELS: Record<TermPeriod, string> = { first: '1st Semester', second: '2nd Semester', summer: 'Summer' }

function periodOf(text: string): TermPeriod | null {
  if (/\b(summer|midyear|mid-year)\b/.test(text)) return 'summer'
  if (/\b(1st|first)\b/.test(text)) return 'first'
  if (/\b(2nd|second)\b/.test(text)) return 'second'
  return null
}

/** The academic year's first calendar year, from `2026-2027`, `2026–27` or similar. */
function academicYearOf(text: string): number | null {
  const range = /\b(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})\b/.exec(text)
  if (!range) return null
  const start = Number(range[1])
  const end = Number(range[2].length === 2 ? `${range[1].slice(0, 2)}${range[2]}` : range[2])
  return end === start + 1 ? start : null
}

export function buildTerm(year: number, period: TermPeriod): Term {
  return { key: `${year}-${PERIOD_ORDER[period]}`, label: `${PERIOD_LABELS[period]} AY ${year}-${year + 1}` }
}

/**
 * Reads a semester name. A name that does not say both a period and an academic year keeps its
 * own text, so it still filters as itself instead of disappearing.
 */
export function parseTerm(semester: string | null | undefined): Term | null {
  const raw = (semester ?? '').trim().replace(/\s+/g, ' ')
  if (!raw) return null
  const text = raw.toLowerCase()
  const period = periodOf(text)
  const year = academicYearOf(text)
  if (period && year !== null) return buildTerm(year, period)
  return { key: `other:${text}`, label: raw }
}

/** True when the semester name belongs to the term with this key. */
export function isInTerm(semester: string | null | undefined, termKey: string): boolean {
  return parseTerm(semester)?.key === termKey
}

/** The distinct terms among these semester names, newest first; unreadable names come last. */
export function listTerms(semesters: ReadonlyArray<string | null | undefined>): Term[] {
  const terms = new Map<string, Term>()
  for (const semester of semesters) {
    const term = parseTerm(semester)
    if (term && !terms.has(term.key)) terms.set(term.key, term)
  }
  const unreadable = (term: Term) => term.key.startsWith('other:')
  return [...terms.values()].sort((left, right) => {
    if (unreadable(left) !== unreadable(right)) return unreadable(left) ? 1 : -1
    return right.key.localeCompare(left.key)
  })
}

/**
 * The term screens start on: the one the administrator chose, when classes exist in it;
 * otherwise the newest term that has classes.
 */
export function pickCurrentTerm(terms: ReadonlyArray<Term>, chosen?: string | null): Term | null {
  const choice = parseTerm(chosen)
  return (choice && terms.find((term) => term.key === choice.key)) || terms[0] || null
}
