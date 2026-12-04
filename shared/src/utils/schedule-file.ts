/**
 * Reads the one-professor schedule workbook (`scripts/make-class-schedule-template.py`) from
 * its fixed cells. The template names two columns each `Day`, `Start time` and so on, so it is
 * read by position and not with the student-list column matching.
 */
import { CLASS_SCHEDULE_MAX_ROWS, type ScheduleMeetingInput, type ScheduleRowInput } from '../types/class-schedule'
import type { DayOfWeek } from '../types/subject'
import { normalizeCourse } from './course'

export type SheetCell = string | number | boolean | Date | null | undefined

export const SCHEDULE_SHEET_NAME = 'Class schedule'

// Zero-based positions: C3..C6 hold the details, row 9 the headings, rows 10 on the classes.
const DETAIL_COLUMN = 2
const DETAIL_ROWS = { professor: 2, email: 3, schoolYear: 4, semester: 5 }
const HEADER_ROW = 8
const FIRST_CLASS_ROW = 9
const MEETING_COLUMNS = [3, 7]

export interface ScheduleFileContent {
  professorName: string
  professorEmail: string
  schoolYear: string
  semester: string
  rows: ScheduleRowInput[]
}

export class ScheduleFileError extends Error {}

const text = (cell: SheetCell) => (cell === null || cell === undefined ? '' : String(cell).replace(/\s+/g, ' ').trim())

const clock = (minutes: number) => {
  const whole = ((Math.round(minutes) % 1440) + 1440) % 1440
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

/**
 * A time cell as `HH:mm`. Excel stores a time as part of a day, which readers return as a date
 * on 1899-12-30 or as a fraction. Typed text such as `6:00 PM` or `18:00` is accepted too.
 * Anything else comes back unchanged, so the server can name the problem.
 */
export function readClockCell(cell: SheetCell): string {
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return ''
    return clock(cell.getUTCHours() * 60 + cell.getUTCMinutes() + cell.getUTCSeconds() / 60)
  }
  if (typeof cell === 'number') return cell >= 0 && cell < 1 ? clock(cell * 1440) : String(cell)
  const value = text(cell)
  const match = /^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*([ap])\.?\s*m\.?$/i.exec(value)
  if (match) {
    const hour = Number(match[1])
    const minute = Number(match[2] ?? 0)
    if (hour < 1 || hour > 12 || minute > 59) return value
    return clock(((hour % 12) + (match[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + minute)
  }
  const plain = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(value)
  return plain ? clock(Number(plain[1]) * 60 + Number(plain[2])) : value
}

const DAY_NAMES: Record<string, DayOfWeek> = {
  m: 'Mon', mon: 'Mon', monday: 'Mon',
  t: 'Tue', tue: 'Tue', tues: 'Tue', tuesday: 'Tue',
  w: 'Wed', wed: 'Wed', wednesday: 'Wed',
  th: 'Thu', thu: 'Thu', thur: 'Thu', thurs: 'Thu', thursday: 'Thu',
  f: 'Fri', fri: 'Fri', friday: 'Fri',
  s: 'Sat', sat: 'Sat', saturday: 'Sat',
  su: 'Sun', sun: 'Sun', sunday: 'Sun',
}

export function parseScheduleDay(value: string): DayOfWeek | null {
  return DAY_NAMES[value.trim().toLowerCase().replace(/\.$/, '')] ?? null
}

/** A catalog course code from free text, with the campus suffix `-SM` dropped. */
function courseCodeOf(text: string): string | undefined {
  return normalizeCourse(text.trim().replace(/\s*-\s*SM$/i, '')).code
}

/** A section name, with a leading word "Section" dropped (`Section 1` → `1`). */
function sectionNameOf(text: string): string {
  return text.trim().replace(/^section\s+/i, '')
}

/**
 * The course and section of a class, as people write it:
 * - `BSIT-SM 4-1` or `BSIT 4-1`, as PUPSIS writes it (the last word is the section; `-SM` is dropped);
 * - `Section 1 · BSIT` or `Section 1 · Bachelor of Science in Information Technology`, as PolyCheck shows a
 *   section (also with `|`, `,`, or a dash between, and in either order);
 * - a full program name before the section, such as `Bachelor of Science in Information Technology 4-1`.
 * Null when no catalog course can be read.
 */
export function splitCourseSection(value: string): { course: string; section: string } | null {
  const clean = value.replace(/\s+/g, ' ').trim()
  if (!clean) return null

  const parts = clean.split(/\s*[·•|,;–—]\s*|\s+-\s+/).filter(Boolean)
  if (parts.length === 2) {
    for (const [first, second] of [parts, [parts[1], parts[0]]]) {
      const course = courseCodeOf(second)
      const section = sectionNameOf(first)
      if (course && section && !section.includes(' ')) return { course, section }
    }
  }

  const at = clean.lastIndexOf(' ')
  if (at < 1) return null
  const course = courseCodeOf(clean.slice(0, at).replace(/\s+section$/i, ''))
  const section = clean.slice(at + 1)
  return course && section ? { course, section } : null
}

/**
 * @param matrix the cells of the `Class schedule` sheet, row by row from A1
 * @throws ScheduleFileError when the sheet is not the template or lists no class
 */
export function readScheduleSheet(matrix: ReadonlyArray<ReadonlyArray<SheetCell>>): ScheduleFileContent {
  const cell = (row: number, column: number) => matrix[row]?.[column]
  const heading = (column: number) => text(cell(HEADER_ROW, column)).toLowerCase()
  if (heading(0) !== 'subject code' || heading(2) !== 'course and section' || heading(3) !== 'day' || heading(7) !== 'day') {
    throw new ScheduleFileError(
      'This is not the class schedule template. Download the blank template, fill it in and upload it.',
    )
  }

  const rows: ScheduleRowInput[] = []
  for (let index = FIRST_CLASS_ROW; index < matrix.length; index += 1) {
    // Column L is a formula for people to compare with PUPSIS; only A to K are read.
    const filled = Array.from({ length: 11 }, (_, column) => text(cell(index, column))).some(Boolean)
    if (!filled) continue
    const meetings: ScheduleMeetingInput[] = []
    for (const first of MEETING_COLUMNS) {
      if (![0, 1, 2, 3].some((offset) => text(cell(index, first + offset)))) continue
      const room = text(cell(index, first + 3))
      meetings.push({
        day: text(cell(index, first)),
        startTime: readClockCell(cell(index, first + 1)),
        endTime: readClockCell(cell(index, first + 2)),
        ...(room ? { room } : {}),
      })
    }
    rows.push({
      row: index + 1,
      subjectCode: text(cell(index, 0)),
      subjectTitle: text(cell(index, 1)),
      courseSection: text(cell(index, 2)),
      meetings,
    })
  }
  if (rows.length === 0) throw new ScheduleFileError('The file lists no classes. Fill in at least one row.')
  if (rows.length > CLASS_SCHEDULE_MAX_ROWS) {
    throw new ScheduleFileError(`A file can list at most ${CLASS_SCHEDULE_MAX_ROWS} classes.`)
  }

  const detail = (row: number) => text(cell(row, DETAIL_COLUMN))
  return {
    professorName: detail(DETAIL_ROWS.professor),
    professorEmail: detail(DETAIL_ROWS.email),
    schoolYear: detail(DETAIL_ROWS.schoolYear),
    semester: detail(DETAIL_ROWS.semester),
    rows,
  }
}
