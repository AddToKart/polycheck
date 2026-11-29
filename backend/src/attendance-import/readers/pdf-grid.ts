import { ATTENDANCE_IMPORT_UNCLEAR, normalizeStudentId } from '@polycheck/shared'
import { identityHeading, isMarkLike, looksLikeMeetingHeading } from '../logic/headings'

/**
 * Turns the positioned text of one PDF page into a grid. A blank cell must stay blank and a mark must never
 * slide into the next column, so every mark is placed by where it sits under a heading. A mark that cannot be
 * placed with confidence becomes `?`, which the teacher has to settle before anything is saved.
 */

export interface PdfTextItem {
  str: string
  x: number
  /** Distance from the top of the page: larger is lower. */
  y: number
  width: number
}

const LINE_TOLERANCE = 3
/** Runs closer than this belong to one cell; further apart they are separate. */
const CELL_GAP = 4
const WORD_GAP = 1
/** A mark may sit this share of the distance to the next column away from its own heading's centre. */
const PLACEMENT_TOLERANCE = 0.42

const STUDENT_NUMBER = /\b\d{4}-\d{5}-[A-Za-z]{2}-\d\b/
const FOOTER =
  /^(prepared|checked|noted|approved|certified|verified|reviewed|total\b|legend|instructor|adviser|registrar|signature|page\b|printed\b)/i

interface Fragment {
  text: string
  x: number
  right: number
  openSpace: boolean
}

interface Column {
  title: string
  left: number
  right: number
  center: number
  identity: ReturnType<typeof identityHeading>
}

export interface PdfGrid {
  /** The heading row followed by one row per student line. */
  rows: string[][]
  columns: Column[]
  warnings: string[]
}

const compact = (value: string) => value.replace(/\s+/g, ' ').trim()

interface Line {
  y: number
  fragments: Fragment[]
}

function toLines(items: PdfTextItem[]): Line[] {
  const sorted = items.filter((item) => compact(item.str) !== '').sort((a, b) => a.y - b.y || a.x - b.x)
  const groups: PdfTextItem[][] = []
  for (const item of sorted) {
    const current = groups[groups.length - 1]
    if (current && Math.abs(current[0].y - item.y) <= LINE_TOLERANCE) current.push(item)
    else groups.push([item])
  }
  return groups.map((group) => {
    const fragments: Fragment[] = []
    for (const item of group.sort((a, b) => a.x - b.x)) {
      const last = fragments[fragments.length - 1]
      // Two separate marks stay separate however close they are printed.
      const bothMarks = last && isMarkLike(last.text) && isMarkLike(item.str) && item.x - last.right >= WORD_GAP
      if (last && !bothMarks && item.x - last.right < CELL_GAP) {
        const sameWord = item.x - last.right < WORD_GAP && !last.openSpace && !/^\s/.test(item.str)
        last.text = compact(`${last.text}${sameWord ? '' : ' '}${item.str}`)
        last.openSpace = /\s$/.test(item.str)
        last.right = Math.max(last.right, item.x + item.width)
      } else {
        fragments.push({
          text: compact(item.str),
          x: item.x,
          right: item.x + item.width,
          openSpace: /\s$/.test(item.str),
        })
      }
    }
    return { y: group[0].y, fragments }
  })
}

const lineText = (line: Fragment[]) => compact(line.map((fragment) => fragment.text).join(' '))

function headingScore(line: Fragment[]): number {
  let identity = 0
  let meetings = 0
  for (const fragment of line) {
    if (identityHeading(fragment.text)) identity += 1
    else if (looksLikeMeetingHeading(fragment.text)) meetings += 1
  }
  // A heading row names the students; dates alone could be a printed date in a title.
  return identity === 0 ? 0 : identity * 3 + meetings
}

function toColumns(line: Fragment[]): Column[] {
  return line.map((fragment) => ({
    title: fragment.text,
    left: fragment.x,
    right: fragment.right,
    center: (fragment.x + fragment.right) / 2,
    identity: identityHeading(fragment.text),
  }))
}

/** Where a short mark belongs, or the two columns it falls between when that is not clear. */
function placeMark(columns: Column[], markColumns: number[], fragment: Fragment): { sure: boolean; at: number[] } {
  const center = (fragment.x + fragment.right) / 2
  const ranked = markColumns
    .map((index) => ({ index, distance: Math.abs(columns[index].center - center) }))
    .sort((a, b) => a.distance - b.distance)
  const best = ranked[0]
  if (!best) return { sure: false, at: [] }
  const neighbours = [columns[best.index - 1], columns[best.index + 1]].filter(Boolean)
  const spacing = Math.min(...neighbours.map((other) => Math.abs(other.center - columns[best.index].center)), 120)
  if (best.distance <= spacing * PLACEMENT_TOLERANCE) return { sure: true, at: [best.index] }
  return { sure: false, at: ranked.slice(0, 2).map((entry) => entry.index) }
}

function placeRow(columns: Column[], line: Fragment[], warnings: Set<string>): string[] {
  const cells = columns.map(() => '')
  const numberColumn = columns.findIndex((column) => column.identity === 'studentNumber')
  const nameColumn = columns.findIndex((column) => column.identity === 'name')
  const emailColumn = columns.findIndex((column) => column.identity === 'email')
  const markColumns = columns.map((_, index) => index).filter((index) => !columns[index].identity)
  const firstMarkLeft = Math.min(...markColumns.map((index) => columns[index].left), Number.POSITIVE_INFINITY)
  const doubled = new Set<number>()

  const append = (index: number, text: string) => {
    cells[index] = compact(`${cells[index]} ${text}`)
  }

  for (const fragment of line) {
    // Names and numbers are recognised by what they are: they are usually wider than their heading.
    const number = fragment.text.match(STUDENT_NUMBER)?.[0]
    if (number && numberColumn >= 0) {
      append(numberColumn, number)
      const rest = compact(fragment.text.replace(number, ''))
      if (rest && nameColumn >= 0) append(nameColumn, rest)
      continue
    }
    if (fragment.text.includes('@') && emailColumn >= 0) {
      append(emailColumn, fragment.text.replace(/\s+/g, ''))
      continue
    }
    const beforeMarks = (fragment.x + fragment.right) / 2 < firstMarkLeft
    const looksLikeName = /\p{L}{2,}/u.test(fragment.text) && !isMarkLike(fragment.text)
    if (beforeMarks && looksLikeName && nameColumn >= 0) {
      append(nameColumn, fragment.text)
      continue
    }

    const center = (fragment.x + fragment.right) / 2
    const identityAt = columns.findIndex(
      (column) => column.identity && center >= column.left - CELL_GAP && center <= column.right + CELL_GAP,
    )
    if (beforeMarks && identityAt >= 0) {
      append(identityAt, fragment.text)
      continue
    }
    // Row numbers and other text left of the first heading are not marks.
    if (beforeMarks && center < Math.min(...columns.map((column) => column.left)) - CELL_GAP) continue

    const placement = placeMark(columns, markColumns, fragment)
    if (!placement.sure) {
      for (const index of placement.at) cells[index] = ATTENDANCE_IMPORT_UNCLEAR
      warnings.add('Some marks did not sit clearly under one heading. They are shown as ?.')
      continue
    }
    const [index] = placement.at
    if (cells[index] !== '') doubled.add(index)
    append(index, fragment.text)
  }

  for (const index of doubled) {
    cells[index] = ATTENDANCE_IMPORT_UNCLEAR
    warnings.add('Two marks landed in the same column. That cell is shown as ?.')
  }
  return cells
}

function looksLikeStudentLine(line: Fragment[]): boolean {
  const text = lineText(line)
  if (FOOTER.test(text)) return false
  if (STUDENT_NUMBER.test(text) && normalizeStudentId(text.match(STUDENT_NUMBER)![0]).value) return true
  // Without a number, a student line has a name and at least one mark.
  const hasName = line.some((fragment) => /\p{L}{2,}[ ,]+\p{L}{2,}/u.test(fragment.text))
  return hasName && line.some((fragment) => isMarkLike(fragment.text))
}

/**
 * `previous` carries the headings forward to a page that repeats none of them. Returns null when the page has
 * no readable table, which is the cue to offer AI reading.
 */
export function gridFromPdfPage(items: PdfTextItem[], previous?: PdfGrid['columns']): PdfGrid | null {
  const pageLines = toLines(items)
  let headerAt = -1
  let best = 0
  pageLines.forEach((line, index) => {
    const score = headingScore(line.fragments)
    if (score > best && line.fragments.length >= 2) {
      best = score
      headerAt = index
    }
  })
  const columns = headerAt >= 0 && best >= 3 ? toColumns(pageLines[headerAt].fragments) : previous
  if (!columns || !columns.some((column) => !column.identity)) return null

  const warnings = new Set<string>()
  const rows: string[][] = [columns.map((column) => column.title)]
  const nameColumn = columns.findIndex((column) => column.identity === 'name')
  const typicalGaps: number[] = []
  let lastRowY: number | null = null
  let lastRow: string[] | null = null

  const body = headerAt >= 0 ? pageLines.slice(headerAt + 1) : pageLines
  for (const { y, fragments: line } of body) {
    if (looksLikeStudentLine(line)) {
      const cells = placeRow(columns, line, warnings)
      if (lastRowY !== null) typicalGaps.push(y - lastRowY)
      rows.push(cells)
      lastRow = cells
      lastRowY = y
      continue
    }
    // A long name wrapped onto its own line sits directly under its row.
    const gap = typicalGaps.length ? [...typicalGaps].sort((a, b) => a - b)[Math.floor(typicalGaps.length / 2)] : 14
    const wrapped =
      lastRow &&
      lastRowY !== null &&
      nameColumn >= 0 &&
      line.length === 1 &&
      y - lastRowY <= gap * 0.8 &&
      !FOOTER.test(line[0].text) &&
      !isMarkLike(line[0].text)
    if (wrapped) lastRow![nameColumn] = compact(`${lastRow![nameColumn]} ${line[0].text}`)
    lastRow = null
  }

  return rows.length > 1 ? { rows, columns, warnings: [...warnings] } : null
}
