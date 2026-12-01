// Reads one uploaded file off the main thread, so a large or hostile file cannot stall class check-ins. The
// parent gives it a memory cap and a timeout. It only turns bytes into raw cells, positioned text and page
// images; every decision about what they mean is made in TypeScript, where it is tested.
import { parentPort, workerData } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const { kind, bytes, limits } = workerData

class ReadError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

function cellText(value) {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10)
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  return String(value).replace(/\s+/g, ' ').trim()
}

/** Drops the empty rows and columns Excel pads sheets with, keeping every position before them. */
function trimMatrix(rows) {
  let height = rows.length
  while (height > 0 && rows[height - 1].every((cell) => cell === '')) height -= 1
  const kept = rows.slice(0, height)
  let width = 0
  for (const row of kept) {
    for (let column = row.length - 1; column >= width; column -= 1) {
      if (row[column] !== '') {
        width = column + 1
        break
      }
    }
  }
  return { width, rows: kept.map((row) => Array.from({ length: width }, (_, column) => row[column] ?? '')) }
}

async function readWorkbook() {
  const { default: readXlsxFile } = await import('read-excel-file/node')
  const sheets = await readXlsxFile(Buffer.from(bytes))
  const result = []
  const tooLarge = []
  let usedCells = 0
  for (const sheet of sheets) {
    const trimmed = trimMatrix(sheet.data.map((row) => row.map(cellText)))
    if (trimmed.rows.length === 0) continue
    // Cutting a sheet short would silently drop marks, so an oversized sheet is left out and named.
    const cellCount = trimmed.rows.length * trimmed.width
    const maxLength = limits.cellChars * (limits.strictCells ? 1 : 4)
    const oversized =
      trimmed.rows.length > limits.rows ||
      trimmed.width > limits.columns ||
      usedCells + cellCount > (limits.maxWorkbookCells ?? Infinity) ||
      trimmed.rows.some((row) => row.some((cell) => cell.length > maxLength))
    if (oversized || result.length >= limits.tables) tooLarge.push(sheet.sheet)
    else {
      usedCells += cellCount
      result.push({
        name: sheet.sheet,
        rows: trimmed.rows.map((row) => row.map((cell) => cell.slice(0, limits.cellChars))),
      })
    }
  }
  return { sheets: result, tooLarge }
}

async function readPdf() {
  const studentList = kind === 'student-pdf'
  const { createCanvas } = await import('@napi-rs/canvas')
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const root = dirname(require.resolve('pdfjs-dist/package.json'))
  // pdf.js wants these to end in a forward slash, on Windows too.
  const asset = (folder) => `${join(root, folder).replaceAll('\\', '/')}/`
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(join(root, 'legacy', 'build', 'pdf.worker.mjs')).href

  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    enableXfa: false,
    useSystemFonts: false,
    disableFontFace: true,
    isEvalSupported: false,
    standardFontDataUrl: asset('standard_fonts'),
    cMapUrl: asset('cmaps'),
    cMapPacked: true,
    // Scanners often store pages as JBIG2 or JPEG 2000, which need these decoders.
    wasmUrl: asset('wasm'),
    verbosity: 0,
  })
  let document
  try {
    document = await task.promise
  } catch (error) {
    throw new ReadError(error?.name === 'PasswordException' ? 'password' : 'unreadable')
  }
  try {
    if (document.numPages > limits.pdfPages) throw new ReadError('too_many_pages')
    const pages = []
    let textCharacters = 0
    let textItems = 0
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number)
      const natural = studentList ? undefined : page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      const items = []
      for (const item of content.items) {
        if (typeof item.str !== 'string' || !Array.isArray(item.transform) || item.str.trim() === '') continue
        // Master lists use the same PDF-space coordinates as the browser reader.
        const transform = natural ? pdfjs.Util.transform(natural.transform, item.transform) : item.transform
        items.push({ str: item.str, x: transform[4], y: transform[5], width: item.width ?? 0 })
        if (studentList) {
          textCharacters += item.str.length
          textItems += 1
          if (textCharacters > 2_000_000 || textItems > 150_000) throw new ReadError('student_pdf_limit')
        }
      }

      if (studentList) {
        pages.push({ items })
        page.cleanup()
        continue
      }
      const longSide = Math.max(natural.width, natural.height)
      const scale = Math.min(4, Math.max(0.1, limits.imageLongSide / longSide))
      const viewport = page.getViewport({ scale })
      const canvas = createCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)))
      const context = canvas.getContext('2d')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: context, viewport }).promise
      const image = await canvas.encode('jpeg', 78)
      pages.push({
        items,
        image: {
          dataUrl: `data:image/jpeg;base64,${image.toString('base64')}`,
          width: canvas.width,
          height: canvas.height,
        },
      })
      page.cleanup()
    }
    if (studentList) return readStudentTable(pages, textCharacters)
    return { pages }
  } finally {
    await task.destroy()
  }
}

function readStudentTable(pages, textCharacters) {
  if (textCharacters === 0) throw new ReadError('scanned_pdf')
  const { tableFromPdfPages, IMPORT_MAX_ROWS } = require('@polycheck/shared')
  const table = tableFromPdfPages(pages)
  if (table.rows.length === 0) throw new ReadError('no_pdf_students')
  if (
    table.rows.length > IMPORT_MAX_ROWS ||
    table.headers.length > limits.columns ||
    [table.headers, ...table.rows].some((row) => row.some((cell) => cell.length > limits.cellChars))
  ) {
    throw new ReadError('student_pdf_limit')
  }
  return table
}

try {
  const result = kind === 'xlsx' ? await readWorkbook() : await readPdf()
  parentPort.postMessage({ ok: true, result })
} catch (error) {
  parentPort.postMessage({
    ok: false,
    code: error instanceof ReadError ? error.code : 'unreadable',
    detail: String(error?.message ?? error).slice(0, 300),
  })
}
