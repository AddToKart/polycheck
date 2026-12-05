import PDFDocument from 'pdfkit'
import {
  FORM_ACADEMIC_HEAD_TITLE,
  FORM_CAMPUS_DIRECTOR_TITLE,
  FORM_INSTRUCTOR_TITLE,
  monitoringMonthLabel,
} from '@polycheck/shared'

/**
 * Draws the Class Monitoring Form and the monthly Faculty Attendance Monitoring Form. Both follow the
 * campus's own layout with text headers only: no logos, seals or footer artwork.
 */

type Doc = PDFKit.PDFDocument
/** A picture already opened with `doc.openImage`, so printing it twice stores it once. */
export type SheetPhoto = Parameters<Doc['image']>[0]

export interface Letterhead {
  institution: string
  /** Already worded, for example "Santa Maria Campus". May be empty. */
  campus: string
}

export interface SheetStudent {
  number: string
  name: string
  /** What stands where the signature would be. */
  entry: string
}

export interface SheetData {
  semester: string
  facultyName: string
  courseDescription: string
  courseCode: string
  courseSection: string
  date: string
  startTime: string
  endTime: string
  room: string
  online: boolean
  activities: string | null
  teachingStrategy: string | null
  students: SheetStudent[]
  photos: Array<SheetPhoto | null>
  receivedByName: string | null
}

export interface MonthlyRow {
  sheet: SheetData
  platform: string | null
  meetingLink: string | null
}

export interface MonthlyData {
  semester: string
  month: string
  facultyName: string
  dateSubmitted: string
  rows: MonthlyRow[]
  reviewerName: string | null
  approverName: string | null
  /** Attach each class's full monitoring form after the table. */
  attachSheets: boolean
}

const INK = '#111111'
const RULE = '#333333'

// ── Class Monitoring Form (A4 portrait) ──

const SHEET = { width: 595.28, height: 841.89 }
const SHEET_X = 44
const SHEET_WIDTH = SHEET.width - SHEET_X * 2
const SHEET_BOTTOM = 794
const TABLE_HEADER = 18
const ROW_MIN = 12.5
const ROW_MAX = 15
const SIGN_HEIGHT = 74
const PHOTO_WIDTH = (SHEET_WIDTH - 9) / 2
const PHOTO_HEIGHT = 168
const STUDENT_COLUMNS = [
  { title: 'No.', width: 28, align: 'center' },
  { title: 'Student Number', width: 100, align: 'left' },
  { title: 'Name of Student', width: 206, align: 'left' },
  { title: 'Time of Attendance', width: SHEET_WIDTH - 334, align: 'left' },
] as const

export const SHEET_FOOTNOTE =
  'A time appears only where PolyCheck recorded the student’s own check-in (Philippine time). Absences show no time.'

type Block =
  | { kind: 'heading'; y: number }
  | { kind: 'info'; y: number; heights: number[] }
  | { kind: 'text'; y: number; label: string; lines: Array<{ text: string; height: number }> }
  | { kind: 'rows'; y: number; from: number; to: number; rowHeight: number }
  | { kind: 'photos'; y: number; from: number; to: number; heading: boolean }
  | { kind: 'sign'; y: number }

const bullets = (value: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•*-]+/, '').trim())
    .filter(Boolean)

function infoCells(data: SheetData): Array<[string, string, string, string]> {
  return [
    ['NAME OF FACULTY', data.facultyName, 'DATE', longDate(data.date)],
    ['COURSE DESCRIPTION', data.courseDescription, 'COURSE CODE', data.courseCode],
    ['COURSE, YEAR & SECTION', data.courseSection, 'ROOM', data.room],
    [
      'TIME',
      `${clockTime(data.startTime)} – ${clockTime(data.endTime)}`,
      'MODE',
      data.online ? 'Online' : 'Face to face',
    ],
  ]
}

const INFO_LEFT = 322

/** Splits one sheet into pages. Kept apart from drawing so page 1 can also be drawn as a thumbnail. */
export function layoutSheet(doc: Doc, data: SheetData): Block[][] {
  const pages: Block[][] = [[]]
  let y = 36
  const page = () => pages[pages.length - 1]
  const newPage = () => {
    pages.push([])
    y = 40
  }

  page().push({ kind: 'heading', y })
  y = 134
  const heights = infoCells(data).map(([leftLabel, left, rightLabel, right]) => {
    doc.font('Helvetica').fontSize(8.5)
    const leftHeight = doc.heightOfString(`${leftLabel}: ${left}`, { width: INFO_LEFT - 8 })
    const rightHeight = doc.heightOfString(`${rightLabel}: ${right}`, { width: SHEET_WIDTH - INFO_LEFT - 8 })
    return Math.max(15, Math.ceil(Math.max(leftHeight, rightHeight)) + 5)
  })
  page().push({ kind: 'info', y, heights })
  y += heights.reduce((total, height) => total + height, 0) + 10

  for (const [label, value] of [
    ['Activities:', data.activities],
    ['Teaching Strategy Used:', data.teachingStrategy],
  ] as const) {
    if (!value) continue
    doc.font('Helvetica').fontSize(9)
    const lines = bullets(value).map((text) => ({
      text,
      height: Math.ceil(doc.heightOfString(text, { width: SHEET_WIDTH - 24 })) + 1,
    }))
    if (!lines.length) continue
    const height = 13 + lines.reduce((total, line) => total + line.height, 0)
    if (y + height > SHEET_BOTTOM) newPage()
    page().push({ kind: 'text', y, label, lines })
    y += height + 4
  }
  y += 4

  const count = data.students.length
  // Prefer one page: rows tighten a little before the table is split.
  const room = SHEET_BOTTOM - y - TABLE_HEADER - SIGN_HEIGHT
  const rowHeight = count ? Math.min(ROW_MAX, Math.max(ROW_MIN, Math.floor((room / count) * 10) / 10)) : ROW_MAX
  let from = 0
  do {
    let fits = Math.floor((SHEET_BOTTOM - y - TABLE_HEADER) / rowHeight)
    if (fits < Math.min(3, count - from)) {
      newPage()
      fits = Math.floor((SHEET_BOTTOM - y - TABLE_HEADER) / rowHeight)
    }
    const to = Math.min(count, from + Math.max(fits, 0))
    page().push({ kind: 'rows', y, from, to, rowHeight })
    y += TABLE_HEADER + (to - from) * rowHeight + 10
    from = to
  } while (from < count)

  // The form ends with its signatures under the class list; the class photos follow on their own page(s), as the
  // campus asked (they were squeezed between the list and the signatures).
  if (y + SIGN_HEIGHT > SHEET_BOTTOM) newPage()
  page().push({ kind: 'sign', y })
  y += SIGN_HEIGHT

  let photo = 0
  if (data.photos.length) newPage()
  while (photo < data.photos.length) {
    const heading = photo === 0
    const headingHeight = heading ? 14 : 0
    if (y + headingHeight + PHOTO_HEIGHT > SHEET_BOTTOM) {
      newPage()
      continue
    }
    const rows = Math.floor((SHEET_BOTTOM - y - headingHeight + 9) / (PHOTO_HEIGHT + 9))
    const to = Math.min(data.photos.length, photo + rows * 2)
    page().push({ kind: 'photos', y, from: photo, to, heading })
    y += headingHeight + Math.ceil((to - photo) / 2) * (PHOTO_HEIGHT + 9) + 4
    photo = to
  }
  return pages
}

/** One line that shrinks to fit its box before it is ever cut off. */
function fittedLine(
  doc: Doc,
  value: string,
  x: number,
  y: number,
  width: number,
  options: { size: number; font?: string; align?: 'left' | 'center' | 'right'; color?: string },
) {
  let size = options.size
  doc.font(options.font ?? 'Helvetica').fontSize(size)
  while (size > 5.5 && doc.widthOfString(value) > width) {
    size -= 0.25
    doc.fontSize(size)
  }
  doc.fillColor(options.color ?? INK).text(value, x, y + (options.size - size) / 2, {
    width,
    height: size * 1.4,
    align: options.align ?? 'left',
    lineBreak: false,
    ellipsis: true,
  })
}

function box(doc: Doc, x: number, y: number, width: number, height: number) {
  doc.lineWidth(0.6).strokeColor(RULE).rect(x, y, width, height).stroke()
}

function letterhead(doc: Doc, head: Letterhead, x: number, width: number, y: number, office?: string) {
  fittedLine(doc, head.institution.toUpperCase(), x, y, width, { size: 12.5, font: 'Times-Bold' })
  let next = y + 17
  if (head.campus) {
    fittedLine(doc, head.campus.toUpperCase(), x, next, width, { size: 11.5, font: 'Times-Bold' })
    next += 15
  }
  if (office) fittedLine(doc, office, x, next, width, { size: 9.5, font: 'Times-BoldItalic' })
}

export function drawSheetPage(
  doc: Doc,
  head: Letterhead,
  data: SheetData,
  pages: Block[][],
  index: number,
  attachment?: number,
) {
  // The same drawing is used scaled down inside the monthly table, where these coordinates fall outside
  // the landscape page. Without this, the text engine would start new pages on its own.
  const bottom = doc.page.margins.bottom
  doc.page.margins.bottom = -2000
  for (const block of pages[index]) {
    if (block.kind === 'heading') {
      letterhead(doc, head, SHEET_X, SHEET_WIDTH - 110, block.y, `Office of the ${FORM_ACADEMIC_HEAD_TITLE}`)
      if (attachment !== undefined) {
        fittedLine(doc, `Attachment ${attachment}`, SHEET.width - SHEET_X - 100, block.y, 100, {
          size: 9,
          font: 'Helvetica-Bold',
          align: 'right',
        })
      }
      doc
        .moveTo(SHEET_X, 88)
        .lineTo(SHEET_X + SHEET_WIDTH, 88)
        .lineWidth(0.75)
        .strokeColor(RULE)
        .stroke()
      fittedLine(doc, 'CLASS MONITORING FORM', SHEET_X, 98, SHEET_WIDTH, {
        size: 12,
        font: 'Helvetica-Bold',
        align: 'center',
      })
      fittedLine(doc, data.semester, SHEET_X, 114, SHEET_WIDTH, {
        size: 9.5,
        font: 'Helvetica-Bold',
        align: 'center',
      })
    } else if (block.kind === 'info') {
      let y = block.y
      infoCells(data).forEach(([leftLabel, left, rightLabel, right], row) => {
        const height = block.heights[row]
        box(doc, SHEET_X, y, INFO_LEFT, height)
        box(doc, SHEET_X + INFO_LEFT, y, SHEET_WIDTH - INFO_LEFT, height)
        for (const [label, value, x, width] of [
          [leftLabel, left, SHEET_X, INFO_LEFT],
          [rightLabel, right, SHEET_X + INFO_LEFT, SHEET_WIDTH - INFO_LEFT],
        ] as const) {
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor(INK)
          doc.text(`${label}: `, x + 4, y + 4, { width: width - 8, height, continued: true })
          doc.font('Helvetica').text(value)
        }
        y += height
      })
    } else if (block.kind === 'text') {
      fittedLine(doc, block.label, SHEET_X, block.y, SHEET_WIDTH, { size: 9, font: 'Helvetica-Bold' })
      let y = block.y + 13
      for (const line of block.lines) {
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor(INK)
          .text('•', SHEET_X + 12, y, { lineBreak: false })
          .text(line.text, SHEET_X + 22, y, { width: SHEET_WIDTH - 24, height: line.height + 4 })
        y += line.height
      }
    } else if (block.kind === 'rows') {
      let x = SHEET_X
      for (const column of STUDENT_COLUMNS) {
        box(doc, x, block.y, column.width, TABLE_HEADER)
        fittedLine(doc, column.title, x + 3, block.y + 5, column.width - 6, {
          size: 8.5,
          font: 'Helvetica-Bold',
          align: 'center',
        })
        x += column.width
      }
      let y = block.y + TABLE_HEADER
      for (let row = block.from; row < block.to; row += 1) {
        const student = data.students[row]
        const cells = [String(row + 1), student.number, student.name, student.entry]
        let cellX = SHEET_X
        STUDENT_COLUMNS.forEach((column, position) => {
          box(doc, cellX, y, column.width, block.rowHeight)
          fittedLine(doc, cells[position], cellX + 4, y + (block.rowHeight - 8.5) / 2 + 0.5, column.width - 8, {
            size: 8.5,
            align: column.align,
          })
          cellX += column.width
        })
        y += block.rowHeight
      }
      if (!data.students.length) {
        fittedLine(doc, 'No students are on this class list.', SHEET_X, y + 5, SHEET_WIDTH, {
          size: 8.5,
          align: 'center',
        })
      }
    } else if (block.kind === 'photos') {
      let y = block.y
      if (block.heading) {
        fittedLine(doc, 'Attachments:', SHEET_X, y, SHEET_WIDTH, { size: 9, font: 'Helvetica-Bold' })
        y += 14
      }
      for (let position = block.from; position < block.to; position += 1) {
        const offset = position - block.from
        const x = SHEET_X + (offset % 2) * (PHOTO_WIDTH + 9)
        const top = y + Math.floor(offset / 2) * (PHOTO_HEIGHT + 9)
        const photo = data.photos[position]
        box(doc, x, top, PHOTO_WIDTH, PHOTO_HEIGHT)
        if (photo) {
          doc.image(photo, x + 2, top + 2, {
            fit: [PHOTO_WIDTH - 4, PHOTO_HEIGHT - 4],
            align: 'center',
            valign: 'center',
          })
        } else {
          fittedLine(doc, 'This photo file could not be opened.', x + 6, top + PHOTO_HEIGHT / 2, PHOTO_WIDTH - 12, {
            size: 8.5,
            align: 'center',
          })
        }
      }
    } else {
      const half = SHEET_WIDTH / 2
      const columns = [
        ['Prepared by:', data.facultyName, FORM_INSTRUCTOR_TITLE],
        ['Received by:', data.receivedByName, FORM_ACADEMIC_HEAD_TITLE],
      ] as const
      columns.forEach(([label, name, title], position) => {
        const x = SHEET_X + position * half
        fittedLine(doc, label, x, block.y + 4, half - 20, { size: 9 })
        if (name) fittedLine(doc, name, x, block.y + 40, half - 20, { size: 9, font: 'Helvetica-Bold' })
        doc
          .moveTo(x, block.y + 52)
          .lineTo(x + half - 40, block.y + 52)
          .lineWidth(0.6)
          .strokeColor(RULE)
          .stroke()
        fittedLine(doc, title, x, block.y + 56, half - 20, { size: 8.5 })
      })
    }
  }
  fittedLine(doc, SHEET_FOOTNOTE, SHEET_X, 806, SHEET_WIDTH, { size: 6.5, color: '#444444', align: 'center' })
  if (pages.length > 1) {
    fittedLine(doc, `Page ${index + 1} of ${pages.length} of this form`, SHEET_X, 817, SHEET_WIDTH, {
      size: 6.5,
      color: '#444444',
      align: 'center',
    })
  }
  doc.page.margins.bottom = bottom
}

// ── Faculty Attendance Monitoring Form (13 × 8.5 in landscape, as the campus prints it) ──

const MONTH_PAGE = { width: 936, height: 612 }
const MONTH_BOTTOM = 578
export const MONTHLY_COLUMNS = [
  { title: 'Session Date', width: 113 },
  { title: 'Time', width: 73 },
  { title: 'Course,\nYear &\nSection', width: 68 },
  { title: 'Course Code & Subject\nDescription', width: 147 },
  { title: 'Platform Used (If\nOnline)', width: 101 },
  { title: 'Conference Meeting Link (if\nOnline)', width: 143 },
  { title: 'Attachment / Link to\nDocument Evidence', width: 144 },
] as const
const MONTH_X = (MONTH_PAGE.width - MONTHLY_COLUMNS.reduce((total, column) => total + column.width, 0)) / 2
const MONTH_HEADER = 56
const MONTH_ROW = 206
const SIGNATORY_HEIGHT = 70

function centred(
  doc: Doc,
  value: string,
  x: number,
  y: number,
  width: number,
  height: number,
  options: { size: number; link?: string },
) {
  let size = options.size
  doc.font('Times-Roman').fontSize(size)
  while (size > 6 && doc.heightOfString(value, { width: width - 10 }) > height - 8) {
    size -= 0.5
    doc.fontSize(size)
  }
  const used = Math.min(doc.heightOfString(value, { width: width - 10 }), height - 4)
  doc.fillColor(options.link ? '#0B3D91' : INK).text(value, x + 5, y + (height - used) / 2, {
    width: width - 10,
    height: height - 4,
    align: 'center',
    ellipsis: true,
    ...(options.link ? { link: options.link, underline: true } : { link: null, underline: false }),
  })
}

function monthlyHeaderRow(doc: Doc, y: number) {
  let x = MONTH_X
  for (const column of MONTHLY_COLUMNS) {
    box(doc, x, y, column.width, MONTH_HEADER)
    centred(doc, column.title, x, y, column.width, MONTH_HEADER, { size: 11.5 })
    x += column.width
  }
}

export function drawMonthlyForm(doc: Doc, head: Letterhead, data: MonthlyData) {
  const sheets = data.rows.map((row) => layoutSheet(doc, row.sheet))
  const newPage = () => {
    doc.addPage({ size: [MONTH_PAGE.width, MONTH_PAGE.height], margin: 0 })
    letterhead(doc, head, MONTH_X, MONTH_PAGE.width - MONTH_X * 2, 28)
    doc.moveTo(0, 70).lineTo(MONTH_PAGE.width, 70).lineWidth(0.5).strokeColor('#999999').stroke()
  }

  newPage()
  for (const [text, y] of [
    ['FACULTY ATTENDANCE MONITORING FORM', 94],
    [data.semester, 110],
    [monitoringMonthLabel(data.month).toUpperCase(), 126],
  ] as const) {
    fittedLine(doc, text, MONTH_X, y, MONTH_PAGE.width - MONTH_X * 2, {
      size: 12,
      font: 'Helvetica-Bold',
      align: 'center',
    })
  }
  const nameWidth = 482
  box(doc, 90, 152, nameWidth, 26)
  box(doc, 90 + nameWidth, 152, 258, 26)
  fittedLine(doc, `NAME OF FACULTY: ${data.facultyName.toUpperCase()}`, 96, 158, nameWidth - 12, {
    size: 11,
    font: 'Helvetica-Bold',
  })
  fittedLine(doc, `DATE SUBMITTED: ${longDate(data.dateSubmitted).toUpperCase()}`, 96 + nameWidth, 158, 246, {
    size: 11,
    font: 'Helvetica-Bold',
  })

  let y = 200
  monthlyHeaderRow(doc, y)
  y += MONTH_HEADER

  data.rows.forEach((row, index) => {
    if (y + MONTH_ROW > MONTH_BOTTOM) {
      newPage()
      y = 84
      monthlyHeaderRow(doc, y)
      y += MONTH_HEADER
    }
    const { sheet } = row
    const cells = [
      longDate(sheet.date),
      `${clockTime(sheet.startTime)} –\n${clockTime(sheet.endTime)}`,
      sheet.courseSection,
      `${sheet.courseCode}\n\n${sheet.courseDescription}`,
      row.platform ?? 'N/A',
      row.meetingLink ?? 'N/A',
    ]
    let x = MONTH_X
    MONTHLY_COLUMNS.forEach((column, position) => {
      box(doc, x, y, column.width, MONTH_ROW)
      if (position < cells.length) {
        const link = position === 5 && row.meetingLink ? row.meetingLink : undefined
        centred(doc, cells[position], x, y, column.width, MONTH_ROW, { size: 11, link })
      } else {
        drawThumbnail(doc, head, sheet, sheets[index], x, y, column.width, data.attachSheets ? index + 1 : undefined)
      }
      x += column.width
    })
    y += MONTH_ROW
  })

  y += 18
  if (y + SIGNATORY_HEIGHT > MONTH_BOTTOM) {
    newPage()
    y = 96
  }
  const signatories = [
    ['Prepared by:', data.facultyName, FORM_INSTRUCTOR_TITLE],
    ['Reviewed by:', data.reviewerName, FORM_ACADEMIC_HEAD_TITLE],
    ['Approved by:', data.approverName, FORM_CAMPUS_DIRECTOR_TITLE],
  ] as const
  const total = MONTHLY_COLUMNS.reduce((sum, column) => sum + column.width, 0)
  signatories.forEach(([label, name, title], position) => {
    const x = MONTH_X + (position * total) / 3
    box(doc, x, y, total / 3, 18)
    box(doc, x, y + 18, total / 3, SIGNATORY_HEIGHT - 18)
    fittedLine(doc, label, x + 5, y + 5, total / 3 - 10, { size: 10, font: 'Helvetica-Bold' })
    if (name) fittedLine(doc, name, x + 5, y + 41, total / 3 - 10, { size: 10, font: 'Helvetica-Bold' })
    fittedLine(doc, title, x + 5, y + 55, total / 3 - 10, { size: 9.5 })
  })

  if (!data.attachSheets) return
  data.rows.forEach((row, index) => {
    sheets[index].forEach((_, page) => {
      doc.addPage({ size: 'A4', margin: 0 })
      if (page === 0) doc.addNamedDestination(destination(index + 1))
      drawSheetPage(doc, head, row.sheet, sheets[index], page, index + 1)
    })
  })
}

const destination = (attachment: number) => `attachment-${attachment}`

/** The class's own monitoring form, drawn small in the evidence column. */
function drawThumbnail(
  doc: Doc,
  head: Letterhead,
  sheet: SheetData,
  pages: Block[][],
  x: number,
  y: number,
  width: number,
  attachment: number | undefined,
) {
  const caption = attachment === undefined ? 0 : 11
  const scale = Math.min((width - 6) / SHEET.width, (MONTH_ROW - 6 - caption) / SHEET.height)
  const left = x + (width - SHEET.width * scale) / 2
  const top = y + (MONTH_ROW - caption - SHEET.height * scale) / 2
  doc.save()
  doc
    .lineWidth(0.4)
    .strokeColor('#BBBBBB')
    .rect(left, top, SHEET.width * scale, SHEET.height * scale)
    .stroke()
  doc.translate(left, top).scale(scale)
  drawSheetPage(doc, head, sheet, pages, 0, attachment)
  doc.restore()
  if (attachment === undefined) return
  fittedLine(doc, `Attachment ${attachment}`, x + 4, y + MONTH_ROW - 11, width - 8, { size: 7.5, align: 'center' })
  // Tapping the small copy opens the full one.
  doc.goTo(x, y, width, MONTH_ROW, destination(attachment))
}

export function createFormDocument(title: string, author: string) {
  const doc = new PDFDocument({
    autoFirstPage: false,
    info: { Title: title, Author: author, Creator: 'PolyCheck' },
  })
  const chunks: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  const finish = () => {
    doc.end()
    return done
  }
  return { doc, finish }
}

/** A whole Class Monitoring Form as its own document. */
export function drawClassForm(doc: Doc, head: Letterhead, sheet: SheetData) {
  const pages = layoutSheetOnNewPage(doc, sheet)
  pages.forEach((_, index) => {
    if (index > 0) doc.addPage({ size: 'A4', margin: 0 })
    drawSheetPage(doc, head, sheet, pages, index)
  })
}

/** Measuring text needs a page to exist. */
function layoutSheetOnNewPage(doc: Doc, sheet: SheetData) {
  doc.addPage({ size: 'A4', margin: 0 })
  return layoutSheet(doc, sheet)
}

export function longDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return date
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(parsed)
}

/** `17:30` → `5:30 PM`. */
export function clockTime(time: string): string {
  const [hours, minutes] = time.split(':').map(Number)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return time
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`
}
