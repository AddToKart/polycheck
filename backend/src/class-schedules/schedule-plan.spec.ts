import type { SchedulePreviewRequest, ScheduleRowInput } from '@polycheck/shared'
import { looksLikeSameName, planSchedule, type ExistingClass, type PlanContext } from './schedule-plan'

// Made-up people, subjects and rooms only.
const twice: ScheduleRowInput = {
  row: 10,
  subjectCode: 'ITE 401',
  subjectTitle: 'Sample Elective',
  courseSection: 'BSIT-SM 4-1',
  meetings: [
    { day: 'Tuesday', startTime: '18:00', endTime: '20:00', room: 'lab 1' },
    { day: 'Saturday', startTime: '14:00', endTime: '17:00', room: 'Annex' },
  ],
}

const request = (
  rows: ScheduleRowInput[] = [twice],
  extra: Partial<SchedulePreviewRequest> = {},
): SchedulePreviewRequest => ({
  teacherId: 'prof-1',
  term: { schoolYear: '2026-2027', semester: '1st Semester' },
  rows,
  ...extra,
})

const stored = (overrides: Partial<ExistingClass> = {}): ExistingClass => ({
  id: 'section-1',
  subjectId: 'subject-1',
  subjectCode: 'ITE 401',
  subjectName: 'Sample Elective',
  section: '4-1',
  course: 'BSIT',
  // A different spelling of the same term.
  semester: 'First Semester, AY 2026-2027',
  teacherId: 'prof-1',
  teacherName: 'Prof. Sample Person',
  meetings: [
    { day: 'Tue', startTime: '18:00', endTime: '20:00', room: 'Lab 1' },
    { day: 'Sat', startTime: '14:00', endTime: '17:00', room: 'Annex' },
  ],
  hasHistory: false,
  ...overrides,
})

const context = (extra: Partial<PlanContext> = {}): PlanContext => ({
  professor: { id: 'prof-1', fullName: 'Prof. Sample Person', email: 'sample@example.edu.ph' },
  subjects: [{ id: 'subject-1', code: 'ITE 401', name: 'Sample Elective', approved: true }],
  classes: [],
  rooms: [{ id: 'room-1', code: 'Lab 1' }],
  ...extra,
})

describe('planSchedule', () => {
  it('reads a class that meets twice and links the rooms it knows', () => {
    const { preview, planned } = planSchedule(request(), context())

    expect(preview.canSave).toBe(true)
    expect(preview.term).toEqual({ key: '2026-1', label: '1st Semester AY 2026-2027' })
    expect(preview.rows[0]).toMatchObject({
      status: 'added',
      course: 'BSIT',
      section: '4-1',
      meetings: [
        { day: 'Tue', startTime: '18:00', endTime: '20:00', room: 'Lab 1' },
        { day: 'Sat', startTime: '14:00', endTime: '17:00', room: 'Annex' },
      ],
    })
    expect(planned[0].roomIds).toEqual(['room-1', null])
  })

  it('marks a new subject, and requires its title', () => {
    const fresh = { ...twice, subjectCode: 'NEW 101', subjectTitle: 'Brand New' }
    expect(planSchedule(request([fresh]), context()).preview).toMatchObject({
      canSave: true,
      counts: { added: 1, newSubjects: 1 },
    })
    const untitled = planSchedule(request([{ ...fresh, subjectTitle: '' }]), context()).preview
    expect(untitled.rows[0].problems).toEqual([expect.stringContaining('Add the subject title')])
    expect(untitled.canSave).toBe(false)
  })

  it('matches the code whatever the capitals and spaces, and keeps the catalog title', () => {
    const typed = { ...twice, subjectCode: ' ite  401 ', subjectTitle: 'Another Title' }
    const row = planSchedule(request([typed]), context()).preview.rows[0]

    expect(row).toMatchObject({ newSubject: false, subjectCode: 'ITE 401', subjectTitle: 'Sample Elective' })
    expect(row.warnings).toEqual([expect.stringContaining('The catalog title is kept')])
  })

  it('blocks a class that belongs to another professor and says who has it', () => {
    const taken = stored({ teacherId: 'prof-2', teacherName: 'Prof. Other Person' })
    const { preview } = planSchedule(request(), context({ classes: [taken] }))

    expect(preview.rows[0].status).toBe('blocked')
    expect(preview.rows[0].problems[0]).toContain('already belongs to Prof. Other Person')
    expect(preview.canSave).toBe(false)
  })

  it('lets two courses with the same section name share a subject between professors', () => {
    const otherCourse = stored({ teacherId: 'prof-2', course: 'BSHM' })

    expect(planSchedule(request(), context({ classes: [otherCourse] })).preview.rows[0].status).toBe('added')
  })

  it('does nothing when the same file is uploaded again', () => {
    const { preview } = planSchedule(request(), context({ classes: [stored()] }), { reportMissing: true })

    expect(preview.rows[0]).toMatchObject({ status: 'unchanged', sectionId: 'section-1', changes: [] })
    expect(preview.counts).toMatchObject({ added: 0, changed: 0, unchanged: 1 })
    expect(preview.missing).toEqual([])
    expect(preview.canSave).toBe(false)
  })

  it('shows what changes, and lists classes the file leaves out without removing them', () => {
    const before = stored({
      course: null,
      meetings: [{ day: 'Mon', startTime: '08:00', endTime: '10:00', room: '' }],
    })
    const forgotten = stored({ id: 'section-9', section: '2-1' })
    const { preview } = planSchedule(request(), context({ classes: [before, forgotten] }), { reportMissing: true })

    expect(preview.rows[0].status).toBe('changed')
    expect(preview.rows[0].changes).toEqual([
      'Course set to BSIT',
      'Schedule: Mon 8:00 AM – 10:00 AM → Tue 6:00 PM – 8:00 PM, Lab 1 and Sat 2:00 PM – 5:00 PM, Annex',
    ])
    expect(preview.missing).toEqual([{ sectionId: 'section-9', label: 'ITE 401 BSIT 2-1' }])
  })

  it('blocks both rows when one class is listed twice', () => {
    const again = { ...twice, row: 11, meetings: [{ day: 'Monday', startTime: '08:00', endTime: '10:00' }] }
    const { preview } = planSchedule(request([twice, again]), context())

    expect(preview.rows.map((row) => row.status)).toEqual(['blocked', 'blocked'])
    expect(preview.rows[0].problems[0]).toContain('rows 10 and 11')
  })

  it.each([
    ['a missing end time', [{ day: 'Monday', startTime: '08:00', endTime: '' }], /fill in the day/],
    ['an unknown day', [{ day: 'Funday', startTime: '08:00', endTime: '10:00' }], /not a day/],
    ['a time that is not a time', [{ day: 'Monday', startTime: 'morning', endTime: '10:00' }], /HH:mm/],
    ['a 10-minute class', [{ day: 'Monday', startTime: '08:00', endTime: '08:10' }], /at least 15 minutes/],
    ['a 13-hour class', [{ day: 'Monday', startTime: '07:00', endTime: '20:00' }], /at most 12 hours/],
    ['no meeting', [], /first meeting/],
    [
      'meetings that overlap each other',
      [
        { day: 'Monday', startTime: '08:00', endTime: '10:00' },
        { day: 'Monday', startTime: '09:00', endTime: '11:00' },
      ],
      /overlap each other/,
    ],
    [
      'a third meeting that overlaps the first',
      [
        { day: 'Monday', startTime: '08:00', endTime: '10:00' },
        { day: 'Wednesday', startTime: '08:00', endTime: '10:00' },
        { day: 'Monday', startTime: '09:30', endTime: '11:00' },
      ],
      /First meeting and third meeting overlap/,
    ],
  ])('blocks %s', (_label, meetings, expected) => {
    const { preview } = planSchedule(request([{ ...twice, meetings }]), context())

    expect(preview.rows[0].problems.join(' ')).toMatch(expected)
    expect(preview.canSave).toBe(false)
  })

  it('accepts up to seven weekly meetings typed by hand', () => {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
    const meetings = days.map((day) => ({ day, startTime: '08:00', endTime: '09:00' }))
    const { preview } = planSchedule(request([{ ...twice, meetings }]), context())

    expect(preview.rows[0].problems).toEqual([])
  })

  it('blocks an unknown course and a missing subject code', () => {
    const bad = { ...twice, subjectCode: '', courseSection: 'XYZ 1-1' }
    const problems = planSchedule(request([bad]), context()).preview.rows[0].problems.join(' ')

    expect(problems).toContain('Add the subject code')
    expect(problems).toContain('is not a campus course and section')
  })

  it('warns about a clash for the professor and for a room, without blocking', () => {
    const own = stored({
      id: 'section-2',
      section: '3-1',
      meetings: [{ day: 'Tue', startTime: '19:00', endTime: '21:00', room: '' }],
    })
    const theirs = stored({
      id: 'section-3',
      section: '1-1',
      teacherId: 'prof-2',
      teacherName: 'Prof. Other Person',
      meetings: [{ day: 'Sat', startTime: '16:00', endTime: '18:00', room: 'ANNEX' }],
    })
    const { preview } = planSchedule(request(), context({ classes: [own, theirs] }))

    expect(preview.rows[0].warnings).toEqual([
      'The professor also has ITE 401 BSIT 3-1 at that time (Tue 6:00 PM – 8:00 PM).',
      'Annex is also scheduled for ITE 401 BSIT 1-1 (Prof. Other Person) (Sat 2:00 PM – 5:00 PM).',
    ])
    expect(preview.canSave).toBe(true)
  })

  it('does not call back-to-back classes a clash', () => {
    const after = stored({
      id: 'section-2',
      section: '3-1',
      meetings: [{ day: 'Tue', startTime: '20:00', endTime: '21:00', room: 'Lab 1' }],
    })

    expect(planSchedule(request(), context({ classes: [after] })).preview.rows[0].warnings).toEqual([])
  })

  it('refuses a file for another professor, and only warns about a different name', () => {
    const wrongEmail = planSchedule(request([twice], { fileProfessorEmail: 'else@example.edu.ph' }), context()).preview
    expect(wrongEmail.problems[0]).toContain('else@example.edu.ph')
    expect(wrongEmail.canSave).toBe(false)

    const wrongName = planSchedule(request([twice], { fileProfessorName: 'SOMEBODY, ELSE' }), context()).preview
    expect(wrongName.warnings[0]).toContain('SOMEBODY, ELSE')
    expect(wrongName.canSave).toBe(true)

    const same = planSchedule(
      request([twice], { fileProfessorName: 'PERSON, SAMPLE', fileProfessorEmail: 'SAMPLE@example.edu.ph' }),
      context(),
    ).preview
    expect(same.warnings).toEqual([])
  })

  it('needs a readable semester and school year', () => {
    const { preview } = planSchedule(request([twice], { term: { schoolYear: '', semester: 'Term A' } }), context())

    expect(preview.problems[0]).toContain('Pick the semester and school year')
  })

  it('gives a different checksum when anything it was based on changes', () => {
    const first = planSchedule(request(), context()).preview.checksum

    expect(planSchedule(request(), context()).preview.checksum).toBe(first)
    expect(planSchedule(request(), context({ classes: [stored({ teacherId: 'prof-2' })] })).preview.checksum).not.toBe(
      first,
    )
    expect(planSchedule(request(), context({ rooms: [] })).preview.checksum).not.toBe(first)
    expect(planSchedule(request(), context({ subjects: [] })).preview.checksum).not.toBe(first)
  })

  describe('editing one class by hand', () => {
    const edit = (row: ScheduleRowInput, editing: ExistingClass, classes: ExistingClass[] = [editing]) =>
      planSchedule(request([row]), context({ classes }), { editing })

    it('changes the meetings of a class with history but not its section', () => {
      const editing = stored({ hasHistory: true })
      const moved = { ...twice, meetings: [{ day: 'Monday', startTime: '08:00', endTime: '10:00' }] }
      expect(edit(moved, editing).preview.rows[0].status).toBe('changed')

      const renamed = edit({ ...twice, courseSection: 'BSIT 4-9' }, editing).preview.rows[0]
      expect(renamed.problems[0]).toContain('cannot be changed')
    })

    it('cannot turn the class into one another professor has, or into another subject', () => {
      const editing = stored()
      const taken = stored({ id: 'section-5', section: '4-2', teacherId: 'prof-2', teacherName: 'Prof. Other Person' })
      expect(
        edit({ ...twice, courseSection: 'BSIT 4-2' }, editing, [editing, taken]).preview.rows[0].problems[0],
      ).toContain('already belongs to')
      expect(edit({ ...twice, subjectCode: 'NEW 1' }, editing).preview.rows[0].problems.join(' ')).toContain(
        'subject of a class cannot be changed',
      )
    })
  })
})

describe('looksLikeSameName', () => {
  it('ignores order, titles and middle names', () => {
    expect(looksLikeSameName('DELA CRUZ, JUAN', 'Prof. Juan Miguel Dela Cruz')).toBe(true)
    expect(looksLikeSameName('REYES, MARIA', 'Prof. Juan Dela Cruz')).toBe(false)
    expect(looksLikeSameName('', 'Prof. Juan')).toBe(false)
  })
})
