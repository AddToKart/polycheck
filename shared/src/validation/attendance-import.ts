import { z } from 'zod'
import { ATTENDANCE_IMPORT_LIMITS as LIMITS } from '../types/attendance-import'

const mark = z.enum(['present', 'late', 'absent', 'excused', 'incomplete', 'skip'])
const countedMark = z.enum(['present', 'late', 'absent', 'excused', 'incomplete'])
const id = z.string().min(1).max(100)
const columnIndex = z.number().int().min(0).max(LIMITS.columns - 1)
const source = z.enum(['excel', 'csv', 'pdf_text', 'scan'])

const rows = z
  .array(z.array(z.string().max(LIMITS.cellChars)).max(LIMITS.columns))
  .max(LIMITS.rows)

export const AttendanceImportTableSchema = z.strictObject({
  id,
  label: z.string().min(1).max(100),
  rows,
})

const slot = z.strictObject({
  date: z.string().max(10),
  startTime: z.string().max(5),
  endTime: z.string().max(5),
  sessionId: id.optional(),
})

export const AttendanceImportLayoutSchema = z.strictObject({
  headerRow: z.number().int().min(-1).max(LIMITS.rows - 1),
  studentNumberColumn: columnIndex.optional(),
  nameColumns: z.array(columnIndex).max(4),
  emailColumn: columnIndex.optional(),
  meetingColumns: z
    .array(z.strictObject({ column: columnIndex, slots: z.array(slot).min(1).max(6) }))
    .max(LIMITS.columns),
  totalColumns: z.array(z.strictObject({ column: columnIndex, mark: countedMark })).max(10),
})


export const AttendanceImportAnalyzeSchema = z.strictObject({
  tables: z.array(AttendanceImportTableSchema).min(1).max(LIMITS.tables),
  weekOneDate: z.string().max(10).optional(),
  headerRows: z.record(id, z.number().int().min(-1).max(LIMITS.rows - 1)).optional(),
  layouts: z.record(id, AttendanceImportLayoutSchema).optional(),
})

const boundedRecord = <T extends z.ZodType>(value: T, max: number) =>
  z
    .record(z.string().max(300), value)
    .refine((entries) => Object.keys(entries).length <= max, `At most ${max} entries are allowed`)

export const AttendanceImportPlanSchema = z.strictObject({
  fileName: z.string().min(1).max(200),
  fileSha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  source,
  tables: z
    .array(AttendanceImportTableSchema.extend({ layout: AttendanceImportLayoutSchema }).strict())
    .min(1)
    .max(LIMITS.tables),
  symbols: boundedRecord(mark, 200),
  studentChoices: boundedRecord(id, LIMITS.tables * LIMITS.rows),
  conflictChoices: boundedRecord(z.enum(['use_file', 'keep']), LIMITS.marks),
  useFileForNoCheckIn: z.boolean(),
  reviewedTableIds: z.array(id).max(LIMITS.tables),
})

export const AttendanceImportSaveSchema = z.strictObject({
  plan: AttendanceImportPlanSchema,
  checksum: z.string().regex(/^[0-9a-f]{64}$/),
})

export const AttendanceImportReadPageSchema = z.strictObject({
  imageDataUrl: z
    .string()
    .startsWith('data:image/')
    .max(Math.ceil((LIMITS.imageBytes * 4) / 3) + 100),
  pageNumber: z.number().int().min(1).max(LIMITS.aiPages),
  noticeVersion: z.string().min(1).max(20),
})
