// Measures how accurately a real vision model reads attendance sheets, using generated sheets with known
// answers. It runs the same prompt, double reading and comparison as the server, and reports every wrong cell
// that was NOT flagged: those are the ones a professor could miss.
//
// All names and numbers are made up. Each sheet is read twice, so it costs two requests.
//
//   cd backend && npm run build
//   AI_VISION_BASE_URL=... AI_VISION_MODEL=... AI_VISION_API_KEY=... node scripts/sheet-reading-accuracy.mjs
//
// Put the key in your shell or an untracked .env; never commit it. Options:
//   --sheets <n>   how many sheets (default 6)
//   --out <dir>    also save the generated pictures there, to look at them
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { createCanvas } = require('@napi-rs/canvas')

let logic
try {
  logic = require('../dist/attendance-import/logic/reading.js')
} catch {
  console.error('Build the server first: npm run build')
  process.exit(2)
}

const option = (name, fallback) => {
  const at = process.argv.indexOf(name)
  return at > 0 ? process.argv[at + 1] : fallback
}
const base = (process.env.AI_VISION_BASE_URL ?? '').replace(/\/+$/, '')
const model = process.env.AI_VISION_MODEL ?? ''
const key = process.env.AI_VISION_API_KEY ?? ''
if (!base || !model || !key) {
  console.error('Set AI_VISION_BASE_URL, AI_VISION_MODEL and AI_VISION_API_KEY.')
  process.exit(2)
}
const sheetCount = Math.max(1, Math.min(20, Number(option('--sheets', 6)) || 6))
const outDir = option('--out', '')
if (outDir) mkdirSync(outDir, { recursive: true })

// A seeded generator, so a rerun draws the same sheets and results are comparable.
let seed = 20261128
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const pick = (values) => values[Math.floor(random() * values.length)]

const SURNAMES = ['Alonzo', 'Bautista', 'Castillo', 'Domingo', 'Escudero', 'Fajardo', 'Gatchalian', 'Hilario', 'Ignacio', 'Javier', 'Lacson', 'Manalo', 'Nolasco', 'Ocampo', 'Pangilinan', 'Quiambao', 'Rosales', 'Salonga', 'Tolentino', 'Umali', 'Villamor', 'Yambao', 'Zamora']
const GIVEN = ['Ana', 'Ben', 'Carla', 'Dino', 'Ella', 'Francis', 'Gia', 'Hans', 'Ivy', 'Joel', 'Kara', 'Liam', 'Mara', 'Noel', 'Olive', 'Paolo']

const VARIANTS = [
  { name: 'clean print', rows: 15, columns: 6, tilt: 0, blur: 0, handwritten: false },
  { name: 'many weeks', rows: 20, columns: 14, tilt: 0, blur: 0, handwritten: false },
  { name: 'handwritten marks', rows: 15, columns: 8, tilt: 0, blur: 0, handwritten: true },
  { name: 'tilted photo', rows: 15, columns: 8, tilt: 3.5, blur: 0, handwritten: true },
  { name: 'blurred photo', rows: 15, columns: 8, tilt: 1, blur: 1.4, handwritten: false },
  { name: 'many blanks', rows: 18, columns: 10, tilt: 1.5, blur: 0.6, handwritten: true, blanks: 0.4 },
]

function makeSheet(variant) {
  const headers = ['No.', 'Student No.', 'Name', ...Array.from({ length: variant.columns }, (_, i) => `${8 + Math.floor((i * 7 + 3) / 31)}/${((i * 7 + 3) % 31) + 1}`)]
  const rows = Array.from({ length: variant.rows }, (_, r) => [
    String(r + 1),
    `2024-${String(90000 + Math.floor(random() * 9000)).padStart(5, '0')}-MN-0`,
    `${SURNAMES[r % SURNAMES.length]}, ${pick(GIVEN)}`,
    ...Array.from({ length: variant.columns }, () => (random() < (variant.blanks ?? 0.12) ? '' : pick(['P', 'P', 'P', 'P', 'A', 'L', 'E']))),
  ])
  return { headers, rows }
}

async function draw(variant, sheet) {
  const widths = [44, 190, 230, ...Array.from({ length: variant.columns }, () => 62)]
  const rowHeight = 38
  const width = widths.reduce((a, b) => a + b, 0) + 80
  const height = rowHeight * (sheet.rows.length + 1) + 170
  const flat = createCanvas(width, height)
  const g = flat.getContext('2d')
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, width, height)
  g.fillStyle = '#111111'
  g.font = 'bold 24px sans-serif'
  g.fillText('ATTENDANCE RECORD (generated sample data)', 40, 46)
  const cell = (text, column, row, handwritten) => {
    const x = 40 + widths.slice(0, column).reduce((a, b) => a + b, 0)
    const y = 80 + row * rowHeight
    g.strokeStyle = '#555555'
    g.strokeRect(x, y, widths[column], rowHeight)
    if (!text) return
    g.save()
    g.translate(x + (column < 3 ? 8 : widths[column] / 2), y + rowHeight / 2 + 7)
    if (handwritten) {
      g.rotate((random() - 0.5) * 0.35)
      g.translate((random() - 0.5) * 10, (random() - 0.5) * 6)
      g.fillStyle = '#1a2a6c'
      g.font = `italic ${20 + Math.floor(random() * 6)}px "Comic Sans MS", cursive`
    } else {
      g.fillStyle = '#111111'
      g.font = `${row === 0 ? 'bold ' : ''}18px sans-serif`
    }
    g.textAlign = column < 3 ? 'left' : 'center'
    g.fillText(text, 0, 0)
    g.restore()
  }
  sheet.headers.forEach((text, column) => cell(text, column, 0, false))
  sheet.rows.forEach((row, r) => row.forEach((text, column) => cell(text, column, r + 1, variant.handwritten && column >= 3)))
  g.fillText('Prepared by: ____________________', 40, height - 40)

  const scale = Math.min(1, 2200 / Math.max(width, height))
  const photo = createCanvas(Math.round(width * scale), Math.round(height * scale))
  const p = photo.getContext('2d')
  p.fillStyle = '#d8d4cc'
  p.fillRect(0, 0, photo.width, photo.height)
  if (variant.blur) p.filter = `blur(${variant.blur}px)`
  p.translate(photo.width / 2, photo.height / 2)
  p.rotate((variant.tilt * Math.PI) / 180)
  const fit = variant.tilt ? 0.92 : 1
  p.drawImage(flat, (-width * scale * fit) / 2, (-height * scale * fit) / 2, width * scale * fit, height * scale * fit)
  return photo.encode('jpeg', 82)
}

async function transcribe(dataUrl) {
  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'user-agent': 'polycheck/1.0' },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: Number(process.env.AI_SHEET_MAX_OUTPUT_TOKENS) || 12_000,
      messages: [
        { role: 'system', content: logic.SHEET_PROMPT },
        { role: 'user', content: [{ type: 'text', text: 'Transcribe this attendance sheet.' }, { type: 'image_url', image_url: { url: dataUrl } }] },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  })
  if (!response.ok) throw new Error(`the provider answered ${response.status}: ${(await response.text()).slice(0, 200)}`)
  const body = await response.json()
  if (body.choices?.[0]?.finish_reason === 'length') throw new Error('the reply was cut off')
  return logic.parseSheetReply(body.choices?.[0]?.message?.content ?? '')
}

const same = (a, b) => String(a ?? '').trim().toUpperCase() === String(b ?? '').trim().toUpperCase()
const totals = { sheets: 0, failed: 0, marks: 0, right: 0, flagged: 0, silent: 0, invented: 0, missingRows: 0, extraRows: 0 }

for (let index = 0; index < sheetCount; index += 1) {
  const variant = VARIANTS[index % VARIANTS.length]
  const truth = makeSheet(variant)
  const picture = await draw(variant, truth)
  if (outDir) writeFileSync(join(outDir, `sheet-${index + 1}.jpg`), picture)
  const dataUrl = `data:image/jpeg;base64,${picture.toString('base64')}`
  totals.sheets += 1
  let merged
  try {
    const [first, second] = await Promise.all([transcribe(dataUrl), transcribe(dataUrl)])
    merged = logic.mergeReadings(first, second)
  } catch (error) {
    totals.failed += 1
    console.log(`Sheet ${index + 1} (${variant.name}): REFUSED - ${error.message}`)
    continue
  }
  const read = merged.rows.slice(1)
  const byNumber = new Map(read.map((row) => [String(row[1]).trim().toUpperCase(), row]))
  const silent = []
  let flagged = 0
  let right = 0
  let marks = 0
  let missing = 0
  truth.rows.forEach((expected, r) => {
    // Rows are found by student number, falling back to position.
    const actual = byNumber.get(expected[1]) ?? (read.length === truth.rows.length ? read[r] : undefined)
    if (!actual) {
      missing += 1
      return
    }
    for (let column = 1; column < expected.length; column += 1) {
      if (column === 2) continue
      marks += 1
      const got = actual[column] ?? ''
      if (String(got).includes('?')) flagged += 1
      else if (same(got, expected[column])) right += 1
      else {
        silent.push(`row ${r + 1} ${truth.headers[column]}: sheet "${expected[column]}" read "${got}"`)
        if (expected[column] === '') totals.invented += 1
      }
    }
  })
  totals.marks += marks
  totals.right += right
  totals.flagged += flagged
  totals.silent += silent.length
  totals.missingRows += missing
  totals.extraRows += Math.max(0, read.length - (truth.rows.length - missing))
  console.log(`Sheet ${index + 1} (${variant.name}): ${right}/${marks} right, ${flagged} flagged "?", ${silent.length} WRONG AND NOT FLAGGED, ${missing} rows missing`)
  for (const line of silent.slice(0, 12)) console.log(`    ${line}`)
  for (const warning of merged.warnings) console.log(`    warning shown to the professor: ${warning}`)
}

const percent = (value) => (totals.marks ? ((value / totals.marks) * 100).toFixed(2) : '0.00')
console.log(`
Model: ${model}
Sheets: ${totals.sheets} (${totals.failed} refused)
Cells checked: ${totals.marks}
  right:                    ${totals.right} (${percent(totals.right)}%)
  flagged "?":              ${totals.flagged} (${percent(totals.flagged)}%)
  WRONG AND NOT FLAGGED:    ${totals.silent} (${percent(totals.silent)}%)
    of which filled a blank: ${totals.invented}
Rows missing: ${totals.missingRows}   Extra rows: ${totals.extraRows}

These sheets are generated. Real handwriting and real photos are harder, so also test a few sheets you
wrote and photographed yourself, using made-up names.`)
