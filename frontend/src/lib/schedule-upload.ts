/**
 * Reads the schedule workbook in the browser and shapes it into a preview request. Nothing is
 * uploaded as a file: only the cells of the template are sent, and the server checks them.
 */
import type { SchedulePreviewRequest, ScheduleTermInput } from '@polycheck/shared'
import {
  SCHEDULE_SHEET_NAME,
  ScheduleFileError,
  readScheduleSheet,
  type ScheduleFileContent,
  type SheetCell,
} from '@polycheck/shared/utils'
import { detectSpreadsheetKind } from './import/spreadsheet-parser'

export const SCHEDULE_TEMPLATE_PATH = '/templates/class-schedule-template.xlsx'
export const MAX_SCHEDULE_FILE_BYTES = 2 * 1024 * 1024

export async function readScheduleFile(file: File): Promise<ScheduleFileContent> {
  if (file.size > MAX_SCHEDULE_FILE_BYTES) {
    throw new ScheduleFileError('That file is larger than 2 MB. Use the schedule template.')
  }
  const kind = detectSpreadsheetKind(new Uint8Array(await file.slice(0, 4).arrayBuffer()))
  if (kind !== 'xlsx') {
    throw new ScheduleFileError('Choose the schedule template saved as an Excel workbook (.xlsx).')
  }
  let sheets: { sheet: string; data: SheetCell[][] }[]
  try {
    const { default: readXlsxFile } = await import('read-excel-file/browser')
    sheets = (await readXlsxFile(file)) as { sheet: string; data: SheetCell[][] }[]
  } catch {
    throw new ScheduleFileError('That workbook could not be read. Save it again in Excel and try once more.')
  }
  const sheet = sheets.find((entry) => entry.sheet === SCHEDULE_SHEET_NAME) ?? sheets[0]
  if (!sheet) throw new ScheduleFileError('That workbook has no sheets.')
  return readScheduleSheet(sheet.data)
}

export function toPreviewRequest(teacherId: string, content: ScheduleFileContent): SchedulePreviewRequest {
  return {
    teacherId,
    term: { semester: content.semester, schoolYear: content.schoolYear },
    ...(content.professorName ? { fileProfessorName: content.professorName } : {}),
    ...(content.professorEmail ? { fileProfessorEmail: content.professorEmail } : {}),
    rows: content.rows,
  }
}

export const SEMESTERS = ['1st Semester', '2nd Semester', 'Summer'] as const

/** `1st Semester AY 2026-2027` back into its two parts, for the manual class form. */
export function termInputFrom(label: string | null | undefined): ScheduleTermInput {
  const match = /^(.*?)\s+AY\s+(\d{4}-\d{4})$/.exec(label ?? '')
  return match ? { semester: match[1], schoolYear: match[2] } : { semester: '', schoolYear: '' }
}
