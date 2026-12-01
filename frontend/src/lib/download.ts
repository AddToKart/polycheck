import type { AttendanceExportOptions, ClassRecordLayout } from '@polycheck/shared'
import { downloadAssistantFile, fetchAttendanceExportPreview } from '@/lib/api-client'

/** Saves a blob under a name, without leaving the page. */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

const part = (value: string) => value.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'file'

export type PhotoReportScope = { sessionId: string } | { sectionId: string } | { subjectId: string }

/** Which photos: a range of dates, or chosen classes of one section. */
export interface PhotoReportRange {
  from?: string
  to?: string
  sessionIds?: string[]
}

/** The server path of the class photo PDF for one session, section or subject. */
export function photoReportPath(scope: PhotoReportScope, range: PhotoReportRange = {}): string {
  const params = new URLSearchParams(scope as Record<string, string>)
  if (range.from) params.set('from', range.from)
  if (range.to) params.set('to', range.to)
  if (range.sessionIds?.length) params.set('sessionIds', range.sessionIds.join(','))
  return `/docs/proof-photos?${params.toString()}`
}

/** Downloads the PDF of class photos; the server's reason is thrown when there is nothing to export. */
export async function downloadPhotoReport(scope: PhotoReportScope, label: string, range: PhotoReportRange = {}) {
  const blob = await downloadAssistantFile(photoReportPath(scope, range))
  saveBlob(blob, `class-photos-${part(label)}.pdf`)
}

export async function downloadSubjectAttendance(subjectId: string, code: string) {
  const blob = await downloadAssistantFile(`/docs/subject-attendance/${encodeURIComponent(subjectId)}`)
  saveBlob(blob, `attendance-${part(code)}-all-records.csv`)
}

export type AttendanceExportFormat = 'csv' | 'pdf'
/** Export windows the section report supports; `all` is the whole semester. */
export type AttendanceExportRange = '7' | '30' | 'all'
export const ATTENDANCE_EXPORT_RANGES: Array<{ value: AttendanceExportRange; label: string }> = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: 'all', label: 'Whole semester' },
]

const rangeKey = (range: AttendanceExportRange) => (range === 'all' ? 'semester' : `last${range}days`)

/** Server path of one session's attendance export (every student, status and timestamp). */
export function sessionAttendancePath(sessionId: string, format: AttendanceExportFormat): string {
  return `/docs/session-attendance/${encodeURIComponent(sessionId)}?format=${format}`
}

export async function downloadSessionAttendance(
  sessionId: string,
  label: string,
  format: AttendanceExportFormat,
): Promise<void> {
  const blob = await downloadAssistantFile(sessionAttendancePath(sessionId, format))
  saveBlob(blob, `attendance-${part(label)}.${format}`)
}

/** Server path of one class's Class Monitoring Form. */
export const classMonitoringFormPath = (sessionId: string) =>
  `/monitoring-form/sessions/${encodeURIComponent(sessionId)}/pdf`

export async function downloadClassMonitoringForm(sessionId: string, label: string) {
  const blob = await downloadAssistantFile(classMonitoringFormPath(sessionId))
  saveBlob(blob, `class-monitoring-form-${part(label)}.pdf`)
}

export interface MonthlyFormOptions {
  month: string
  dateSubmitted: string
  attachSheets: boolean
}

/** Server path of a section's monthly Faculty Attendance Monitoring Form. */
export function monthlyMonitoringFormPath(sectionId: string, options: MonthlyFormOptions): string {
  const params = new URLSearchParams({ month: options.month, sheets: String(options.attachSheets) })
  if (options.dateSubmitted) params.set('submitted', options.dateSubmitted)
  return `/monitoring-form/sections/${encodeURIComponent(sectionId)}/pdf?${params.toString()}`
}

/** Server path of the month's classes as a spreadsheet. */
export const monthlyMonitoringCsvPath = (sectionId: string, month: string) =>
  `/monitoring-form/sections/${encodeURIComponent(sectionId)}/csv?${new URLSearchParams({ month }).toString()}`

export async function downloadMonthlyMonitoringCsv(sectionId: string, label: string, month: string) {
  const blob = await downloadAssistantFile(monthlyMonitoringCsvPath(sectionId, month))
  saveBlob(blob, `monitoring-form-${part(label)}-${month}.csv`)
}

/** Server path of the official class record under the chosen column headings. */
export function classRecordPath(sectionId: string, format: DocumentFormat, layout: ClassRecordLayout): string {
  const params = new URLSearchParams({ format })
  if (layout !== 'week') params.set('layout', layout)
  return `/docs/class-record/${encodeURIComponent(sectionId)}?${params.toString()}`
}

export type DocumentFormat = 'pdf' | 'docx' | 'csv'

export async function downloadMonthlyMonitoringForm(sectionId: string, label: string, options: MonthlyFormOptions) {
  // A month of classes with their photos is a larger file than other exports, so slow connections get longer.
  const blob = await downloadAssistantFile(monthlyMonitoringFormPath(sectionId, options), 120_000)
  saveBlob(blob, `monitoring-form-${part(label)}-${options.month}.pdf`)
}

/** Server path of one section's attendance report over a chosen range. */
export function sectionAttendancePath(
  sectionId: string,
  format: AttendanceExportFormat,
  range: AttendanceExportRange,
  options?: AttendanceExportOptions,
): string {
  const params = new URLSearchParams({ format, range })
  if (options) {
    params.set('layout', options.layout)
    params.set('details', options.details.join(','))
  }
  return `/docs/section-attendance/${encodeURIComponent(sectionId)}?${params.toString()}`
}

export async function downloadSectionAttendance(
  sectionId: string,
  label: string,
  format: AttendanceExportFormat,
  range: AttendanceExportRange,
  options?: AttendanceExportOptions,
): Promise<void> {
  const blob = await downloadAssistantFile(sectionAttendancePath(sectionId, format, range, options))
  saveBlob(blob, `attendance-${part(label)}-${rangeKey(range)}.${format}`)
}

export function loadAttendanceExportPreview(
  sectionId: string,
  range: AttendanceExportRange,
  options: AttendanceExportOptions,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ range, layout: options.layout, details: options.details.join(',') })
  return fetchAttendanceExportPreview(`/docs/section-attendance/${encodeURIComponent(sectionId)}/preview?${params}`, signal)
}
