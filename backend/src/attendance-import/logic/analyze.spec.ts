import { analyzeTables, detectHeaderRow } from './analyze'
import { headingDate, headingWeek, identityHeading, isMarkLike, totalHeading } from './headings'

const TODAY = '2026-11-28'
const SCHEDULE = [
  { day: 'Thu', startTime: '13:00', endTime: '14:30' },
  { day: 'Mon', startTime: '09:00', endTime: '10:30' },
]

const table = (rows: string[][]) => ({ id: 't1', label: 'Sheet1', rows })

describe('headings', () => {
  it.each([
    ['8/14', '2026-08-14'],
    ['08/14/2026', '2026-08-14'],
    ['8/14/26', '2026-08-14'],
    ['2026-08-14', '2026-08-14'],
    ['Aug 14', '2026-08-14'],
    ['14-Aug', '2026-08-14'],
    ['August 14, 2025', '2025-08-14'],
    ['Mon 8/3', '2026-08-03'],
    // Without a year, a date that would be in the future belongs to last year.
    ['Dec 15', '2025-12-15'],
  ])('reads %s as %s', (heading, expected) => {
    expect(headingDate(heading, TODAY)).toBe(expected)
  })

  it.each(['13/40', 'Section 3', 'Week 3', 'Total', '2/30'])('reads no date from %s', (heading) => {
    expect(headingDate(heading, TODAY)).toBeNull()
  })

  it('reads week numbers', () => {
    expect([headingWeek('W3'), headingWeek('Week 12'), headingWeek('wk. 4'), headingWeek('W99')]).toEqual([
      3,
      12,
      4,
      null,
    ])
  })

  it('knows the identity and totals columns, and does not mistake a mark for a total', () => {
    expect(identityHeading('Student No.')).toBe('studentNumber')
    expect(identityHeading('NAME OF STUDENTS')).toBe('name')
    expect(identityHeading('Last Name')).toBe('lastName')
    expect(totalHeading('Total P')).toBe('present')
    expect(totalHeading('No. of Absences')).toBe('absent')
    expect(totalHeading('Late')).toBe('late')
    expect(totalHeading('P')).toBeNull()
  })

  it('treats ticks, letters and split cells as marks but not names', () => {
    for (const value of ['P', 'a', '✓', '/', 'P/A', 'INC', '?']) expect(isMarkLike(value)).toBe(true)
    for (const value of ['Reyes', '2024-00001-MN-0', '']) expect(isMarkLike(value)).toBe(false)
  })
})

describe('analyzeTables', () => {
  const rows = [
    ['Republic of the Philippines', '', '', '', '', '', ''],
    ['No.', 'Student No.', 'Name', '8/3', '8/6', 'Total P', 'Remarks'],
    ['1', '2024-00001-MN-0', 'Reyes, Ana', 'P', '/', '1', 'ok'],
    ['2', '2024-00002-MN-0', 'Santos, Ben', 'A', '', '0', ''],
  ]

  it('finds the headings under a title and sorts the columns by kind', () => {
    const layout = analyzeTables([table(rows)], { today: TODAY, schedule: SCHEDULE }).layouts.t1

    expect(layout).toEqual({
      headerRow: 1,
      studentNumberColumn: 1,
      nameColumns: [2],
      meetingColumns: [
        { column: 3, slots: [{ date: '2026-08-03', startTime: '09:00', endTime: '10:30' }] },
        { column: 4, slots: [{ date: '2026-08-06', startTime: '13:00', endTime: '14:30' }] },
      ],
      totalColumns: [{ column: 5, mark: 'present' }],
    })
  })

  it('suggests a meaning only for symbols that mean one thing everywhere', () => {
    const { symbols } = analyzeTables([table(rows)], { today: TODAY, schedule: SCHEDULE })

    expect(symbols).toEqual(
      expect.arrayContaining([
        { symbol: 'P', count: 1, mark: 'present' },
        { symbol: 'A', count: 1, mark: 'absent' },
        { symbol: '/', count: 1 },
      ]),
    )
  })

  it('asks for week 1 and then dates both meetings of a split week from the schedule', () => {
    const weekly = [
      ['Name', 'W1', 'W2'],
      ['Reyes, Ana', 'P/A', 'P/P'],
      ['Santos, Ben', 'L/P', 'A/'],
    ]
    const without = analyzeTables([table(weekly)], { today: TODAY, schedule: SCHEDULE })
    expect(without.needsWeekOne).toBe(true)
    expect(without.layouts.t1.meetingColumns[0].slots.map((slot) => slot.date)).toEqual(['', ''])

    const dated = analyzeTables([table(weekly)], { today: TODAY, schedule: SCHEDULE, weekOneDate: '2026-08-03' })
    expect(dated.layouts.t1.meetingColumns[1].slots).toEqual([
      { date: '2026-08-10', startTime: '09:00', endTime: '10:30' },
      { date: '2026-08-13', startTime: '13:00', endTime: '14:30' },
    ])
    expect(dated.symbols.map((entry) => entry.symbol).sort()).toEqual(['A', 'L', 'P'])
  })

  it('joins split name columns and recognises a number column with an unfamiliar heading', () => {
    const split = [
      ['Code', 'Surname', 'First Name', 'MI', '9/1'],
      ['2024-00001-MN-0', 'Reyes', 'Ana', 'M', 'P'],
      ['2024-00002-MN-0', 'Santos', 'Ben', '', 'A'],
    ]
    const layout = analyzeTables([table(split)], { today: TODAY, schedule: SCHEDULE }).layouts.t1

    expect(layout.studentNumberColumn).toBe(0)
    expect(layout.nameColumns).toEqual([1, 2, 3])
    expect(layout.meetingColumns.map((entry) => entry.column)).toEqual([4])
  })

  it('uses the header row the teacher chose, and reports none when there is no heading', () => {
    expect(detectHeaderRow(table([['Reyes, Ana', 'P', 'A']]))).toBe(-1)
    const layout = analyzeTables([table(rows)], { today: TODAY, schedule: [], headerRows: { t1: -1 } }).layouts.t1
    expect(layout.headerRow).toBe(-1)
  })

  it('does not take a column of running numbers for attendance', () => {
    const numbered = [
      ['Name', '', '9/1'],
      ['Reyes, Ana', '1', 'P'],
      ['Santos, Ben', '2', 'P'],
    ]
    const layout = analyzeTables([table(numbered)], { today: TODAY, schedule: SCHEDULE }).layouts.t1
    expect(layout.meetingColumns.map((entry) => entry.column)).toEqual([2])
  })
})
