export const ATTENDANCE_EXPORT_LAYOUTS = [
  { value: 'week', label: 'Week only' },
  { value: 'date', label: 'Date only' },
  { value: 'week-date', label: 'Week and date' },
  { value: 'meeting', label: 'Meeting number' },
  { value: 'summary', label: 'Summary only' },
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

export const ATTENDANCE_EXPORT_PRESETS: Array<{ label: string; options: AttendanceExportOptions }> = [
  { label: 'Weekly Register', options: { layout: 'week', details: ['totals', 'rate', 'legend', 'signatures'] } },
  { label: 'Session-by-Date', options: { layout: 'date', details: ['totals', 'rate', 'legend'] } },
  { label: 'Summary Report', options: { layout: 'summary', details: ['totals', 'rate', 'signatures'] } },
]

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
