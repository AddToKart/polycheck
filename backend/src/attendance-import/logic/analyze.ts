import {
  attendanceImportSymbol,
  normalizeEmail,
  normalizeStudentId,
  type AttendanceImportAnalysis,
  type AttendanceImportLayout,
  type AttendanceImportMark,
  type AttendanceImportSlot,
  type AttendanceImportTable,
} from '@polycheck/shared'
import {
  headingDate,
  headingWeek,
  identityHeading,
  isIgnoredHeading,
  isMarkLike,
  looksLikeMeetingHeading,
  totalHeading,
} from './headings'

/** First guesses about a sheet, for the teacher to correct. Nothing here is saved without their review. */

export interface ScheduleSlot {
  day: string
  startTime: string
  endTime: string
}

export interface AnalyzeContext {
  today: string
  schedule: ScheduleSlot[]
  weekOneDate?: string
  headerRows?: Record<string, number>
  layouts?: Record<string, AttendanceImportLayout>
}

const HEADER_SEARCH_ROWS = 25
const SAMPLE_ROWS = 80
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/**
 * Meaning of a symbol only where teachers agree on it. A slash, an X, 1 or 0 can each mean present in one
 * sheet and absent in another, so they have no default and the teacher decides.
 */
const DEFAULT_MARKS: Record<string, AttendanceImportMark> = {
  P: 'present',
  PR: 'present',
  PRESENT: 'present',
  '✓': 'present',
  '✔': 'present',
  L: 'late',
  LATE: 'late',
  T: 'late',
  TARDY: 'late',
  A: 'absent',
  AB: 'absent',
  ABS: 'absent',
  ABSENT: 'absent',
  E: 'excused',
  EX: 'excused',
  EXC: 'excused',
  EXCUSED: 'excused',
  I: 'incomplete',
  INC: 'incomplete',
  INCOMPLETE: 'incomplete',
  '-': 'skip',
  '–': 'skip',
  '—': 'skip',
  'N/A': 'skip',
  NA: 'skip',
}

export function defaultMarkFor(symbol: string): AttendanceImportMark | undefined {
  return DEFAULT_MARKS[symbol]
}

const columnCount = (table: AttendanceImportTable) => table.rows.reduce((max, row) => Math.max(max, row.length), 0)

export function detectHeaderRow(table: AttendanceImportTable): number {
  let headerRow = -1
  let best = 0
  table.rows.slice(0, HEADER_SEARCH_ROWS).forEach((row, index) => {
    let identity = 0
    let meetings = 0
    for (const value of row) {
      if (identityHeading(value)) identity += 1
      else if (looksLikeMeetingHeading(value)) meetings += 1
    }
    const score = identity * 3 + meetings * 2
    if (score > best) {
      best = score
      headerRow = index
    }
  })
  return best >= 3 ? headerRow : -1
}

function columnValues(rows: string[][], column: number): string[] {
  return rows
    .slice(0, SAMPLE_ROWS)
    .map((row) => (row[column] ?? '').trim())
    .filter(Boolean)
}

const share = (values: string[], test: (value: string) => boolean) =>
  values.length === 0 ? 0 : values.filter(test).length / values.length

const hasStudentNumber = (value: string) => /\b\d{4}-\d{5}-[A-Za-z]{2}-\d\b/.test(value)

function identityColumns(header: string[], rows: string[][], width: number) {
  const found: { number?: number; email?: number; name?: number; last?: number; first?: number; middle?: number } = {}
  for (let column = 0; column < width; column += 1) {
    const kind = identityHeading(header[column] ?? '')
    if (kind === 'studentNumber') found.number ??= column
    else if (kind === 'email') found.email ??= column
    else if (kind === 'name') found.name ??= column
    else if (kind === 'lastName') found.last ??= column
    else if (kind === 'firstName') found.first ??= column
    else if (kind === 'middleName') found.middle ??= column
  }
  // Unfamiliar or missing headings: recognise the columns by what they hold.
  for (let column = 0; column < width; column += 1) {
    const values = columnValues(rows, column)
    if (found.number === undefined && share(values, (v) => !!normalizeStudentId(v).value) >= 0.6) {
      found.number = column
    }
    if (found.email === undefined && share(values, (v) => v.includes('@') && !!normalizeEmail(v).value) >= 0.6) {
      found.email = column
    }
  }
  if (found.name === undefined && found.last === undefined) {
    for (let column = 0; column < width; column += 1) {
      if (column === found.number || column === found.email) continue
      const values = columnValues(rows, column)
      if (share(values, (v) => /\p{L}{2,}[ ,]+\p{L}{2,}/u.test(v)) >= 0.6) {
        found.name = column
        break
      }
    }
  }
  // A "name" column that also carries the number is still the name column; matching pulls the number out.
  if (found.name === undefined && found.number === undefined) {
    for (let column = 0; column < width; column += 1) {
      if (share(columnValues(rows, column), hasStudentNumber) >= 0.6) {
        found.name = column
        break
      }
    }
  }
  const nameColumns =
    found.last !== undefined
      ? [found.last, found.first, found.middle].filter((value): value is number => value !== undefined)
      : found.name !== undefined
        ? [found.name]
        : found.first !== undefined
          ? [found.first]
          : []
  return { studentNumberColumn: found.number, emailColumn: found.email, nameColumns }
}

function weekdayOf(date: string): string {
  return DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()]
}

function slotFor(date: string, schedule: ScheduleSlot[]): AttendanceImportSlot {
  const match = date ? schedule.find((slot) => slot.day === weekdayOf(date)) : undefined
  const times = match ?? schedule[0]
  return { date, startTime: times?.startTime ?? '', endTime: times?.endTime ?? '' }
}

/** The first date on or after the week's Monday that falls on `day`. */
function dateInWeek(weekOne: string, week: number, day: string | undefined): string {
  const start = new Date(`${weekOne}T00:00:00Z`)
  if (Number.isNaN(start.getTime())) return ''
  start.setUTCDate(start.getUTCDate() + (week - 1) * 7)
  if (day) {
    const offset = (DAY_NAMES.indexOf(day) - start.getUTCDay() + 7) % 7
    start.setUTCDate(start.getUTCDate() + offset)
  }
  return start.toISOString().slice(0, 10)
}

const dayOrder = (day: string) => (DAY_NAMES.indexOf(day) + 6) % 7

function slotsForWeek(week: number, values: string[], context: AnalyzeContext): AttendanceImportSlot[] {
  const schedule = [...context.schedule].sort((a, b) => dayOrder(a.day) - dayOrder(b.day))
  // "P/A" means two meetings that week; a lone "/" is a tick, not a separator.
  const meetingsPerWeek = values.reduce((max, value) => {
    const parts = value.split('/').map((part) => part.trim())
    return parts.length > 1 && parts.every((part) => part && isMarkLike(part)) ? Math.max(max, parts.length) : max
  }, 1)
  return Array.from({ length: Math.min(meetingsPerWeek, 6) }, (_, index) => {
    const slot = schedule[index] ?? schedule[0]
    const date = context.weekOneDate ? dateInWeek(context.weekOneDate, week, slot?.day) : ''
    return { date, startTime: slot?.startTime ?? '', endTime: slot?.endTime ?? '' }
  })
}

function layoutFor(table: AttendanceImportTable, context: AnalyzeContext): AttendanceImportLayout {
  const chosen = context.headerRows?.[table.id]
  const headerRow = chosen !== undefined && chosen < table.rows.length ? chosen : detectHeaderRow(table)
  const header = headerRow >= 0 ? table.rows[headerRow] : []
  // Headings split over two lines ("Week 1" above "8/14"): the line above fills in what the chosen one lacks.
  const above = headerRow > 0 ? table.rows[headerRow - 1] : []
  const rows = table.rows.slice(headerRow + 1)
  const width = columnCount(table)
  const identity = identityColumns(header, rows, width)
  const used = new Set<number>(
    [identity.studentNumberColumn, identity.emailColumn, ...identity.nameColumns].filter(
      (value): value is number => value !== undefined,
    ),
  )

  const layout: AttendanceImportLayout = {
    headerRow,
    nameColumns: identity.nameColumns,
    meetingColumns: [],
    totalColumns: [],
    ...(identity.studentNumberColumn !== undefined ? { studentNumberColumn: identity.studentNumberColumn } : {}),
    ...(identity.emailColumn !== undefined ? { emailColumn: identity.emailColumn } : {}),
  }

  for (let column = 0; column < width; column += 1) {
    if (used.has(column)) continue
    const heading = (header[column] ?? '').trim()
    const total = totalHeading(heading)
    if (total) {
      if (layout.totalColumns.length < 10) layout.totalColumns.push({ column, mark: total })
      continue
    }
    if (isIgnoredHeading(heading) || identityHeading(heading)) continue

    const values = columnValues(rows, column)
    const date = headingDate(heading, context.today) ?? headingDate((above[column] ?? '').trim(), context.today)
    const week = headingWeek(heading) ?? headingWeek((above[column] ?? '').trim())
    const marks = share(values, (value) => isMarkLike(value))
    if (!date && week === null && !(values.length > 0 && marks >= 0.6)) continue
    // A column of running numbers (1, 2, 3…) is not attendance.
    if (!date && week === null && values.every((value, index) => value === String(index + 1))) continue

    const slots = date
      ? [slotFor(date, context.schedule)]
      : week !== null
        ? slotsForWeek(week, values, context)
        : [slotFor('', context.schedule)]
    layout.meetingColumns.push({ column, slots })
  }
  return layout
}

export function analyzeTables(tables: AttendanceImportTable[], context: AnalyzeContext): AttendanceImportAnalysis {
  const layouts: Record<string, AttendanceImportLayout> = {}
  const symbols = new Map<string, number>()
  let needsWeekOne = false

  for (const table of tables) {
    // Columns the teacher set stay as they are; only the symbols are collected from them.
    const chosen = context.layouts && Object.prototype.hasOwnProperty.call(context.layouts, table.id)
    const layout = chosen ? context.layouts![table.id] : layoutFor(table, context)
    layouts[table.id] = layout
    const header = layout.headerRow >= 0 ? table.rows[layout.headerRow] : []
    const above = layout.headerRow > 0 ? table.rows[layout.headerRow - 1] : []
    for (const { column, slots } of layout.meetingColumns) {
      const heading = (header[column] ?? '').trim()
      if (
        !headingDate(heading, context.today) &&
        !headingDate((above[column] ?? '').trim(), context.today) &&
        (headingWeek(heading) ?? headingWeek((above[column] ?? '').trim())) !== null
      ) {
        needsWeekOne = true
      }
      for (const row of table.rows.slice(layout.headerRow + 1)) {
        const raw = (row[column] ?? '').trim()
        if (!raw || raw.includes('?')) continue
        const parts = slots.length > 1 ? raw.split('/') : [raw]
        for (const part of parts) {
          const symbol = attendanceImportSymbol(part)
          if (symbol) symbols.set(symbol, (symbols.get(symbol) ?? 0) + 1)
        }
      }
    }
  }

  return {
    layouts,
    needsWeekOne,
    schedule: context.schedule.map(({ day, startTime, endTime }) => ({ day, startTime, endTime })),
    symbols: [...symbols.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 200)
      .map(([symbol, count]) => {
        const mark = defaultMarkFor(symbol)
        return { symbol, count, ...(mark ? { mark } : {}) }
      }),
  }
}
