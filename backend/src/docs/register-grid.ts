/**
 * The attendance grid shared by the section attendance report and the class record: one row per
 * student, one narrow column per class, totals at the end. A student is named once per sheet, and
 * the grid only splits when there are more classes than a landscape page can hold.
 */

export interface GridColumn {
  /** The shared heading above neighbouring columns, such as a month or a week. */
  band: string
  /** One or two short lines under the band. */
  label: string[]
  /** Drawn on a tinted heading, so online classes stand out. */
  online?: boolean
}

export interface GridRow {
  number: string
  name: string
  cells: string[]
  totals: string[]
}

export interface AttendanceGrid {
  columns: GridColumn[]
  /** Headings of the figures after the classes, such as P, L, A and Rate. */
  totals: string[]
  rows: GridRow[]
}

export interface GridPlace {
  x: number
  width: number
  /** Where a continuation page starts. */
  top: number
  /** Nothing is drawn below this line. */
  bottom: number
}

const NO_WIDTH = 20
const NUMBER_WIDTH = 72
const NAME_MIN = 112
const NAME_MAX = 190
const CLASS_MIN = 12.5
const CLASS_MAX = 30
const ROW_HEIGHT = 12.5
const BAND_HEIGHT = 11
const LABEL_HEIGHT = 17
const HEADER_HEIGHT = BAND_HEIGHT + LABEL_HEIGHT

const FONT = 'Helvetica'
const BOLD = 'Helvetica-Bold'
const INK = '#111111'
const HEADER_FILL = '#EFEAEA'
const ONLINE_FILL = '#FFF1A8'
const ZEBRA = '#F7F3F3'
const RULE = '#7A7A7A'
const HAIRLINE = '#C4C4C4'

const totalWidth = (header: string) => (header.length > 2 ? Math.max(34, header.length * 5.4 + 8) : 17)

/** How the columns share the page: how many classes fit in one part, and every width. */
export function planGrid(columnCount: number, totals: string[], width: number) {
  const totalsWidth = totals.reduce((sum, header) => sum + totalWidth(header), 0)
  const spare = width - NO_WIDTH - NUMBER_WIDTH - NAME_MIN - totalsWidth
  const perPart = Math.max(1, Math.floor(spare / CLASS_MIN))
  const parts: Array<[number, number]> = []
  if (columnCount === 0) parts.push([0, 0])
  else {
    // Parts are evened out, so a long term does not end on a nearly empty sheet.
    const count = Math.ceil(columnCount / perPart)
    const each = Math.ceil(columnCount / count)
    for (let start = 0; start < columnCount; start += each) parts.push([start, Math.min(columnCount, start + each)])
  }
  const widest = Math.max(...parts.map(([start, end]) => end - start))
  const classWidth = widest ? Math.min(CLASS_MAX, Math.max(CLASS_MIN, spare / widest)) : 0
  const nameWidth = Math.min(
    NAME_MAX,
    Math.max(NAME_MIN, width - NO_WIDTH - NUMBER_WIDTH - totalsWidth - widest * classWidth),
  )
  return { parts, classWidth, nameWidth, totalWidths: totals.map(totalWidth) }
}

/**
 * Draws the whole grid from `startY`, adding pages as needed, and returns where it ended. Totals
 * are printed on the last part only, beside the last classes they add up.
 */
export function drawAttendanceGrid(
  doc: PDFKit.PDFDocument,
  grid: AttendanceGrid,
  place: GridPlace,
  startY: number,
): number {
  const plan = planGrid(grid.columns.length, grid.totals, place.width)
  let y = startY

  plan.parts.forEach(([start, end], part) => {
    const columns = grid.columns.slice(start, end)
    const last = part === plan.parts.length - 1
    const totals = last ? grid.totals : []
    const totalWidths = last ? plan.totalWidths : []
    const width =
      NO_WIDTH +
      NUMBER_WIDTH +
      plan.nameWidth +
      columns.length * plan.classWidth +
      totalWidths.reduce((sum, value) => sum + value, 0)
    const left = place.x + Math.max(0, (place.width - width) / 2)
    const header = () => {
      drawHeader(doc, left, y, columns, plan.classWidth, plan.nameWidth, totals, totalWidths, width)
      y += HEADER_HEIGHT
    }
    const newPage = () => {
      doc.addPage()
      y = place.top
    }

    if (part > 0) newPage()
    header()
    grid.rows.forEach((row, index) => {
      if (y + ROW_HEIGHT > place.bottom) {
        newPage()
        header()
      }
      if (index % 2 === 1) doc.rect(left, y, width, ROW_HEIGHT).fillColor(ZEBRA).fill()
      let x = left
      const cell = (value: string, cellWidth: number, align: 'left' | 'center', size = 6.5, bold = false) => {
        if (value) {
          doc
            .font(bold ? BOLD : FONT)
            .fontSize(size)
            .fillColor(INK)
            .text(value, x + 2, y + 3.4, {
              width: cellWidth - 4,
              height: ROW_HEIGHT - 3,
              lineBreak: false,
              ellipsis: true,
              align,
            })
        }
        doc.rect(x, y, cellWidth, ROW_HEIGHT).lineWidth(0.4).strokeColor(HAIRLINE).stroke()
        x += cellWidth
      }
      cell(String(index + 1), NO_WIDTH, 'center')
      cell(row.number, NUMBER_WIDTH, 'left')
      cell(row.name, plan.nameWidth, 'left')
      for (let position = start; position < end; position += 1) {
        const value = row.cells[position] ?? ''
        // Absences are what a reader looks for.
        cell(value, plan.classWidth, 'center', 6.5, value === 'A')
      }
      totals.forEach((_, position) => cell(row.totals[position] ?? '', totalWidths[position], 'center'))
      y += ROW_HEIGHT
    })
  })
  return y
}

function drawHeader(
  doc: PDFKit.PDFDocument,
  left: number,
  y: number,
  columns: GridColumn[],
  classWidth: number,
  nameWidth: number,
  totals: string[],
  totalWidths: number[],
  width: number,
) {
  doc.rect(left, y, width, HEADER_HEIGHT).fillColor(HEADER_FILL).fill()
  const frame = (x: number, top: number, boxWidth: number, height: number) =>
    doc.rect(x, top, boxWidth, height).lineWidth(0.5).strokeColor(RULE).stroke()
  const write = (value: string, x: number, top: number, boxWidth: number, align: 'left' | 'center', size = 6.5) => {
    let fitted = size
    doc.font(BOLD).fontSize(fitted)
    while (fitted > 4.5 && doc.widthOfString(value) > boxWidth - 2) {
      fitted -= 0.25
      doc.fontSize(fitted)
    }
    doc.fillColor(INK).text(value, x + 1, top, { width: boxWidth - 2, height: fitted + 3, lineBreak: false, align })
  }

  let x = left
  for (const [title, boxWidth, align] of [
    ['No.', NO_WIDTH, 'center'],
    ['Student Number', NUMBER_WIDTH, 'left'],
    ['Full Name', nameWidth, 'left'],
  ] as const) {
    write(align === 'left' ? ` ${title}` : title, x, y + HEADER_HEIGHT / 2 - 3.5, boxWidth, align)
    frame(x, y, boxWidth, HEADER_HEIGHT)
    x += boxWidth
  }

  // Tints first, so no tint covers a line already drawn.
  columns.forEach((column, index) => {
    if (column.online) {
      doc
        .rect(x + index * classWidth, y + BAND_HEIGHT, classWidth, LABEL_HEIGHT)
        .fillColor(ONLINE_FILL)
        .fill()
    }
  })
  for (let index = 0; index < columns.length;) {
    let next = index + 1
    while (next < columns.length && columns[next].band === columns[index].band) next += 1
    const bandWidth = (next - index) * classWidth
    write(columns[index].band, x + index * classWidth, y + 2.5, bandWidth, 'center')
    frame(x + index * classWidth, y, bandWidth, BAND_HEIGHT)
    index = next
  }
  columns.forEach((column) => {
    const lines = column.label.slice(0, 2)
    const first = y + BAND_HEIGHT + (lines.length > 1 ? 2 : 5)
    lines.forEach((line, row) => write(line, x, first + row * 7, classWidth, 'center', 6))
    frame(x, y + BAND_HEIGHT, classWidth, LABEL_HEIGHT)
    x += classWidth
  })

  totals.forEach((title, index) => {
    write(title, x, y + HEADER_HEIGHT / 2 - 3.5, totalWidths[index], 'center')
    frame(x, y, totalWidths[index], HEADER_HEIGHT)
    x += totalWidths[index]
  })
}
