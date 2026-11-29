/**
 * Importing a teacher's own attendance sheet (plan/attendance-import-plan.md). The server reads, matches and
 * saves; both apps only show what it returns and send back the teacher's choices.
 */

/** What one cell in the teacher's sheet can be recorded as. `skip` records nothing. */
export type AttendanceImportMark = 'present' | 'late' | 'absent' | 'excused' | 'incomplete' | 'skip'

export const ATTENDANCE_IMPORT_MARKS: readonly AttendanceImportMark[] = [
  'present',
  'late',
  'absent',
  'excused',
  'incomplete',
  'skip',
]

export const ATTENDANCE_IMPORT_MARK_LABELS: Record<AttendanceImportMark, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  excused: 'Excused',
  incomplete: 'Incomplete',
  skip: 'Skip (record nothing)',
}

/** A cell the reader could not make out. It blocks saving until the teacher fixes or clears it. */
export const ATTENDANCE_IMPORT_UNCLEAR = '?'

export const ATTENDANCE_IMPORT_LIMITS = {
  fileBytes: 8 * 1024 * 1024,
  pdfPages: 20,
  /** Images one import may send to AI reading. */
  aiPages: 10,
  /** Size of one prepared image sent for AI reading. */
  imageBytes: 2 * 1024 * 1024,
  /** Longest side of a prepared image, in pixels. */
  imageLongSide: 2200,
  tables: 20,
  rows: 300,
  columns: 80,
  cellChars: 80,
  meetings: 60,
  marks: 6000,
} as const

export const AI_SHEET_READING_SETTING = 'ai_sheet_reading_enabled'
export const AI_VISION_MODEL_SETTING = 'ai_vision_model'
export const AI_VISION_BASE_URL_SETTING = 'ai_vision_base_url'
export const AI_VISION_API_KEY_SETTING = 'ai_vision_api_key'

/**
 * Shown before a page is sent for AI reading, on web and in the app. It is separate from the assistant terms
 * on purpose: changing those would lock older app versions out of the assistant.
 * Mirrored in `polycheck_mobile/lib/src/core/utils/attendance_import_notice.dart` (parity test).
 */
export const AI_SHEET_NOTICE_VERSION = '2026-11-28'
export const AI_SHEET_NOTICE_POINTS: readonly string[] = [
  'The page image you prepare is sent to an AI service outside PolyCheck, which reads it into rows and columns.',
  'Anything visible in the image is sent. Cover or crop out signatures, grades and anything else attendance does not need.',
  'PolyCheck does not keep the image. The AI service handles it under its own rules, which PolyCheck does not control.',
  'AI reading can be wrong, even when both of its readings agree. Compare every page with the image before saving.',
]
export const AI_SHEET_NOTICE_CONFIRMATION =
  'I am allowed to send this page, and I covered what is not needed.'

export type AttendanceImportSource = 'excel' | 'csv' | 'pdf_text' | 'scan'

/** One sheet or page, exactly as read. The header is chosen later, so every row is kept. */
export interface AttendanceImportTable {
  id: string
  /** Sheet name or "Page 2". */
  label: string
  rows: string[][]
}

export interface AttendanceImportPageImage {
  page: number
  /** `data:image/jpeg;base64,…` */
  dataUrl: string
  width: number
  height: number
}

export interface AttendanceImportFileResult {
  source: AttendanceImportSource
  fileName: string
  fileSha256: string
  /** Empty for a scanned PDF, which has no text to read. */
  tables: AttendanceImportTable[]
  /** PDF pages drawn as images, for comparing and for AI reading. */
  pages: AttendanceImportPageImage[]
  warnings: string[]
}

export interface AttendanceImportCapabilities {
  aiReading: {
    enabled: boolean
    /** Why it is off, in words the teacher can act on. */
    reason?: string
    /** The host that would receive the image. */
    provider?: string
    model?: string
    pagesPerDay: number
    pagesUsedToday: number
  }
  noticeVersion: string
}

export interface AttendanceImportUnclearCell {
  row: number
  column: number
  /** What each of the two readings saw. */
  readings: [string, string]
}

export interface AttendanceImportPageReading {
  table: AttendanceImportTable
  unclearCells: AttendanceImportUnclearCell[]
  warnings: string[]
  model: string
  provider: string
  pagesUsedToday: number
  pagesPerDay: number
}

/** One class meeting that a column of the sheet stands for. */
export interface AttendanceImportSlot {
  /** `YYYY-MM-DD` on the campus calendar. */
  date: string
  startTime: string
  endTime: string
  /** Chosen when that date already has more than one class. */
  sessionId?: string
}

export interface AttendanceImportMeetingColumn {
  column: number
  /** Two or more meetings read a cell such as `P/A` in order. */
  slots: AttendanceImportSlot[]
}

export interface AttendanceImportTotalColumn {
  column: number
  mark: Exclude<AttendanceImportMark, 'skip'>
}

export interface AttendanceImportLayout {
  /** Row index of the column headings, or -1 when the table has none. Rows after it are students. */
  headerRow: number
  studentNumberColumn?: number
  /** Joined in order, so split "Last name" and "First name" columns work. */
  nameColumns: number[]
  emailColumn?: number
  meetingColumns: AttendanceImportMeetingColumn[]
  /** Used only to check the reading against the sheet's own counts. */
  totalColumns: AttendanceImportTotalColumn[]
}

export interface AttendanceImportPlanTable extends AttendanceImportTable {
  layout: AttendanceImportLayout
}

export interface AttendanceImportPlan {
  fileName: string
  fileSha256?: string
  source: AttendanceImportSource
  tables: AttendanceImportPlanTable[]
  /** Meaning of each mark found in the sheet, keyed by `attendanceImportSymbol`. */
  symbols: Record<string, AttendanceImportMark>
  /** Teacher's pick for a row, keyed by `attendanceImportRowKey`: a student id, or `skip`. */
  studentChoices: Record<string, string>
  /** Teacher's decision per conflicting mark, keyed by the cell key in the preview. */
  conflictChoices: Record<string, 'use_file' | 'keep'>
  /** Use the file wherever the student was only marked absent for never checking in. */
  useFileForNoCheckIn: boolean
  /** Tables the teacher compared with their image. Required for every table of a scan. */
  reviewedTableIds: string[]
}

export type AttendanceImportRowStatus =
  | 'matched'
  /** Found by name only: the teacher must confirm it. */
  | 'confirm'
  | 'ambiguous'
  | 'not_found'
  | 'skipped'

export interface AttendanceImportStudentRef {
  studentId: string
  fullName: string
  studentNumber: string | null
}

export interface AttendanceImportRowResult {
  key: string
  tableId: string
  rowIndex: number
  fileStudentNumber: string
  fileName: string
  fileEmail: string
  status: AttendanceImportRowStatus
  matchedBy?: 'student_number' | 'email' | 'name' | 'teacher'
  student?: AttendanceImportStudentRef
  /** Possible students for a row that needs a decision. */
  candidates: AttendanceImportStudentRef[]
}

export type AttendanceImportMeetingAction = 'existing' | 'create' | 'blocked'

export interface AttendanceImportMeetingResult {
  key: string
  date: string
  startTime: string
  endTime: string
  sessionId?: string
  action: AttendanceImportMeetingAction
  reason?: string
  /** Classes already on that date, when the teacher has to pick one. */
  choices?: Array<{ sessionId: string; startTime: string; endTime: string }>
}

export type AttendanceImportCellAction =
  | 'create'
  | 'fill'
  | 'update'
  | 'same'
  | 'conflict'
  | 'locked'
  | 'blocked'

export interface AttendanceImportCellResult {
  key: string
  studentId: string
  meetingKey: string
  mark: Exclude<AttendanceImportMark, 'skip'>
  action: AttendanceImportCellAction
  currentStatus?: string
  /** The current record is only "absent because they never checked in". */
  noCheckIn?: boolean
  reason?: string
}

export type AttendanceImportProblemCode =
  | 'no_tables'
  | 'no_identity_column'
  | 'no_meeting_columns'
  | 'invalid_date'
  | 'future_date'
  | 'invalid_time'
  | 'duplicate_meeting'
  | 'choose_session'
  | 'unclear_cell'
  | 'unmapped_symbol'
  | 'cell_split_mismatch'
  | 'row_needs_student'
  | 'conflicting_rows'
  | 'table_not_reviewed'
  | 'too_large'
  | 'nothing_to_save'

/** Something that blocks saving. */
export interface AttendanceImportProblem {
  code: AttendanceImportProblemCode
  message: string
  tableId?: string
  rowIndex?: number
  column?: number
}

export interface AttendanceImportSummary {
  newClasses: number
  create: number
  fill: number
  update: number
  same: number
  keptConflicts: number
  openConflicts: number
  noCheckInConflicts: number
  locked: number
  blocked: number
  skippedRows: number
}

export interface AttendanceImportPreview {
  rows: AttendanceImportRowResult[]
  meetings: AttendanceImportMeetingResult[]
  cells: AttendanceImportCellResult[]
  problems: AttendanceImportProblem[]
  warnings: string[]
  summary: AttendanceImportSummary
  roster: AttendanceImportStudentRef[]
  /** Enrolled students who appear nowhere in the file. Nothing is recorded for them. */
  notInFile: AttendanceImportStudentRef[]
  canSave: boolean
  /** Sent back on save; saving is refused if anything changed since. */
  checksum: string
}

export interface AttendanceImportAnalyzeInput {
  tables: AttendanceImportTable[]
  /** Monday of week 1, for headings such as "W3" or "Week 3". */
  weekOneDate?: string
  /** Header rows the teacher chose, by table id. */
  headerRows?: Record<string, number>
  /** Columns the teacher already set, by table id. They are kept, and the symbols are collected from them. */
  layouts?: Record<string, AttendanceImportLayout>
}

export interface AttendanceImportSymbolSuggestion {
  symbol: string
  count: number
  /** Absent when the symbol means different things to different teachers. */
  mark?: AttendanceImportMark
}

export interface AttendanceImportAnalysis {
  layouts: Record<string, AttendanceImportLayout>
  symbols: AttendanceImportSymbolSuggestion[]
  /** Headings that name a week, so a week 1 date is needed. */
  needsWeekOne: boolean
  /** The section's weekly meetings, for filling in times. */
  schedule: Array<{ day: string; startTime: string; endTime: string }>
}

export interface AttendanceImportHistoryEntry {
  id: string
  fileName: string
  source: AttendanceImportSource
  aiModel: string | null
  createdAt: string
  createdByName: string
  createdRecords: number
  updatedRecords: number
  createdSessions: number
  undoneAt: string | null
}

export interface AttendanceImportCommitResult {
  importId: string
  createdRecords: number
  updatedRecords: number
  createdSessions: number
}

export interface AttendanceImportUndoResult {
  removedRecords: number
  restoredRecords: number
  removedSessions: number
  /** Records changed after the import, left exactly as they are. */
  keptRecords: number
}

/** One spelling per mark, so "p", " P " and "P." are the same symbol. */
export function attendanceImportSymbol(value: string): string {
  return value.trim().replace(/\.+$/, '').replace(/\s+/g, ' ').toUpperCase()
}

export function attendanceImportRowKey(tableId: string, rowIndex: number): string {
  return `${tableId}:${rowIndex}`
}
