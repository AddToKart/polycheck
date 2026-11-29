/** Recognises what a column heading, or a cell, in a teacher's own sheet is. Pure, shared by every reader. */

export type IdentityHeading = 'studentNumber' | 'name' | 'lastName' | 'firstName' | 'middleName' | 'email' | null

const canonical = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')

export function identityHeading(heading: string): IdentityHeading {
  const text = canonical(heading)
  if (!text) return null
  if (/^(pup)?(student|stud)(number|no|num|id)(no|number)?$/.test(text) || text === 'sn' || text === 'idnumber') {
    return 'studentNumber'
  }
  if (text.includes('email')) return 'email'
  if (/^(last|family)name$/.test(text) || text === 'surname' || text === 'lastname') return 'lastName'
  if (/^(first|given)name$/.test(text)) return 'firstName'
  if (/^(middle)(name|initial)$/.test(text) || text === 'mi') return 'middleName'
  if (
    /^(student)?s?(full|complete)?name(s)?(of(the)?student(s)?)?$/.test(text) ||
    /^nameofstudents?$/.test(text) ||
    /^(surname|lastname)firstname(mi|middlename|middleinitial)?$/.test(text) ||
    text === 'students' ||
    text === 'student'
  ) {
    return 'name'
  }
  return null
}

/** Columns that are never attendance, whatever they hold. */
export function isIgnoredHeading(heading: string): boolean {
  const text = heading.trim().toLowerCase()
  if (text === '#' || text === 'no' || text === 'no.' || text === 'item') return true
  return /^(remarks?|rate|%|percent(age)?|grade|gpa|program|course|year( level)?|yr\.?( ?& ?sec(tion)?)?|section|sex|gender|signature|contact.*|address|age|rating|standing|status|units?)$/.test(
    text,
  )
}

export function isRowNumberHeading(heading: string): boolean {
  return /^(#|no\.?|item(\s*no\.?)?)$/i.test(heading.trim())
}

/** Headings such as "Total P", "No. of Absences" or "Present". */
export function totalHeading(heading: string): 'present' | 'late' | 'absent' | 'excused' | 'incomplete' | null {
  const text = canonical(heading)
  const match = text.match(
    /^(?:total|no|noof|numberof|countof)?(?:of)?(present|presents|late|lates|tardy|tardies|absent|absents|absences|excused|incomplete|p|l|a|e|i)(?:total|count)?$/,
  )
  if (!match) return null
  const bare = match[0] === match[1]
  // A lone letter is a symbol, not a totals column, unless the heading says "total" or "no. of".
  if (bare && match[1].length === 1) return null
  const word = match[1]
  if (word.startsWith('p')) return 'present'
  if (word.startsWith('l') || word.startsWith('t')) return 'late'
  if (word.startsWith('a')) return 'absent'
  if (word.startsWith('e')) return 'excused'
  return 'incomplete'
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  const valid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  return valid ? date.toISOString().slice(0, 10) : null
}

/** A year-less date belongs to the most recent year that does not put it in the future. */
function inferYear(month: number, day: number, today: string): string | null {
  const year = Number(today.slice(0, 4))
  const thisYear = isoDate(year, month, day)
  if (thisYear && thisYear <= today) return thisYear
  return isoDate(year - 1, month, day)
}

const fullYear = (value: string) => (value.length === 2 ? 2000 + Number(value) : Number(value))

/**
 * The date a heading names, or null. Numeric dates are read month first, as written locally. The teacher
 * confirms every date before saving, so this is only ever a suggestion.
 */
export function headingDate(heading: string, today: string): string | null {
  const text = heading.trim().toLowerCase()
  let match = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/)
  if (match) return isoDate(Number(match[1]), Number(match[2]), Number(match[3]))
  match = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/)
  if (match) {
    return match[3]
      ? isoDate(fullYear(match[3]), Number(match[1]), Number(match[2]))
      : inferYear(Number(match[1]), Number(match[2]), today)
  }
  const month = MONTHS.join('|')
  match = text.match(new RegExp(`\\b(${month})[a-z]*\\.?[\\s-]*(\\d{1,2})(?:st|nd|rd|th)?(?:[,\\s-]+(\\d{4}))?\\b`))
  if (match) {
    const index = MONTHS.indexOf(match[1]) + 1
    return match[3] ? isoDate(Number(match[3]), index, Number(match[2])) : inferYear(index, Number(match[2]), today)
  }
  match = text.match(new RegExp(`\\b(\\d{1,2})[\\s-]*(${month})[a-z]*\\.?(?:[,\\s-]+(\\d{4}|\\d{2}))?\\b`))
  if (match) {
    const index = MONTHS.indexOf(match[2]) + 1
    return match[3] ? isoDate(fullYear(match[3]), index, Number(match[1])) : inferYear(index, Number(match[1]), today)
  }
  return null
}

/** "W3", "Wk 3" or "Week 3" gives 3. */
export function headingWeek(heading: string): number | null {
  const match = heading.trim().match(/^(?:w|wk|week)\s*\.?\s*#?\s*(\d{1,2})$/i)
  const week = match ? Number(match[1]) : 0
  return week >= 1 && week <= 30 ? week : null
}

export function looksLikeMeetingHeading(heading: string): boolean {
  return headingWeek(heading) !== null || headingDate(heading, '2100-01-01') !== null
}

const MARK_WORDS = new Set([
  'p',
  'pr',
  'present',
  'l',
  'late',
  't',
  'tardy',
  'a',
  'ab',
  'abs',
  'absent',
  'e',
  'ex',
  'exc',
  'excused',
  'i',
  'inc',
  'incomplete',
  'n/a',
  'na',
])
const MARK_SIGNS = /^[✓✔✗✘xX/\\|*+\-–—•●○01?]$/

/** Whether a cell holds something a teacher would write as attendance. */
export function isMarkLike(value: string): boolean {
  const text = value.trim()
  if (!text) return false
  if (MARK_SIGNS.test(text)) return true
  return text
    .split('/')
    .map((part) => part.trim().replace(/\.$/, '').toLowerCase())
    .every((part) => MARK_WORDS.has(part) || (part.length === 1 && MARK_SIGNS.test(part)))
}
