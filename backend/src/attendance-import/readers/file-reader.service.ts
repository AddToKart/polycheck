import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import {
  ATTENDANCE_IMPORT_LIMITS as LIMITS,
  parseCsvMatrix,
  type AttendanceImportFileResult,
  type AttendanceImportPageImage,
  type AttendanceImportTable,
} from '@polycheck/shared'
import { gridFromPdfPage, type PdfGrid, type PdfTextItem } from './pdf-grid'

const WORKER_PATH = join(__dirname, 'file-reader.worker.mjs')
const WORKER_TIMEOUT_MS = 45_000
const WORKER_MEMORY_MB = 384
/** Reading is CPU and memory heavy, so only a couple run at once and a short line may wait. */
const MAX_RUNNING = 2
const MAX_WAITING = 6

export type FileKind = 'xlsx' | 'pdf' | 'csv'

interface WorkbookResult {
  sheets: Array<{ name: string; rows: string[][] }>
  tooLarge: string[]
}

interface PdfResult {
  pages: Array<{ items: PdfTextItem[]; image: { dataUrl: string; width: number; height: number } }>
}

const WORKER_MESSAGES: Record<string, string> = {
  password: 'This PDF is protected by a password. Save an unprotected copy and upload that.',
  too_many_pages: `This PDF has more than ${LIMITS.pdfPages} pages. Split it into smaller files.`,
  unreadable: 'That file could not be read. Save it again and retry, or upload another format.',
}

const startsWith = (bytes: Buffer, ...signature: number[]) => signature.every((byte, index) => bytes[index] === byte)

/** The content decides what a file is; its name and declared type prove nothing. */
export function detectFileKind(bytes: Buffer, fileName: string): FileKind {
  if (startsWith(bytes, 0x25, 0x50, 0x44, 0x46, 0x2d)) return 'pdf'
  if (startsWith(bytes, 0x50, 0x4b, 0x03, 0x04)) return 'xlsx'
  if (startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0)) {
    throw new BadRequestException(
      'This is an old .xls file or a password-protected workbook. In Excel choose Save As, then Excel Workbook (.xlsx).',
    )
  }
  if (startsWith(bytes, 0xff, 0xd8) || startsWith(bytes, 0x89, 0x50, 0x4e, 0x47)) {
    throw new BadRequestException('This is a picture. Use "Add photo" so you can crop and cover it first.')
  }
  if (/\.(csv|tsv|txt)$/i.test(fileName) && !bytes.subarray(0, 4096).includes(0)) return 'csv'
  throw new BadRequestException('Upload an Excel (.xlsx), CSV or PDF file, or add a photo.')
}

@Injectable()
export class FileReaderService {
  private readonly logger = new Logger(FileReaderService.name)
  private running = 0
  private readonly waiting: Array<() => void> = []

  async read(bytes: Buffer, fileName: string): Promise<AttendanceImportFileResult> {
    if (bytes.length === 0) throw new BadRequestException('That file is empty.')
    if (bytes.length > LIMITS.fileBytes) {
      throw new BadRequestException('That file is larger than 8 MB. Split it into smaller files.')
    }
    const kind = detectFileKind(bytes, fileName)
    const base = { fileName, fileSha256: createHash('sha256').update(bytes).digest('hex') }
    if (kind === 'csv') return { ...base, ...this.readCsv(bytes) }
    if (kind === 'xlsx') return { ...base, ...(await this.readWorkbook(bytes)) }
    return { ...base, ...(await this.readPdf(bytes)) }
  }

  private readCsv(bytes: Buffer) {
    const rows = parseCsvMatrix(bytes.toString('utf8'))
    if (rows.length === 0) throw new BadRequestException('That CSV has no rows.')
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0)
    if (rows.length > LIMITS.rows || width > LIMITS.columns) {
      throw new BadRequestException(`A sheet can have at most ${LIMITS.rows} rows and ${LIMITS.columns} columns.`)
    }
    const table: AttendanceImportTable = {
      id: 'sheet-1',
      label: 'CSV',
      rows: rows.map((row) => row.map((value) => value.slice(0, LIMITS.cellChars))),
    }
    return { source: 'csv' as const, tables: [table], pages: [], warnings: [] }
  }

  private async readWorkbook(bytes: Buffer) {
    const result = await this.runWorker<WorkbookResult>('xlsx', bytes)
    const warnings = result.tooLarge.map(
      (name) =>
        `The sheet "${name}" was left out: a sheet can have at most ${LIMITS.rows} rows and ${LIMITS.columns} columns, and a file at most ${LIMITS.tables} sheets.`,
    )
    if (result.sheets.length === 0) {
      throw new BadRequestException(warnings[0] ?? 'That workbook has no data.')
    }
    return {
      source: 'excel' as const,
      tables: result.sheets.map((sheet, index) => ({ id: `sheet-${index + 1}`, label: sheet.name, rows: sheet.rows })),
      pages: [] as AttendanceImportPageImage[],
      warnings,
    }
  }

  private async readPdf(bytes: Buffer) {
    const result = await this.runWorker<PdfResult>('pdf', bytes)
    const pages = result.pages.map((page, index) => ({ page: index + 1, ...page.image }))
    const characters = result.pages.reduce(
      (total, page) => total + page.items.reduce((sum, item) => sum + item.str.trim().length, 0),
      0,
    )
    if (characters < 20) {
      return {
        source: 'scan' as const,
        tables: [],
        pages,
        warnings: ['This PDF is a scan: it has no text to read. Use AI reading on its pages.'],
      }
    }

    const tables: AttendanceImportTable[] = []
    const warnings: string[] = []
    let columns: PdfGrid['columns'] | undefined
    result.pages.forEach((page, index) => {
      const grid = gridFromPdfPage(page.items, columns)
      if (!grid) {
        warnings.push(`No table could be read from page ${index + 1}. Check the page, or use AI reading.`)
        return
      }
      columns = grid.columns
      const rows = grid.rows
        .slice(0, LIMITS.rows)
        .map((row) => row.slice(0, LIMITS.columns).map((value) => value.slice(0, LIMITS.cellChars)))
      if (grid.rows.length > LIMITS.rows) warnings.push(`Page ${index + 1} has too many rows; split the file.`)
      tables.push({ id: `page-${index + 1}`, label: `Page ${index + 1}`, rows })
      for (const warning of grid.warnings) warnings.push(`Page ${index + 1}: ${warning}`)
    })
    return { source: 'pdf_text' as const, tables, pages, warnings }
  }

  private async runWorker<T>(kind: 'xlsx' | 'pdf', bytes: Buffer): Promise<T> {
    await this.takeTurn()
    try {
      return await this.spawn<T>(kind, bytes)
    } finally {
      this.running -= 1
      this.waiting.shift()?.()
    }
  }

  private takeTurn(): Promise<void> {
    if (this.running < MAX_RUNNING) {
      this.running += 1
      return Promise.resolve()
    }
    if (this.waiting.length >= MAX_WAITING) {
      return Promise.reject(new ServiceUnavailableException('Many files are being read. Try again in a minute.'))
    }
    return new Promise((resolve) => {
      this.waiting.push(() => {
        this.running += 1
        resolve()
      })
    })
  }

  protected spawn<T>(kind: 'xlsx' | 'pdf', bytes: Buffer): Promise<T> {
    // A private copy, so its memory can be handed to the worker.
    const copy = new Uint8Array(bytes.length)
    copy.set(bytes)
    return new Promise<T>((resolve, reject) => {
      const worker = new Worker(WORKER_PATH, {
        workerData: { kind, bytes: copy.buffer, limits: LIMITS },
        transferList: [copy.buffer],
        resourceLimits: { maxOldGenerationSizeMb: WORKER_MEMORY_MB },
      })
      let settled = false
      const settle = (finish: () => void) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        void worker.terminate()
        finish()
      }
      const fail = (code: string, detail: string) =>
        settle(() => {
          this.logger.warn(`Could not read an uploaded ${kind} file (${code}): ${detail}`)
          reject(new BadRequestException(WORKER_MESSAGES[code] ?? WORKER_MESSAGES.unreadable))
        })
      const timer = setTimeout(() => fail('unreadable', 'timed out'), WORKER_TIMEOUT_MS)
      worker.once('message', (message: { ok: boolean; result?: T; code?: string; detail?: string }) => {
        if (message.ok) settle(() => resolve(message.result as T))
        else fail(message.code ?? 'unreadable', message.detail ?? '')
      })
      worker.once('error', (error) => fail('unreadable', error.message))
      worker.once('exit', (code) => fail('unreadable', `worker exited with code ${code}`))
    })
  }
}
