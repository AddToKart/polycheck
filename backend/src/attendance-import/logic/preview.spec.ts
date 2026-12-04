import type { AttendanceImportPlan } from '@polycheck/shared'
import { matchRow } from './matching'
import { buildPreview, type PreviewContext, type PreviewRecord, type PreviewSession } from './preview'

const ROSTER = [
  {
    studentId: 'ana',
    fullName: 'Reyes, Ana M.',
    studentNumber: '2024-00001-MN-0',
    email: 'ana@student.example.edu.ph',
  },
  { studentId: 'ben', fullName: 'Ben Santos Jr.', studentNumber: '2024-00002-MN-0', email: null },
  { studentId: 'carla', fullName: 'Cruz, Carla', studentNumber: '2024-00003-MN-0', email: null },
]

const session = (id: string, date: string, extra: Partial<PreviewSession> = {}): PreviewSession => ({
  id,
  date,
  startTime: '09:00',
  endTime: '10:30',
  isActive: false,
  endedAt: new Date(`${date}T03:00:00Z`),
  autoEndAt: null,
  ...extra,
})

const record = (sessionId: string, studentId: string, extra: Partial<PreviewRecord> = {}): PreviewRecord => ({
  id: `${sessionId}-${studentId}`,
  sessionId,
  studentId,
  status: 'absent',
  manuallySet: false,
  importId: null,
  excuseStatus: null,
  disputeReason: null,
  checkInTime: null,
  checkInToken: null,
  checkOutToken: null,
  tokenSnapshot: null,
  acceptedScanAttemptId: null,
  ...extra,
})

const context = (extra: Partial<PreviewContext> = {}): PreviewContext => ({
  today: '2026-11-28',
  nowTime: '12:00',
  roster: ROSTER,
  sessions: [],
  records: [],
  ...extra,
})

const slot = (date: string, sessionId?: string) => ({
  date,
  startTime: '09:00',
  endTime: '10:30',
  ...(sessionId ? { sessionId } : {}),
})

function plan(
  rows: string[][],
  options: Partial<Omit<AttendanceImportPlan, 'tables'>> & { dates?: string[] } = {},
): AttendanceImportPlan {
  const { dates = ['2026-08-03', '2026-08-10'], ...overrides } = options
  return {
    fileName: 'record.xlsx',
    source: 'excel',
    tables: [
      {
        id: 't1',
        label: 'Sheet1',
        rows: [['Student No.', 'Name', ...dates], ...rows],
        layout: {
          headerRow: 0,
          studentNumberColumn: 0,
          nameColumns: [1],
          meetingColumns: dates.map((date, index) => ({ column: index + 2, slots: [slot(date)] })),
          totalColumns: [],
        },
      },
    ],
    symbols: { P: 'present', A: 'absent', L: 'late', E: 'excused' },
    studentChoices: {},
    conflictChoices: {},
    useFileForNoCheckIn: false,
    reviewedTableIds: [],
    ...overrides,
  }
}

const ANA = ['2024-00001-MN-0', 'Reyes, Ana', 'P', 'A']
const codes = (preview: ReturnType<typeof buildPreview>) => preview.problems.map((problem) => problem.code)

describe('matchRow', () => {
  const identity = (studentNumber: string, name: string, email = '') => ({ studentNumber, name, email })

  it('matches by student number, then school email', () => {
    expect(matchRow(identity('2024-00001-mn-0', ''), ROSTER)).toMatchObject({ status: 'matched' })
    expect(matchRow(identity('', '', 'ANA@student.example.edu.ph'), ROSTER)).toMatchObject({
      status: 'matched',
      matchedBy: 'email',
    })
  })

  it('asks before trusting a name alone, in either order', () => {
    expect(matchRow(identity('', 'Santos, Ben'), ROSTER)).toMatchObject({
      status: 'confirm',
      student: { studentId: 'ben' },
    })
  })

  it('questions a number that sits beside another student name, the sign of a shifted row', () => {
    const match = matchRow(identity('2024-00001-MN-0', 'Cruz, Carla'), ROSTER)
    expect(match.status).toBe('confirm')
    expect(match.note).toContain('belongs to Reyes, Ana M.')
    expect(match.candidates.map((student) => student.studentId)).toEqual(['ana', 'carla'])
  })

  it('does not let a name overrule a number that matches nobody', () => {
    expect(matchRow(identity('2024-00009-MN-0', 'Cruz, Carla'), ROSTER)).toMatchObject({
      status: 'not_found',
      candidates: [expect.objectContaining({ studentId: 'carla' })],
    })
  })
})

describe('buildPreview', () => {
  it('creates missing classes and new marks', () => {
    const preview = buildPreview(plan([ANA]), context())

    expect(preview.canSave).toBe(true)
    expect(preview.meetings.map((meeting) => meeting.action)).toEqual(['create', 'create'])
    expect(preview.summary).toMatchObject({ newClasses: 2, create: 2, update: 0 })
    expect(preview.cells.map((cell) => [cell.mark, cell.action])).toEqual([
      ['present', 'create'],
      ['absent', 'create'],
    ])
    expect(preview.notInFile.map((student) => student.studentId)).toEqual(['ben', 'carla'])
  })

  it('never records a blank, a skipped symbol or a footer line', () => {
    const preview = buildPreview(
      plan(
        [
          ['2024-00001-MN-0', 'Reyes, Ana', 'P', ''],
          ['2024-00002-MN-0', 'Santos, Ben', '-', 'P'],
          ['', 'Prepared by: Sample Professor', '', ''],
          ['', '', '', ''],
        ],
        { symbols: { P: 'present', '-': 'skip' } },
      ),
      context(),
    )

    expect(preview.cells).toHaveLength(2)
    expect(preview.rows).toHaveLength(2)
    expect(preview.canSave).toBe(true)
  })

  it('keeps existing marks unless the teacher chooses the file, and fills pending ones', () => {
    const sessions = [session('s1', '2026-08-03'), session('s2', '2026-08-10')]
    const records = [
      record('s1', 'ana', { status: 'late', checkInTime: new Date(), tokenSnapshot: 'token' }),
      record('s2', 'ana', { status: 'pending' }),
    ]
    const kept = buildPreview(plan([ANA]), context({ sessions, records }))
    expect(kept.cells.map((cell) => cell.action)).toEqual(['conflict', 'fill'])
    expect(kept.summary).toMatchObject({ keptConflicts: 1, openConflicts: 1, noCheckInConflicts: 0, update: 0 })

    const chosen = buildPreview(
      plan([ANA], { conflictChoices: { 'ana|s1': 'use_file' } }),
      context({ sessions, records }),
    )
    expect(chosen.cells[0].action).toBe('update')
    expect(chosen.summary).toMatchObject({ keptConflicts: 0, openConflicts: 0, update: 1 })
  })

  it('offers one switch only for students who were absent because they never checked in', () => {
    const sessions = [session('s1', '2026-08-03')]
    const rows = [
      ['2024-00001-MN-0', 'Reyes, Ana', 'P'],
      ['2024-00002-MN-0', 'Santos, Ben', 'P'],
      ['2024-00003-MN-0', 'Cruz, Carla', 'P'],
    ]
    const records = [
      record('s1', 'ana'),
      // Set by hand, and an excuse the teacher already rejected: both are real decisions.
      record('s1', 'ben', { manuallySet: true }),
      record('s1', 'carla', { excuseStatus: 'rejected' }),
    ]
    const preview = buildPreview(
      plan(rows, { dates: ['2026-08-03'], useFileForNoCheckIn: true }),
      context({ sessions, records }),
    )

    expect(preview.cells.map((cell) => [cell.studentId, cell.action])).toEqual([
      ['ana', 'update'],
      ['ben', 'conflict'],
      ['carla', 'conflict'],
    ])
    expect(preview.summary.noCheckInConflicts).toBe(1)

    const overridden = buildPreview(
      plan(rows, { dates: ['2026-08-03'], useFileForNoCheckIn: true, conflictChoices: { 'ana|s1': 'keep' } }),
      context({ sessions, records }),
    )
    expect(overridden.cells[0].action).toBe('conflict')
  })

  it('on a recorded class, only fills students who never checked in', () => {
    const sessions = [session('s1', '2026-08-03')]
    const rows = [
      ['2024-00001-MN-0', 'Reyes, Ana', 'P'],
      ['2024-00002-MN-0', 'Santos, Ben', 'P'],
      ['2024-00003-MN-0', 'Cruz, Carla', 'P'],
    ]
    const records = [
      record('s1', 'ana'),
      record('s1', 'ben', { manuallySet: true }),
      record('s1', 'carla', { status: 'late', checkInTime: new Date(), tokenSnapshot: 'token' }),
    ]
    const choices = { 'ana|s1': 'use_file', 'ben|s1': 'use_file', 'carla|s1': 'use_file' } as const
    const recorded = buildPreview(
      plan(rows, { dates: ['2026-08-03'], conflictChoices: choices }),
      context({ sessions, records, editWindowHours: 24, now: new Date('2026-11-28T04:00:00Z') }),
    )
    expect(recorded.cells.map((cell) => [cell.studentId, cell.action])).toEqual([
      ['ana', 'update'],
      ['ben', 'locked'],
      ['carla', 'locked'],
    ])
    expect(recorded.cells[1].reason).toMatch(/already recorded/)

    // Inside the window every choice is still open.
    const open = buildPreview(
      plan(rows, { dates: ['2026-08-03'], conflictChoices: choices }),
      context({ sessions, records, editWindowHours: 24, now: new Date('2026-08-03T05:00:00Z') }),
    )
    expect(open.cells.map((cell) => cell.action)).toEqual(['update', 'update', 'update'])
  })

  it('never changes disputed, excused or excuse-pending records, even when told to', () => {
    const sessions = [session('s1', '2026-08-03')]
    const rows = ROSTER.map((student) => [student.studentNumber, '', 'P'])
    const records = [
      record('s1', 'ana', { status: 'disputed' }),
      record('s1', 'ben', { status: 'excused' }),
      record('s1', 'carla', { excuseStatus: 'pending' }),
    ]
    const preview = buildPreview(
      plan(rows, {
        dates: ['2026-08-03'],
        useFileForNoCheckIn: true,
        conflictChoices: { 'ana|s1': 'use_file', 'ben|s1': 'use_file', 'carla|s1': 'use_file' },
      }),
      context({ sessions, records }),
    )

    expect(preview.cells.map((cell) => cell.action)).toEqual(['locked', 'locked', 'locked'])
    expect(codes(preview)).toEqual(['nothing_to_save'])
  })

  it('blocks a class that is running or has not happened, and refuses future dates', () => {
    const running = buildPreview(
      plan([ANA], { dates: ['2026-08-03', '2026-08-10'] }),
      context({ sessions: [session('s1', '2026-08-03', { isActive: true, endedAt: null })] }),
    )
    expect(running.cells[0]).toMatchObject({ action: 'blocked' })
    expect(running.cells[1].action).toBe('create')

    const laterToday = buildPreview(plan([ANA.slice(0, 3)], { dates: ['2026-11-28'] }), {
      ...context(),
      nowTime: '08:00',
    })
    expect(laterToday.cells[0].action).toBe('blocked')

    expect(codes(buildPreview(plan([ANA.slice(0, 3)], { dates: ['2026-12-01'] }), context()))).toContain('future_date')
    expect(codes(buildPreview(plan([ANA.slice(0, 3)], { dates: ['2024-08-01'] }), context()))).toContain('invalid_date')
    expect(codes(buildPreview(plan([ANA.slice(0, 3)], { dates: [''] }), context()))).toContain('invalid_date')
    expect(codes(buildPreview(plan([ANA.slice(0, 3)], { dates: ['2026-02-30'] }), context()))).toContain('invalid_date')
  })

  it('uses the only class on a date, and asks when there are two', () => {
    const only = buildPreview(
      plan([ANA.slice(0, 3)], { dates: ['2026-08-03'] }),
      context({ sessions: [session('s1', '2026-08-03', { startTime: '13:00', endTime: '14:00' })] }),
    )
    expect(only.meetings[0]).toMatchObject({ sessionId: 's1', action: 'existing', startTime: '13:00' })

    const two = [
      session('s1', '2026-08-03', { startTime: '13:00', endTime: '14:00' }),
      session('s2', '2026-08-03', { startTime: '15:00', endTime: '16:00' }),
    ]
    const asked = buildPreview(plan([ANA.slice(0, 3)], { dates: ['2026-08-03'] }), context({ sessions: two }))
    expect(codes(asked)).toContain('choose_session')
    expect(asked.meetings[0].choices).toHaveLength(2)

    const picked = plan([ANA.slice(0, 3)], { dates: ['2026-08-03'] })
    picked.tables[0].layout.meetingColumns[0].slots = [slot('2026-08-03', 's2')]
    expect(buildPreview(picked, context({ sessions: two })).meetings[0].sessionId).toBe('s2')
  })

  it('refuses two columns for one class', () => {
    expect(codes(buildPreview(plan([ANA], { dates: ['2026-08-03', '2026-08-03'] }), context()))).toContain(
      'duplicate_meeting',
    )
  })

  it('blocks unclear cells until they are fixed or cleared', () => {
    const preview = buildPreview(plan([['2024-00001-MN-0', 'Reyes, Ana', '?', 'P']]), context())
    expect(preview.canSave).toBe(false)
    expect(preview.problems[0]).toMatchObject({ code: 'unclear_cell', rowIndex: 1, column: 2 })

    expect(buildPreview(plan([['2024-00001-MN-0', 'Reyes, Ana', '', 'P']]), context()).canSave).toBe(true)
    expect(codes(buildPreview(plan([['2024-0000?-MN-0', '', 'P', '']]), context()))).toContain('unclear_cell')
  })

  it('has no default for a symbol the teacher has not explained, including odd words', () => {
    const preview = buildPreview(plan([['2024-00001-MN-0', '', '/', 'constructor']]), context())
    expect(codes(preview)).toEqual(['unmapped_symbol', 'unmapped_symbol'])
    expect(preview.cells).toEqual([])
  })

  it('reads split cells in order and refuses the wrong number of parts', () => {
    const split = plan([['2024-00001-MN-0', '', 'P/A']], { dates: ['2026-08-03'] })
    split.tables[0].layout.meetingColumns[0].slots = [slot('2026-08-03'), slot('2026-08-06')]
    expect(buildPreview(split, context()).cells.map((cell) => cell.mark)).toEqual(['present', 'absent'])

    split.tables[0].rows[1][2] = 'P'
    expect(codes(buildPreview(split, context()))).toContain('cell_split_mismatch')
  })

  it('needs a decision for every unmatched row that has marks', () => {
    const rows = [ANA, ['', 'Ben Santos', 'P', 'P'], ['2024-00009-MN-0', 'Someone Else', 'A', 'A']]
    const waiting = buildPreview(plan(rows), context())
    expect(waiting.rows.map((row) => row.status)).toEqual(['matched', 'confirm', 'not_found'])
    expect(codes(waiting)).toEqual(['row_needs_student', 'row_needs_student'])

    const decided = buildPreview(plan(rows, { studentChoices: { 't1:2': 'ben', 't1:3': 'skip' } }), context())
    expect(decided.canSave).toBe(true)
    expect(decided.rows.map((row) => row.status)).toEqual(['matched', 'matched', 'skipped'])
    expect(decided.summary.skippedRows).toBe(1)
  })

  it('ignores a choice of someone who is not enrolled', () => {
    const preview = buildPreview(
      plan([['', 'Nobody Known', 'P', 'P']], { studentChoices: { 't1:1': 'intruder' } }),
      context(),
    )
    expect(preview.cells).toEqual([])
    expect(codes(preview)).toContain('row_needs_student')
  })

  it('blocks two different marks for one student and class', () => {
    const preview = buildPreview(plan([ANA, ['2024-00001-MN-0', '', 'A', 'A']]), context())
    expect(codes(preview)).toContain('conflicting_rows')
    expect(preview.warnings.join(' ')).toContain('rows 2 and 3')
  })

  it('warns when a row disagrees with the sheet total', () => {
    const totals = plan([[...ANA, '2']])
    totals.tables[0].layout.totalColumns = [{ column: 4, mark: 'present' }]
    expect(buildPreview(totals, context()).warnings.join(' ')).toContain('total says 2 present')
  })

  it('requires every scanned page to be marked as compared', () => {
    expect(codes(buildPreview(plan([ANA], { source: 'scan' }), context()))).toEqual(['table_not_reviewed'])
    expect(buildPreview(plan([ANA], { source: 'scan', reviewedTableIds: ['t1'] }), context()).canSave).toBe(true)
  })

  it('needs an identity column and an attendance column', () => {
    const bare = plan([ANA])
    bare.tables[0].layout = { headerRow: 0, nameColumns: [], meetingColumns: [], totalColumns: [] }
    expect(codes(buildPreview(bare, context()))).toEqual(['no_identity_column', 'no_meeting_columns'])
  })

  it('gives the same checksum for the same state and a new one when a record changes', () => {
    const sessions = [session('s1', '2026-08-03')]
    const base = buildPreview(plan([ANA]), context({ sessions }))

    expect(buildPreview(plan([ANA]), context({ sessions })).checksum).toBe(base.checksum)
    expect(buildPreview(plan([ANA]), context({ sessions, records: [record('s1', 'ana')] })).checksum).not.toBe(
      base.checksum,
    )
    expect(buildPreview(plan([ANA], { useFileForNoCheckIn: true }), context({ sessions })).checksum).not.toBe(
      base.checksum,
    )
  })
})
