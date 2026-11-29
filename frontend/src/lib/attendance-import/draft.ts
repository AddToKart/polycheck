import {
  ATTENDANCE_IMPORT_LIMITS as LIMITS,
  ATTENDANCE_IMPORT_UNCLEAR,
  type AttendanceImportAnalysis,
  type AttendanceImportFileResult,
  type AttendanceImportLayout,
  type AttendanceImportMark,
  type AttendanceImportPageReading,
  type AttendanceImportPlan,
  type AttendanceImportSlot,
  type AttendanceImportSource,
  type AttendanceImportTable,
  type AttendanceImportTotalColumn,
  type AttendanceImportUnclearCell,
} from '@polycheck/shared'

/** What the teacher is working on before anything is saved. It lives only in this browser tab. */

export interface DraftTable extends AttendanceImportTable {
  layout: AttendanceImportLayout
  /** Left out sheets and pages are not sent at all. */
  include: boolean
  /** The picture this table came from: exactly what was sent for AI reading, or the PDF page. */
  imageDataUrl?: string
  unclearCells: AttendanceImportUnclearCell[]
  warnings: string[]
}

export interface ImportDraft {
  fileName: string
  fileSha256?: string
  source: AttendanceImportSource
  tables: DraftTable[]
  symbols: Record<string, AttendanceImportMark>
  /** Symbols seen in the chosen columns, for the "what does this mean" list. */
  seenSymbols: Array<{ symbol: string; count: number }>
  schedule: AttendanceImportAnalysis['schedule']
  needsWeekOne: boolean
  studentChoices: Record<string, string>
  conflictChoices: Record<string, 'use_file' | 'keep'>
  useFileForNoCheckIn: boolean
  reviewedTableIds: string[]
}

const emptyLayout = (): AttendanceImportLayout => ({
  headerRow: -1,
  nameColumns: [],
  meetingColumns: [],
  totalColumns: [],
})

export function emptyDraft(fileName: string, source: AttendanceImportSource, fileSha256?: string): ImportDraft {
  return {
    fileName: fileName.slice(0, 200) || 'sheet',
    ...(fileSha256 ? { fileSha256 } : {}),
    source,
    tables: [],
    symbols: {},
    seenSymbols: [],
    schedule: [],
    needsWeekOne: false,
    studentChoices: {},
    conflictChoices: {},
    useFileForNoCheckIn: false,
    reviewedTableIds: [],
  }
}

export function draftTable(
  table: AttendanceImportTable,
  extra: Partial<Pick<DraftTable, 'imageDataUrl' | 'unclearCells' | 'warnings'>> = {},
): DraftTable {
  return { ...table, layout: emptyLayout(), include: true, unclearCells: [], warnings: [], ...extra }
}

export function draftFromFile(result: AttendanceImportFileResult): ImportDraft {
  const draft = emptyDraft(result.fileName, result.source, result.fileSha256)
  draft.tables = result.tables.map((table) =>
    draftTable(table, {
      // A text PDF keeps its page picture beside the table, for comparing.
      imageDataUrl: result.pages.find((page) => table.id === `page-${page.page}`)?.dataUrl,
    }),
  )
  return draft
}

/**
 * Puts an AI reading into the draft, replacing any earlier table for the same page. Once any page is read by
 * AI the whole import counts as scanned, so every included table must be compared before saving.
 */
export function addReading(draft: ImportDraft, reading: AttendanceImportPageReading, sentImage: string): ImportDraft {
  const table = draftTable(reading.table, {
    imageDataUrl: sentImage,
    unclearCells: reading.unclearCells,
    warnings: reading.warnings,
  })
  // The AI returns the headings as the first row.
  table.layout.headerRow = 0
  const others = draft.tables.filter((entry) => entry.id !== table.id)
  const order = (id: string) => Number(id.match(/\d+$/)?.[0] ?? 0)
  return {
    ...draft,
    source: 'scan',
    tables: [...others, table].sort((a, b) => order(a.id) - order(b.id)),
    studentChoices: withoutTable(draft.studentChoices, table.id),
    reviewedTableIds: draft.reviewedTableIds.filter((id) => id !== table.id),
  }
}

const withoutTable = (choices: Record<string, string>, tableId: string) =>
  Object.fromEntries(Object.entries(choices).filter(([key]) => !key.startsWith(`${tableId}:`)))

export const includedTables = (draft: ImportDraft) => draft.tables.filter((table) => table.include)

const plainTable = ({ id, label, rows }: DraftTable): AttendanceImportTable => ({ id, label, rows })

/** What to send for analysis. With `keepLayouts` the teacher's column choices are left alone. */
export function analyzeInput(draft: ImportDraft, options: { keepLayouts: boolean; weekOneDate?: string }) {
  const tables = includedTables(draft)
  return {
    tables: tables.map(plainTable),
    ...(options.weekOneDate ? { weekOneDate: options.weekOneDate } : {}),
    ...(options.keepLayouts
      ? { layouts: Object.fromEntries(tables.map((table) => [table.id, table.layout])) }
      : {}),
  }
}

/** Takes the server's guesses. A meaning the teacher already chose for a symbol is never overwritten. */
export function applyAnalysis(draft: ImportDraft, analysis: AttendanceImportAnalysis): ImportDraft {
  const symbols = { ...draft.symbols }
  for (const { symbol, mark } of analysis.symbols) {
    if (mark && !(symbol in symbols)) symbols[symbol] = mark
  }
  return {
    ...draft,
    tables: draft.tables.map((table) =>
      analysis.layouts[table.id] ? { ...table, layout: analysis.layouts[table.id] } : table,
    ),
    symbols,
    seenSymbols: analysis.symbols.map(({ symbol, count }) => ({ symbol, count })),
    schedule: analysis.schedule,
    needsWeekOne: analysis.needsWeekOne,
  }
}

export function buildPlan(draft: ImportDraft): AttendanceImportPlan {
  const tables = includedTables(draft)
  const ids = new Set(tables.map((table) => table.id))
  return {
    fileName: draft.fileName,
    ...(draft.fileSha256 ? { fileSha256: draft.fileSha256 } : {}),
    source: draft.source,
    tables: tables.map((table) => ({ ...plainTable(table), layout: table.layout })),
    symbols: draft.symbols,
    studentChoices: Object.fromEntries(
      Object.entries(draft.studentChoices).filter(([key]) => ids.has(key.slice(0, key.lastIndexOf(':')))),
    ),
    conflictChoices: draft.conflictChoices,
    useFileForNoCheckIn: draft.useFileForNoCheckIn,
    reviewedTableIds: draft.reviewedTableIds.filter((id) => ids.has(id)),
  }
}

export const updateTable = (draft: ImportDraft, tableId: string, change: (table: DraftTable) => DraftTable) => ({
  ...draft,
  tables: draft.tables.map((table) => (table.id === tableId ? change(table) : table)),
})

export function setCell(draft: ImportDraft, tableId: string, row: number, column: number, value: string): ImportDraft {
  return updateTable(draft, tableId, (table) => {
    const rows = table.rows.map((cells) => cells.slice())
    while (rows[row].length <= column) rows[row].push('')
    rows[row][column] = value.slice(0, LIMITS.cellChars)
    return { ...table, rows }
  })
}

export const unclearAt = (table: DraftTable, row: number, column: number) =>
  table.unclearCells.find((cell) => cell.row === row && cell.column === column)

export const unclearLeft = (table: DraftTable) =>
  table.rows.reduce(
    (total, row) => total + row.filter((value) => value.includes(ATTENDANCE_IMPORT_UNCLEAR)).length,
    0,
  )

export const columnCount = (table: Pick<AttendanceImportTable, 'rows'>) =>
  table.rows.reduce((max, row) => Math.max(max, row.length), 0)

export type ColumnRole =
  | 'ignore'
  | 'studentNumber'
  | 'name'
  | 'email'
  | 'meeting'
  | `total_${AttendanceImportTotalColumn['mark']}`

export const COLUMN_ROLE_LABELS: Record<ColumnRole, string> = {
  ignore: 'Leave out',
  meeting: 'Attendance',
  studentNumber: 'Student number',
  name: 'Name (or part of it)',
  email: 'School email',
  total_present: 'Total present (check only)',
  total_late: 'Total late (check only)',
  total_absent: 'Total absent (check only)',
  total_excused: 'Total excused (check only)',
  total_incomplete: 'Total incomplete (check only)',
}

export function columnRole(layout: AttendanceImportLayout, column: number): ColumnRole {
  if (layout.studentNumberColumn === column) return 'studentNumber'
  if (layout.emailColumn === column) return 'email'
  if (layout.nameColumns.includes(column)) return 'name'
  if (layout.meetingColumns.some((entry) => entry.column === column)) return 'meeting'
  const total = layout.totalColumns.find((entry) => entry.column === column)
  return total ? `total_${total.mark}` : 'ignore'
}

export const blankSlot = (schedule: ImportDraft['schedule']): AttendanceImportSlot => ({
  date: '',
  startTime: schedule[0]?.startTime ?? '',
  endTime: schedule[0]?.endTime ?? '',
})

/** One column has one job; a job that only one column can hold moves with it. */
export function setColumnRole(
  layout: AttendanceImportLayout,
  column: number,
  role: ColumnRole,
  schedule: ImportDraft['schedule'],
): AttendanceImportLayout {
  const next: AttendanceImportLayout = {
    headerRow: layout.headerRow,
    nameColumns: layout.nameColumns.filter((entry) => entry !== column),
    meetingColumns: layout.meetingColumns.filter((entry) => entry.column !== column),
    totalColumns: layout.totalColumns.filter((entry) => entry.column !== column),
    ...(layout.studentNumberColumn !== undefined && layout.studentNumberColumn !== column
      ? { studentNumberColumn: layout.studentNumberColumn }
      : {}),
    ...(layout.emailColumn !== undefined && layout.emailColumn !== column ? { emailColumn: layout.emailColumn } : {}),
  }
  if (role === 'studentNumber') next.studentNumberColumn = column
  else if (role === 'email') next.emailColumn = column
  else if (role === 'name') next.nameColumns = [...next.nameColumns, column].slice(-4)
  else if (role === 'meeting') {
    const previous = layout.meetingColumns.find((entry) => entry.column === column)
    next.meetingColumns = [...next.meetingColumns, previous ?? { column, slots: [blankSlot(schedule)] }].sort(
      (a, b) => a.column - b.column,
    )
  } else if (role.startsWith('total_')) {
    next.totalColumns = [
      ...next.totalColumns,
      { column, mark: role.slice('total_'.length) as AttendanceImportTotalColumn['mark'] },
    ].slice(-10)
  }
  return next
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Changing a date takes that weekday's class time from the section schedule. */
export function slotWithDate(
  slot: AttendanceImportSlot,
  date: string,
  schedule: ImportDraft['schedule'],
): AttendanceImportSlot {
  const parsed = new Date(`${date}T00:00:00Z`)
  const day = Number.isNaN(parsed.getTime()) ? undefined : DAYS[parsed.getUTCDay()]
  const match = schedule.find((entry) => entry.day === day)
  // The class chosen for the old date does not exist on the new one.
  return {
    date,
    startTime: match?.startTime ?? slot.startTime,
    endTime: match?.endTime ?? slot.endTime,
  }
}

export function setSlots(
  layout: AttendanceImportLayout,
  column: number,
  slots: AttendanceImportSlot[],
): AttendanceImportLayout {
  return {
    ...layout,
    meetingColumns: layout.meetingColumns.map((entry) => (entry.column === column ? { column, slots } : entry)),
  }
}

/** Picks one of two classes on a date, wherever the sheet mentions that date. */
export function chooseSession(
  draft: ImportDraft,
  date: string,
  session: { sessionId: string; startTime: string; endTime: string },
): ImportDraft {
  return {
    ...draft,
    tables: draft.tables.map((table) => ({
      ...table,
      layout: {
        ...table.layout,
        meetingColumns: table.layout.meetingColumns.map((entry) => ({
          column: entry.column,
          slots: entry.slots.map((slot) => (slot.date === date ? { date, ...session } : slot)),
        })),
      },
    })),
  }
}

/** Who a row is about, so a mark can still be matched to its student after scrolling sideways. */
export function rowLabel(table: DraftTable, row: number): string {
  const cells = table.rows[row] ?? []
  const name = table.layout.nameColumns
    .map((column) => (cells[column] ?? '').trim())
    .filter(Boolean)
    .join(', ')
  const number = table.layout.studentNumberColumn
  return name || (number === undefined ? '' : (cells[number] ?? '').trim())
}

export const headingOf = (table: DraftTable, column: number) =>
  (table.layout.headerRow >= 0 ? (table.rows[table.layout.headerRow]?.[column] ?? '') : '').trim() ||
  `Column ${column + 1}`
