import { describe, expect, it } from 'vitest'
import { AttendanceImportPlanSchema } from '@polycheck/shared'
import {
  addReading,
  analyzeInput,
  applyAnalysis,
  buildPlan,
  chooseSession,
  columnRole,
  draftFromFile,
  rowLabel,
  setCell,
  setColumnRole,
  slotWithDate,
  unclearLeft,
  updateTable,
} from './draft'
import { boxFromDrag, dataUrlBytes, NO_EDITS, turnBox, turnEdits } from './page-image'

const SCHEDULE = [{ day: 'Mon', startTime: '09:00', endTime: '10:30' }]
const rows = [
  ['Student No.', 'Name', '8/3'],
  ['2024-00001-MN-0', 'Reyes, Ana', 'P'],
]

const fileDraft = () =>
  draftFromFile({
    source: 'pdf_text',
    fileName: 'record.pdf',
    fileSha256: 'a'.repeat(64),
    tables: [{ id: 'page-1', label: 'Page 1', rows }],
    pages: [{ page: 1, dataUrl: 'data:image/jpeg;base64,AAAA', width: 10, height: 10 }],
    warnings: [],
  })

const analysed = () =>
  applyAnalysis(fileDraft(), {
    layouts: {
      'page-1': {
        headerRow: 0,
        studentNumberColumn: 0,
        nameColumns: [1],
        meetingColumns: [{ column: 2, slots: [{ date: '2026-08-03', startTime: '09:00', endTime: '10:30' }] }],
        totalColumns: [],
      },
    },
    symbols: [{ symbol: 'P', count: 1, mark: 'present' }, { symbol: '/', count: 1 }],
    needsWeekOne: false,
    schedule: SCHEDULE,
  })

const reading = (id: string) => ({
  table: { id, label: 'Page 1', rows: [['Name', '?'], ['Reyes, Ana', '?']] },
  unclearCells: [{ row: 1, column: 1, readings: ['P', 'A'] as [string, string] }],
  warnings: [],
  model: 'm',
  provider: 'p',
  pagesUsedToday: 1,
  pagesPerDay: 30,
})

describe('attendance import draft', () => {
  it('keeps the PDF page beside its table and builds a plan the server accepts', () => {
    const draft = analysed()
    expect(draft.tables[0].imageDataUrl).toContain('data:image/jpeg')

    const plan = buildPlan(draft)
    expect(AttendanceImportPlanSchema.safeParse(plan).success).toBe(true)
    // The picture and the reading notes never go back to the server.
    expect(JSON.stringify(plan)).not.toContain('base64')
    expect(plan.symbols).toEqual({ P: 'present' })
  })

  it('never overwrites a meaning the teacher chose', () => {
    const chosen = { ...analysed(), symbols: { P: 'late' as const } }
    const again = applyAnalysis(chosen, {
      layouts: {},
      symbols: [{ symbol: 'P', count: 1, mark: 'present' }],
      needsWeekOne: false,
      schedule: SCHEDULE,
    })
    expect(again.symbols.P).toBe('late')
  })

  it('leaves out excluded tables together with their choices and review ticks', () => {
    let draft = analysed()
    draft = { ...draft, studentChoices: { 'page-1:1': 'skip' }, reviewedTableIds: ['page-1'] }
    draft = updateTable(draft, 'page-1', (table) => ({ ...table, include: false }))

    expect(buildPlan(draft)).toMatchObject({ tables: [], studentChoices: {}, reviewedTableIds: [] })
    expect(analyzeInput(draft, { keepLayouts: true }).tables).toEqual([])
  })

  it('turns the whole import into a scan after an AI reading, and re-reading clears the old tick and choices', () => {
    let draft = addReading(analysed(), reading('page-1'), 'data:image/jpeg;base64,SENT')
    expect(draft.source).toBe('scan')
    expect(draft.tables).toHaveLength(1)
    expect(draft.tables[0]).toMatchObject({ imageDataUrl: 'data:image/jpeg;base64,SENT', layout: { headerRow: 0 } })
    expect(unclearLeft(draft.tables[0])).toBe(2)

    draft = { ...draft, reviewedTableIds: ['page-1'], studentChoices: { 'page-1:1': 'ana', 'page-2:1': 'ben' } }
    draft = addReading(draft, reading('page-1'), 'data:image/jpeg;base64,AGAIN')
    expect(draft.reviewedTableIds).toEqual([])
    expect(draft.studentChoices).toEqual({ 'page-2:1': 'ben' })
  })

  it('orders pages by number', () => {
    let draft = addReading(analysed(), reading('page-10'), 'x')
    draft = addReading(draft, reading('page-2'), 'y')
    expect(draft.tables.map((table) => table.id)).toEqual(['page-1', 'page-2', 'page-10'])
  })

  it('edits one cell, filling short rows', () => {
    const draft = setCell(analysed(), 'page-1', 1, 4, 'A')
    expect(draft.tables[0].rows[1]).toEqual(['2024-00001-MN-0', 'Reyes, Ana', 'P', '', 'A'])
    expect(rows[1]).toHaveLength(3)
  })

  it('names each row for the frozen column, falling back to the number', () => {
    const table = analysed().tables[0]
    expect(rowLabel(table, 1)).toBe('Reyes, Ana')
    expect(rowLabel({ ...table, layout: { ...table.layout, nameColumns: [] } }, 1)).toBe('2024-00001-MN-0')
  })

  it('gives a column one job, and moves single jobs', () => {
    const layout = analysed().tables[0].layout
    const moved = setColumnRole(layout, 2, 'studentNumber', SCHEDULE)
    expect(columnRole(moved, 2)).toBe('studentNumber')
    expect(columnRole(moved, 0)).toBe('ignore')
    expect(moved.meetingColumns).toEqual([])

    const attendance = setColumnRole(moved, 2, 'meeting', SCHEDULE)
    expect(attendance.meetingColumns).toEqual([{ column: 2, slots: [{ date: '', startTime: '09:00', endTime: '10:30' }] }])
    expect(columnRole(setColumnRole(layout, 2, 'total_absent', SCHEDULE), 2)).toBe('total_absent')
    expect(setColumnRole(layout, 0, 'ignore', SCHEDULE)).not.toHaveProperty('studentNumberColumn')
  })

  it('takes the class time of the new weekday and forgets the class picked for the old date', () => {
    expect(slotWithDate({ date: '', startTime: '13:00', endTime: '14:00', sessionId: 's1' }, '2026-08-10', SCHEDULE)).toEqual({
      date: '2026-08-10',
      startTime: '09:00',
      endTime: '10:30',
    })
  })

  it('applies a picked class everywhere the sheet uses that date', () => {
    const picked = chooseSession(analysed(), '2026-08-03', { sessionId: 's2', startTime: '15:00', endTime: '16:00' })
    expect(picked.tables[0].layout.meetingColumns[0].slots[0]).toEqual({
      date: '2026-08-03',
      sessionId: 's2',
      startTime: '15:00',
      endTime: '16:00',
    })
  })
})

describe('page preparation geometry', () => {
  it('ignores a tap and normalises a drag in any direction', () => {
    expect(boxFromDrag({ x: 0.5, y: 0.5 }, { x: 0.501, y: 0.5 })).toBeNull()
    const box = boxFromDrag({ x: 0.8, y: 1.4 }, { x: 0.2, y: 0.6 })!
    expect(box.x).toBeCloseTo(0.2)
    expect(box.height).toBeCloseTo(0.4)
  })

  it('snaps a drag that stops just short of an edge, so no strip is left showing', () => {
    expect(boxFromDrag({ x: 0.004, y: 0.75 }, { x: 0.985, y: 0.996 })).toEqual({ x: 0, y: 0.75, width: 1, height: 0.25 })
    // A tap near an edge is still only a tap.
    expect(boxFromDrag({ x: 0.001, y: 0.5 }, { x: 0.015, y: 0.505 })).toBeNull()
    expect(boxFromDrag({ x: 0.3, y: 0.3 }, { x: 0.6, y: 0.6 })!.x).toBeCloseTo(0.3)
  })

  it('keeps covers over the same content when the page is turned, and returns after four turns', () => {
    const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.1 }
    const turned = turnBox(box)
    expect(turned.x).toBeCloseTo(0.7)
    expect(turned.y).toBeCloseTo(0.1)
    expect(turned.width).toBeCloseTo(0.1)
    expect(turned.height).toBeCloseTo(0.3)

    let edits = { ...NO_EDITS, covers: [box], crop: box }
    for (let turn = 0; turn < 4; turn += 1) edits = turnEdits(edits) as typeof edits
    expect(edits.rotation).toBe(0)
    expect(edits.covers[0].x).toBeCloseTo(box.x)
    expect(edits.crop.y).toBeCloseTo(box.y)
  })

  it('measures the bytes of a data URL', () => {
    expect(dataUrlBytes(`data:image/jpeg;base64,${Buffer.from('hello').toString('base64')}`)).toBe(5)
  })
})
