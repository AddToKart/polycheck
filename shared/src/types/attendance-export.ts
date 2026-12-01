export const ATTENDANCE_EXPORT_LAYOUTS = [
  { value: 'date', label: 'Class dates' },
  { value: 'week-date', label: 'Week and date' },
  { value: 'week', label: 'Weeks' },
  { value: 'meeting', label: 'Meeting numbers' },
  { value: 'summary', label: 'Totals only' },
] as const

export const ATTENDANCE_EXPORT_DETAILS = [
  { value: 'totals', label: 'Per-student totals' },
  { value: 'rate', label: 'Attendance percentage' },
  { value: 'legend', label: 'Status legend' },
  { value: 'notes', label: 'Class activity notes' },
  { value: 'signatures', label: 'Signature lines (PDF)' },
] as const

export type AttendanceExportLayout = (typeof ATTENDANCE_EXPORT_LAYOUTS)[number]['value']
export type AttendanceExportDetail = (typeof ATTENDANCE_EXPORT_DETAILS)[number]['value']

export interface AttendanceExportOptions {
  layout: AttendanceExportLayout
  details: AttendanceExportDetail[]
}

/** What a download holds when the professor has not chosen anything. */
export const DEFAULT_ATTENDANCE_EXPORT: AttendanceExportOptions = {
  layout: 'date',
  details: ['totals', 'rate', 'legend'],
}

export const ATTENDANCE_EXPORT_PRESETS: Array<{ label: string; options: AttendanceExportOptions }> = [
  { label: 'Weekly Register', options: { layout: 'week', details: ['totals', 'rate', 'legend', 'signatures'] } },
  { label: 'Session-by-Date', options: DEFAULT_ATTENDANCE_EXPORT },
  { label: 'Summary Report', options: { layout: 'summary', details: ['totals', 'rate', 'signatures'] } },
]

/** How the class record heads its attendance columns. */
export const CLASS_RECORD_LAYOUTS = [
  { value: 'week', label: 'Weeks (W1, W2, …)' },
  { value: 'date', label: 'Class dates' },
  { value: 'week-date', label: 'Week and date' },
] as const

export type ClassRecordLayout = (typeof CLASS_RECORD_LAYOUTS)[number]['value']

export interface AttendanceExportPreview {
  title: string
  context: string[]
  columns: string[]
  rows: string[][]
  studentCount: number
  meetingCount: number
  shownMeetings: number
  legend: string[]
  notes: string[]
  signatureLines: string[]
}
