import { ForbiddenException, NotFoundException } from '@nestjs/common'
import { formatCampusDate, getRecentCampusDateRange } from '@polycheck/shared'
import type { RequestUser } from '../auth/authenticated-principal'
import {
  AT_RISK_NOTICE_ACTIONS,
  atRiskNoticeCitationLines,
  AT_RISK_NOTICE_SIGNOFFS,
  AT_RISK_NOTICE_TITLE,
  buildClassRecordGrid,
  buildClassRecordSheet,
  buildNoticeLedgerRows,
  buildSectionAttendanceRows,
  CLASS_RECORD_WEEK_SYMBOLS,
  CLASS_RECORD_WEEKS,
  DocsService,
  MASTER_LIST_COLUMNS,
  noticeComputationLine,
  sectionRangeLabel,
} from './docs.service'

// These cases describe the old scoping by department, which is now only a switch back
// (`COURSE_SCOPE_MODE=legacy`); the default is scoping by course. Set before any describe
// reads the value, so the course-mode blocks restore it to this.
process.env.COURSE_SCOPE_MODE = 'legacy'

const teacher: RequestUser = { id: 'teacher-1', role: 'teacher' }
const otherTeacher: RequestUser = { id: 'teacher-2', role: 'teacher' }
const institutionAdmin: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }
const departmentAdmin: RequestUser = {
  id: 'admin-2',
  role: 'super_admin',
  scope: 'department',
  department: 'CCIS',
}

const masterSection = {
  id: 'sec-1',
  teacherId: 'teacher-1',
  section: 'BSIT 1-A',
  room: 'Room 201',
  semester: '2026-2027 First Semester',
  subject: { name: 'Software Engineering', code: 'COMP 20043' },
  teacher: { fullName: 'Prof. Maria Santos' },
  enrollments: [
    {
      student: { studentId: '2023-0001', fullName: 'Alpha, Juan', program: 'BSIT', yearLevel: 3 },
    },
    {
      student: { studentId: '2023-0002', fullName: 'Beta, Maria', program: 'BSIT', yearLevel: 2 },
    },
  ],
}

const session = {
  id: 'sess-1',
  sectionId: 'sec-1',
  teacherId: 'teacher-1',
  subjectName: 'Software Engineering',
  date: '2026-10-26',
  startTime: '09:00',
  endTime: '10:30',
  room: 'Room 201',
  section: {
    section: 'BSIT 1-A',
    room: 'Room 201',
    semester: '2026-2027 First Semester',
    subject: { name: 'Software Engineering', code: 'COMP 20043' },
    teacher: { fullName: 'Prof. Maria Santos' },
    enrollments: [
      { student: { id: 'stu-1', studentId: '2023-0001', fullName: 'Alpha, Juan' } },
      { student: { id: 'stu-2', studentId: '2023-0002', fullName: 'Beta, Maria' } },
      { student: { id: 'stu-3', studentId: '2023-0003', fullName: 'Gamma, Ana' } },
      { student: { id: 'stu-4', studentId: '2023-0004', fullName: 'Dela "Cruz", Ana' } },
    ],
  },
  attendanceRecords: [
    {
      studentId: 'stu-1',
      studentName: 'Alpha, Juan',
      status: 'present',
      timestamp: new Date('2026-10-26T01:00:00.000Z'),
      student: { studentId: '2023-0001', fullName: 'Alpha, Juan' },
    },
    {
      studentId: 'stu-2',
      studentName: 'Beta, Maria',
      status: 'late',
      timestamp: new Date('2026-10-26T01:20:00.000Z'),
      student: { studentId: '2023-0002', fullName: 'Beta, Maria' },
    },
    {
      studentId: 'stu-4',
      studentName: 'Dela "Cruz", Ana',
      status: 'disputed',
      timestamp: new Date('2026-10-26T01:30:00.000Z'),
      student: { studentId: '2023-0004', fullName: 'Dela "Cruz", Ana' },
    },
    {
      studentId: 'stu-9',
      studentName: '=REMOVED, Eve',
      status: 'absent',
      timestamp: new Date('2026-10-26T01:40:00.000Z'),
      student: { studentId: '2022-9999', fullName: '=REMOVED, Eve' },
    },
  ],
}

function createPrisma(
  section: unknown = masterSection,
  sessionFixture: unknown = session,
  options: { sessionList?: unknown[]; records?: unknown[] } = {},
) {
  const sessionList = options.sessionList ?? []
  const records = options.records ?? []
  return {
    section: {
      findUnique: jest.fn().mockResolvedValue(section),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    session: {
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest.fn().mockResolvedValue(sessionFixture),
      findMany: jest
        .fn()
        .mockImplementation(({ where }: { where: { sectionId?: string; date?: { gte?: string; lte?: string } } }) =>
          (sessionList as Array<{ sectionId: string; date: string }>).filter(
            (item) =>
              (!where?.sectionId || item.sectionId === where.sectionId) &&
              (!where?.date?.gte || item.date >= where.date.gte) &&
              (!where?.date?.lte || item.date <= where.date.lte),
          ),
        ),
    },
    attendanceRecord: {
      findMany: jest
        .fn()
        .mockImplementation(({ where }: { where: { sessionId: { in: string[] } } }) =>
          (records as Array<{ sessionId: string }>).filter((record) => where.sessionId.in.includes(record.sessionId)),
        ),
    },
    institutionSetting: {
      findUnique: jest.fn(settingLookup),
    },
  }
}

/** Per-key institution settings, as the service reads them one at a time. */
const settingLookup = async ({ where }: { where: { key: string } }): Promise<{ value: string } | null> => {
  if (where.key === 'institution_name') return { value: 'Example Polytechnic of the Province' }
  if (where.key === 'institution_short_name') return { value: 'EPP' }
  if (where.key === 'institution_campus') return { value: 'Santa Maria' }
  return null
}

describe('DocsService', () => {
  it('keeps the master-list column order and widths stable', () => {
    expect(MASTER_LIST_COLUMNS.map((column) => column.header)).toEqual([
      'No.',
      'Student Number',
      'Full Name',
      'Course',
      'Year Level',
    ])
    expect(MASTER_LIST_COLUMNS.reduce((total, column) => total + column.width, 0)).toBe(495)
  })

  it('renders a valid PDF master list with a sanitized filename', async () => {
    const prisma = createPrisma()
    const service = new DocsService(prisma as never)

    const document = await service.masterList(teacher, 'sec-1', 'pdf')

    expect(document.filename).toBe('master-list-BSIT-1-A-COMP-20043.pdf')
    expect(document.contentType).toBe('application/pdf')
    expect(document.body.subarray(0, 4).toString()).toBe('%PDF')
    expect(document.body.length).toBeGreaterThan(1_000)
    expect(prisma.institutionSetting.findUnique).toHaveBeenCalledWith({
      where: { key: 'institution_name' },
      select: { value: true },
    })
  })

  it('saves the master list as a spreadsheet that Excel reads correctly', async () => {
    const service = new DocsService(createPrisma() as never)

    const document = await service.masterList(teacher, 'sec-1', 'csv')
    const body = document.body.toString('utf8')

    expect(document.filename).toMatch(/\.csv$/)
    expect(document.contentType).toContain('text/csv')
    expect(body.startsWith('\uFEFF')).toBe(true)
    expect(body.split('\n')[0]).toBe('\uFEFF"No.","Student Number","Full Name","Course","Year Level"')
  })

  it('renders a valid DOCX master list', async () => {
    const service = new DocsService(createPrisma() as never)

    const document = await service.masterList(teacher, 'sec-1', 'docx')

    expect(document.filename).toBe('master-list-BSIT-1-A-COMP-20043.docx')
    expect(document.contentType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    expect(document.body[0]).toBe(0x50)
    expect(document.body[1]).toBe(0x4b)
    expect(document.body.length).toBeGreaterThan(1_000)
  })

  it('sanitizes unsafe section and subject code characters in filenames', async () => {
    const unsafeSection = {
      ...masterSection,
      section: 'BSIT/1:../A',
      subject: { name: 'Software Engineering', code: 'COMP*200?' },
    }
    const service = new DocsService(createPrisma(unsafeSection) as never)

    const document = await service.masterList(teacher, 'sec-1', 'pdf')

    expect(document.filename).toBe('master-list-BSIT-1-A-COMP-200.pdf')
    expect(document.filename).not.toContain('/')
    expect(document.filename).not.toContain('..')
  })

  it('still renders when the institution setting is missing', async () => {
    const prisma = createPrisma()
    prisma.institutionSetting.findUnique.mockResolvedValue(null)
    const service = new DocsService(prisma as never)

    const document = await service.masterList(teacher, 'sec-1', 'pdf')

    expect(document.body.subarray(0, 4).toString()).toBe('%PDF')
  })

  describe('authorization', () => {
    it('forbids teachers from generating another teacher section master list', async () => {
      const service = new DocsService(createPrisma() as never)

      await expect(service.masterList(otherTeacher, 'sec-1', 'pdf')).rejects.toBeInstanceOf(ForbiddenException)
    })

    it('forbids a department admin outside the section scope', async () => {
      const prisma = createPrisma()
      const service = new DocsService(prisma as never)

      await expect(service.masterList(departmentAdmin, 'sec-1', 'pdf')).rejects.toBeInstanceOf(ForbiddenException)
      expect(prisma.section.findFirst).toHaveBeenCalledWith({
        where: { id: 'sec-1', teacher: { department: { equals: 'CCIS', mode: 'insensitive' } } },
        select: { id: true },
      })
    })

    it('allows an institution admin to generate any section master list', async () => {
      const prisma = createPrisma()
      const service = new DocsService(prisma as never)

      const document = await service.masterList(institutionAdmin, 'sec-1', 'pdf')

      expect(document.body.subarray(0, 4).toString()).toBe('%PDF')
      expect(prisma.section.findFirst).not.toHaveBeenCalled()
    })

    it('forbids students from reaching the service directly', async () => {
      const service = new DocsService(createPrisma() as never)

      await expect(service.masterList({ id: 'student-1', role: 'student' }, 'sec-1', 'pdf')).rejects.toBeInstanceOf(
        ForbiddenException,
      )
    })

    it('returns not found for an unknown section', async () => {
      const service = new DocsService(createPrisma(null) as never)

      await expect(service.masterList(teacher, 'missing', 'pdf')).rejects.toBeInstanceOf(NotFoundException)
    })

    it('forbids teachers from generating another teacher session attendance', async () => {
      const service = new DocsService(createPrisma() as never)

      await expect(service.sessionAttendance(otherTeacher, 'sess-1', 'csv')).rejects.toBeInstanceOf(ForbiddenException)
    })

    it('forbids a department admin outside the session scope', async () => {
      const prisma = createPrisma()
      const service = new DocsService(prisma as never)

      await expect(service.sessionAttendance(departmentAdmin, 'sess-1', 'csv')).rejects.toBeInstanceOf(
        ForbiddenException,
      )
      expect(prisma.section.findFirst).toHaveBeenCalled()
    })
  })

  describe('session attendance CSV', () => {
    it('escapes CSV values, includes pending rows, and appends counts', async () => {
      const service = new DocsService(createPrisma() as never)

      const document = await service.sessionAttendance(teacher, 'sess-1', 'csv')
      const csv = document.body.toString('utf8')
      const lines = csv.split('\n')

      expect(document.filename).toBe('attendance-BSIT-1-A-2026-10-26.csv')
      expect(document.contentType).toBe('text/csv; charset=utf-8')
      expect(document.body.subarray(0, 3)).not.toEqual(Buffer.from([0xef, 0xbb, 0xbf]))
      expect(lines[0]).toBe('"Student Number","Full Name","Course","Status","Timestamp"')
      expect(csv).toContain('"2023-0001","Alpha, Juan","","present","2026-10-26T01:00:00.000Z"')
      expect(csv).toContain('"2023-0003","Gamma, Ana","","pending",""')
      expect(csv).toContain('"Dela ""Cruz"", Ana"')
      expect(csv).toContain('"\'=REMOVED, Eve"')
      expect(lines).toContain('"Present","1"')
      expect(lines).toContain('"Late","1"')
      expect(lines).toContain('"Absent","1"')
      expect(lines).toContain('"Pending","1"')
      expect(lines).toContain('"Disputed","1"')
      expect(lines).toContain('"Excused","0"')
      expect(lines).toContain('"Total","5"')
    })

    it("lists each student's course with the same code as the student form", async () => {
      const enrolled = (id: string, program: string) => ({
        student: { id, studentId: `2024-${id}`, fullName: `Student ${id}`, program },
      })
      const fixture = {
        ...session,
        section: {
          ...session.section,
          enrollments: [
            enrolled('a', 'BSIT'),
            // Older accounts may hold the course's name.
            enrolled('b', 'BS Hospitality Management'),
            enrolled('c', 'Something Else'),
          ],
        },
        attendanceRecords: [],
      }
      const service = new DocsService(createPrisma(masterSection, fixture) as never)

      const csv = (await service.sessionAttendance(teacher, 'sess-1', 'csv')).body.toString('utf8')

      expect(csv).toContain('"2024-a","Student a","BSIT","pending",""')
      expect(csv).toContain('"2024-b","Student b","BSHM","pending",""')
      expect(csv).toContain('"2024-c","Student c","Something Else","pending",""')
    })

    it('renders a valid PDF session attendance report', async () => {
      const service = new DocsService(createPrisma() as never)

      const document = await service.sessionAttendance(teacher, 'sess-1', 'pdf')

      expect(document.filename).toBe('attendance-BSIT-1-A-2026-10-26.pdf')
      expect(document.contentType).toBe('application/pdf')
      expect(document.body.subarray(0, 4).toString()).toBe('%PDF')
      expect(document.body.length).toBeGreaterThan(1_000)
    })

    it('returns not found for an unknown session', async () => {
      const service = new DocsService(createPrisma(masterSection, null) as never)

      await expect(service.sessionAttendance(teacher, 'missing', 'csv')).rejects.toBeInstanceOf(NotFoundException)
    })
  })

  describe('section attendance report', () => {
    const today = formatCampusDate()
    const dayOffset = (days: number) => {
      const day = new Date(`${today}T00:00:00Z`)
      day.setUTCDate(day.getUTCDate() + days)
      return day.toISOString().slice(0, 10)
    }
    const rosterStudent = (id: string, studentNumber: string, fullName: string) => ({
      student: { id, studentId: studentNumber, fullName, program: 'BSIT' },
    })
    const reportSection = {
      id: 'sec-1',
      teacherId: 'teacher-1',
      section: 'BSIT 1-A',
      room: 'Room 201',
      semester: '2026-2027 First Semester',
      course: 'BSIT',
      subject: { name: 'Software Engineering', code: 'COMP 20043' },
      teacher: { fullName: 'Prof. Maria Santos' },
      enrollments: [
        rosterStudent('stu-1', '2023-0001', 'Alpha, Juan'),
        rosterStudent('stu-2', '2023-0002', 'Beta, Maria'),
        rosterStudent('stu-3', '2023-0003', 'Gamma, Ana'),
      ],
    }
    const reportSessions = [
      {
        id: 'sess-old',
        sectionId: 'sec-1',
        date: dayOffset(-40),
        startTime: '09:00',
        endTime: '10:30',
        endedAt: new Date(),
        isActive: false,
      },
      {
        id: 'sess-ended',
        sectionId: 'sec-1',
        date: dayOffset(-2),
        startTime: '09:00',
        endTime: '10:30',
        endedAt: new Date(),
        isActive: false,
      },
      {
        id: 'sess-active',
        sectionId: 'sec-1',
        date: today,
        activities: 'Lab practicum',
        startTime: '13:00',
        endTime: '14:30',
        endedAt: null,
        isActive: true,
      },
      {
        id: 'sess-future',
        sectionId: 'sec-1',
        date: dayOffset(5),
        startTime: '09:00',
        endTime: '10:30',
        endedAt: null,
        isActive: false,
      },
    ]
    const alpha = { studentId: '2023-0001', fullName: 'Alpha, Juan', program: 'BSIT' }
    const beta = { studentId: '2023-0002', fullName: 'Beta, Maria', program: 'BSIT' }
    const gamma = { studentId: '2023-0003', fullName: 'Gamma, Ana', program: 'BSIT' }
    const eve = { studentId: '2022-9999', fullName: '=REMOVED, Eve', program: null }
    const reportRecords = [
      { sessionId: 'sess-old', studentId: 'stu-1', studentName: 'Alpha, Juan', status: 'present', student: alpha },
      { sessionId: 'sess-ended', studentId: 'stu-1', studentName: 'Alpha, Juan', status: 'present', student: alpha },
      { sessionId: 'sess-ended', studentId: 'stu-2', studentName: 'Beta, Maria', status: 'absent', student: beta },
      { sessionId: 'sess-ended', studentId: 'stu-3', studentName: 'Gamma, Ana', status: 'excused', student: gamma },
      { sessionId: 'sess-ended', studentId: 'stu-9', studentName: '=REMOVED, Eve', status: 'absent', student: eve },
      { sessionId: 'sess-active', studentId: 'stu-1', studentName: 'Alpha, Juan', status: 'present', student: alpha },
      { sessionId: 'sess-active', studentId: 'stu-2', studentName: 'Beta, Maria', status: 'late', student: beta },
    ]
    const reportPrisma = () =>
      createPrisma(reportSection, session, { sessionList: reportSessions, records: reportRecords })

    it('ranges the export with one row per student, one column per class, and the totals beside them', async () => {
      const prisma = reportPrisma()
      const service = new DocsService(prisma as never)

      const document = await service.sectionAttendance(teacher, 'sec-1', 'csv', '30')
      const csv = document.body.toString('utf8')
      const lines = csv.replace(/^\uFEFF/, '').split('\n')

      expect(document.filename).toBe('attendance-BSIT-1-A-COMP-20043-last30days.csv')
      // Kept classes only: the ended one and the active one, both inside 30 days.
      const header = lines[0].split(',')
      expect(header).toHaveLength(2 + 2 + 6)
      expect(header.slice(-6)).toEqual(['"Present"', '"Late"', '"Absent"', '"Excused"', '"Incomplete"', '"Rate"'])
      // Present twice → 100%; Beta late and absent → 50%; excused Gamma has no counted class.
      expect(lines).toContain('"2023-0001","Alpha, Juan","P","P","2","0","0","0","0","100%"')
      expect(lines).toContain('"2023-0002","Beta, Maria","A","L","0","1","1","0","0","50%"')
      expect(lines).toContain('"2023-0003","Gamma, Ana","E","–","0","0","0","1","0","—"')
      expect(lines).toContain('"2022-9999","\'=REMOVED, Eve","A","–","0","0","1","0","0","0%"')
      // Every student is named once, however many classes there are.
      for (const name of ['Alpha, Juan', 'Beta, Maria', 'Gamma, Ana']) {
        expect(lines.filter((line) => line.includes(name))).toHaveLength(1)
      }
    })

    it('keeps a whole term of a full class to a few pages', async () => {
      const students = Array.from({ length: 45 }, (_, index) =>
        rosterStudent(`stu-${index}`, `2023-${index}`, `Student ${String(index).padStart(2, '0')}`),
      )
      const meetings = Array.from({ length: 32 }, (_, index) => ({
        ...reportSessions[1],
        id: `m-${index}`,
        date: dayOffset(-(32 - index) * 3),
      }))
      const records = meetings.flatMap((meeting) =>
        students.map(({ student }) => ({
          sessionId: meeting.id,
          studentId: student.id,
          studentName: student.fullName,
          status: 'present',
          student,
        })),
      )
      const service = new DocsService(
        createPrisma({ ...reportSection, enrollments: students }, session, {
          sessionList: meetings,
          records,
        }) as never,
      )

      const pdf = await service.sectionAttendance(teacher, 'sec-1', 'pdf', 'all')

      const pages = pdf.body.toString('latin1').match(/\/Type \/Page\b/g) ?? []
      expect(pages).toHaveLength(2)
    })

    it('uses the same grid for preview and CSV and preserves meeting numbers across date filters', async () => {
      const service = new DocsService(reportPrisma() as never)
      const options = { layout: 'meeting', details: ['rate', 'legend', 'notes', 'signatures'] } as const
      const selected = { layout: options.layout, details: [...options.details] }
      const preview = await service.sectionAttendancePreview(teacher, 'sec-1', '30', selected)
      const csv = (await service.sectionAttendance(teacher, 'sec-1', 'csv', '30', selected)).body.toString('utf8')

      expect(preview.columns).toEqual(['Student number', 'Student', 'Meeting 2', 'Meeting 3', 'Rate'])
      expect(preview.rows).toContainEqual(['2023-0003', 'Gamma, Ana', 'E', '–', '—'])
      expect(preview.rows).toContainEqual(['2022-9999', '=REMOVED, Eve', 'A', '–', '0%'])
      expect(preview.legend).toContain('? · Not yet final')
      expect(preview).not.toHaveProperty('grid')
      expect(preview.notes).toEqual([`Meeting 3 (${today}) — Lab practicum`])
      expect(preview.signatureLines).toHaveLength(2)
      expect(csv).toContain('"Student number","Student","Meeting 2","Meeting 3","Rate"')
      expect(csv).toContain('"2022-9999","\'=REMOVED, Eve","A","–","0%"')
      expect(csv).toContain('Lab practicum')
      expect(csv).not.toContain('Prepared by')
      expect(csv).not.toContain('Meeting 1')
    })

    it('keeps distinct weekly and date headers for separate meetings on the same day', async () => {
      const base = reportSessions[0]
      const matching = [
        { ...base, id: 'wk-1-a', date: '2024-08-05', startTime: '08:00' },
        { ...base, id: 'wk-1-b', date: '2024-08-05', startTime: '13:00' },
        { ...base, id: 'wk-2', date: '2024-08-12' },
        { ...base, id: 'wk-4', date: '2024-08-26' },
      ]
      const service = new DocsService(createPrisma(reportSection, session, { sessionList: matching }) as never)

      const dates = await service.sectionAttendancePreview(teacher, 'sec-1', 'all', { layout: 'date', details: [] })
      expect(dates.columns.slice(2)).toEqual(['Aug 5 (1)', 'Aug 5 (2)', 'Aug 12', 'Aug 26'])
      const weeks = await service.sectionAttendancePreview(teacher, 'sec-1', 'all', { layout: 'week', details: [] })
      expect(weeks.columns.slice(2)).toEqual(['W1-1', 'W1-2', 'W2', 'W4'])
      const combined = await service.sectionAttendancePreview(teacher, 'sec-1', 'all', {
        layout: 'week-date',
        details: [],
      })
      expect(combined.columns.slice(2)).toEqual(['W1 / Aug 5 (1)', 'W1 / Aug 5 (2)', 'W2 / Aug 12', 'W4 / Aug 26'])
    })

    it('uses summary-only columns, renders a customized PDF and enforces preview scope', async () => {
      const service = new DocsService(reportPrisma() as never)
      const options = {
        layout: 'summary' as const,
        details: ['totals', 'signatures'] as Array<'totals' | 'signatures'>,
      }
      const preview = await service.sectionAttendancePreview(teacher, 'sec-1', 'all', options)
      expect(preview.columns).toEqual([
        'Student number',
        'Student',
        'Present',
        'Late',
        'Absent',
        'Excused',
        'Incomplete',
      ])
      expect(preview.shownMeetings).toBe(0)
      expect(preview.meetingCount).toBe(3)
      const pdf = await service.sectionAttendance(teacher, 'sec-1', 'pdf', 'all', options)
      expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF')
      expect(pdf.body.length).toBeGreaterThan(1_000)
      await expect(service.sectionAttendancePreview(otherTeacher, 'sec-1', 'all', options)).rejects.toBeInstanceOf(
        ForbiddenException,
      )
    })

    it('uses the whole semester when the range is all and a PDF renders validly', async () => {
      const prisma = reportPrisma()
      const service = new DocsService(prisma as never)

      const pdf = await service.sectionAttendance(teacher, 'sec-1', 'pdf', 'all')

      expect(pdf.filename).toBe('attendance-BSIT-1-A-COMP-20043-semester.pdf')
      expect(pdf.contentType).toBe('application/pdf')
      expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF')
      expect(pdf.body.length).toBeGreaterThan(1_000)
      // No lower cutoff: the 40-day-old session is part of the semester export.
      const firstCall = prisma.session.findMany.mock.calls[0][0] as {
        where: { date?: { gte?: string; lte?: string } }
      }
      expect(firstCall.where.date?.gte).toBeUndefined()
      expect(firstCall.where.date?.lte).toBe(today)
    })

    it.each([
      ['7', 7],
      ['30', 30],
    ])('applies the last-%s-days cutoff from the campus calendar', async (range, days) => {
      const service = new DocsService(reportPrisma() as never)

      const preview = await service.sectionAttendancePreview(teacher, 'sec-1', range as '7' | '30', {
        layout: 'meeting',
        details: [],
      })

      // The 40-day-old class is outside, yet it still counts as Meeting 1 of the term.
      expect(getRecentCampusDateRange(days).startDate > dayOffset(-40)).toBe(true)
      expect(preview.columns).toEqual(['Student number', 'Student', 'Meeting 2', 'Meeting 3'])
    })

    it('forbids other teachers and out-of-scope administrators', async () => {
      const prisma = reportPrisma()
      const service = new DocsService(prisma as never)

      await expect(service.sectionAttendance(otherTeacher, 'sec-1', 'csv', '30')).rejects.toBeInstanceOf(
        ForbiddenException,
      )
      await expect(service.sectionAttendance(departmentAdmin, 'sec-1', 'csv', '30')).rejects.toBeInstanceOf(
        ForbiddenException,
      )
      expect(prisma.session.findMany).not.toHaveBeenCalled()
      expect(prisma.section.findFirst).toHaveBeenCalled()
    })

    it('returns not found for an unknown section', async () => {
      const service = new DocsService(createPrisma(null) as never)

      await expect(service.sectionAttendance(teacher, 'missing', 'csv', '30')).rejects.toBeInstanceOf(NotFoundException)
    })

    it('keeps only sessions that ran when building the rows (pure)', () => {
      const built = buildSectionAttendanceRows(
        {
          section: {
            section: 'BSIT 1-A',
            course: 'BSIT',
            semester: '2026-2027 First Semester',
            room: 'Room 201',
            subject: { name: 'Software Engineering', code: 'COMP 20043' },
            teacher: { fullName: 'Prof. Maria Santos' },
            enrollments: [
              rosterStudent('stu-1', '2023-0001', 'Alpha, Juan'),
              rosterStudent('stu-2', '2023-0002', 'Beta, Maria'),
            ],
          },
          sessions: [
            { id: 'a', date: today, startTime: '09:00', endTime: '10:00', endedAt: null, isActive: false },
            { id: 'b', date: today, startTime: '13:00', endTime: '14:00', endedAt: new Date(), isActive: false },
            { id: 'c', date: dayOffset(3), startTime: '09:00', endTime: '10:00', endedAt: new Date(), isActive: false },
          ],
          records: [
            { sessionId: 'b', studentId: 'stu-1', studentName: 'Alpha, Juan', status: 'present', student: alpha },
            { sessionId: 'b', studentId: 'stu-9', studentName: '=REMOVED, Eve', status: 'absent', student: eve },
          ],
        },
        today,
      )

      // Session a (no records, never ended, not active) and future session c drop out.
      expect(built.sessions.map((session) => session.id)).toEqual(['b'])
      expect(built.detail).toEqual([
        { date: today, time: '13:00-14:00', studentNumber: '2023-0001', fullName: 'Alpha, Juan', status: 'Present' },
        { date: today, time: '13:00-14:00', studentNumber: '2023-0002', fullName: 'Beta, Maria', status: 'Pending' },
        { date: today, time: '13:00-14:00', studentNumber: '2022-9999', fullName: '=REMOVED, Eve', status: 'Absent' },
      ])
      expect(built.counts).toEqual({ present: 1, pending: 1, absent: 1 })
      expect(built.summary.map((row) => row.rate)).toEqual(['100%', '—', '0%'])
    })

    it('labels the range for the document header (pure)', () => {
      expect(sectionRangeLabel('all', undefined, today)).toBe('Range: whole semester')
      expect(sectionRangeLabel('7', getRecentCampusDateRange(7).startDate, today)).toContain('last 7 days')
    })
  })

  describe('class record (F4)', () => {
    const classRecordSection = {
      id: 'sec-1',
      teacherId: 'teacher-1',
      section: 'BSIT 1-A',
      room: 'Room 201',
      semester: '2026-2027 First Semester',
      subject: { name: 'Software Engineering', code: 'COMP 20043' },
      teacher: { fullName: 'Prof. Maria Santos', department: 'CCIS' },
      enrollments: [
        { student: { id: 'stu-1', studentId: '2023-0001', fullName: 'Alpha, Juan' } },
        { student: { id: 'stu-2', studentId: '2023-0002', fullName: 'Beta, Maria' } },
        { student: { id: 'stu-3', studentId: '2023-0003', fullName: 'Gamma, Ana' } },
      ],
      sessions: [
        { id: 'sess-w1a', date: '2026-08-10', startTime: '08:00' },
        { id: 'sess-w1b', date: '2026-08-11', startTime: '08:00' },
        { id: 'sess-w2', date: '2026-08-17', startTime: '08:00' },
        { id: 'sess-w3', date: '2026-08-24', startTime: '08:00' },
        { id: 'sess-w6', date: '2026-09-14', startTime: '08:00' },
        { id: 'sess-beyond', date: '2026-12-14', startTime: '08:00' },
      ],
    }

    const classRecords = [
      {
        studentId: 'stu-1',
        status: 'present',
        sessionId: 'sess-w1a',
      },
      {
        studentId: 'stu-1',
        status: 'absent',
        sessionId: 'sess-w1b',
      },
      {
        studentId: 'stu-1',
        status: 'absent',
        sessionId: 'sess-w2',
      },
      {
        studentId: 'stu-1',
        status: 'excused',
        sessionId: 'sess-w3',
      },
      {
        studentId: 'stu-1',
        status: 'incomplete',
        sessionId: 'sess-w6',
      },
      {
        studentId: 'stu-2',
        status: 'present',
        sessionId: 'sess-w1a',
      },
      {
        studentId: 'stu-1',
        status: 'absent',
        sessionId: 'sess-beyond',
      },
    ]

    function createClassRecordPrisma(section: unknown = classRecordSection, records: unknown = classRecords) {
      return {
        section: {
          findUnique: jest.fn().mockResolvedValue(section),
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
        },
        attendanceRecord: { findMany: jest.fn().mockResolvedValue(records) },
        institutionSetting: {
          findUnique: jest.fn(settingLookup),
        },
      }
    }

    const roster = [
      { studentId: 'stu-1', studentNumber: '2023-0001', fullName: 'Alpha, Juan' },
      { studentId: 'stu-2', studentNumber: '2023-0002', fullName: 'Beta, Maria' },
      { studentId: 'stu-3', studentNumber: '2023-0003', fullName: 'Gamma, Ana' },
    ]

    it('derives 18 Monday-anchored weeks from the week of the first class', () => {
      const inTerm = classRecordSection.sessions.filter((item) => item.id !== 'sess-beyond')
      const grid = buildClassRecordGrid(inTerm, classRecords, roster, CLASS_RECORD_WEEKS)

      expect(grid.weeks).toBe(18)
      expect(grid.startIso).toBe('2026-08-10')
      expect(grid.endIso).toBe('2026-12-13')
      expect(grid.weekHeaders).toEqual(Array.from({ length: 18 }, (_, index) => `W${index + 1}`))
    })

    it('keeps the first week of a term that starts in the middle of one', () => {
      const midWeek = [
        { id: 'wed', date: '2026-08-12', startTime: '08:00' },
        { id: 'next', date: '2026-08-19', startTime: '08:00' },
      ]
      const marks = midWeek.map((item) => ({ studentId: 'stu-1', status: 'present', sessionId: item.id }))

      const grid = buildClassRecordGrid(midWeek, marks, roster, CLASS_RECORD_WEEKS)

      expect(grid.startIso).toBe('2026-08-10')
      expect(grid.rows[0].cells.slice(0, 2)).toEqual(['P', 'P'])
      expect(grid.rows[0].totals.present).toBe(2)
    })

    it('adds columns for a term longer than 18 weeks instead of dropping its last classes', () => {
      const grid = buildClassRecordGrid(classRecordSection.sessions, classRecords, roster, CLASS_RECORD_WEEKS)

      expect(grid.weeks).toBe(19)
      expect(grid.rows[0].cells[18]).toBe('A')
      expect(grid.rows[0].totals.absent).toBe(3)
    })

    it('heads the same marks by class date, or by week and date', () => {
      const inTerm = classRecordSection.sessions.filter((item) => item.id !== 'sess-beyond')
      const grid = buildClassRecordGrid(inTerm, classRecords, roster, CLASS_RECORD_WEEKS)

      const byDate = buildClassRecordSheet(grid, inTerm, classRecords, 'date', '2026-12-31')
      expect(byDate.headings).toEqual(['Aug 10', 'Aug 11', 'Aug 17', 'Aug 24', 'Sep 14'])
      expect(byDate.columns.map((column) => column.band)).toEqual(['August', 'August', 'August', 'August', 'September'])
      expect(byDate.rows[0].cells).toEqual(['P', 'A', 'A', 'E', 'I'])
      expect(byDate.rows[1].cells).toEqual(['P', '–', '–', '–', '–'])
      // The figures are the same under every heading.
      expect(byDate.rows.map((row) => row.rate)).toEqual(grid.rows.map((row) => row.rate))

      const both = buildClassRecordSheet(grid, inTerm, classRecords, 'week-date', '2026-12-31')
      expect(both.headings).toEqual(['W1 / Aug 10', 'W1 / Aug 11', 'W2 / Aug 17', 'W3 / Aug 24', 'W6 / Sep 14'])

      // A class that has not happened yet has no column.
      const early = buildClassRecordSheet(grid, inTerm, [], 'date', '2026-08-31')
      expect(early.headings).toEqual([])
    })

    it('saves the class record as a spreadsheet', async () => {
      const service = new DocsService(createClassRecordPrisma() as never)

      const document = await service.classRecord(teacher, 'sec-1', 'csv', null, 'date')
      const lines = document.body
        .toString('utf8')
        .replace(/^\uFEFF/, '')
        .split('\n')

      expect(document.filename).toMatch(/\.csv$/)
      expect(lines[0].startsWith('"No.","Student Number","Full Name","Aug 10"')).toBe(true)
      expect(lines[0].endsWith('"P","L","A","E","Rate %"')).toBe(true)
      expect(lines.filter((line) => line.includes('Alpha, Juan'))).toHaveLength(1)
    })

    it('maps statuses to week symbols, joins multi-session weeks, and keeps no-session dashes', () => {
      const grid = buildClassRecordGrid(classRecordSection.sessions, classRecords, roster, CLASS_RECORD_WEEKS)
      const [alpha, beta, gamma] = grid.rows

      expect(CLASS_RECORD_WEEK_SYMBOLS).toEqual({
        present: 'P',
        late: 'L',
        absent: 'A',
        excused: 'E',
        incomplete: 'I',
      })
      // Alpha: two sessions in W1 join chronologically; W3 excused; W6 incomplete (I).
      expect(alpha.cells[0]).toBe('P/A')
      expect(alpha.cells[1]).toBe('A')
      expect(alpha.cells[2]).toBe('E')
      expect(alpha.cells[5]).toBe('I')
      expect(alpha.cells[4]).toBe('–')
      // Alpha has final rows only in W1 (two sessions), W2, W3, and W6; the
      // overwritten beyond-W18 session lands nowhere. 18 − 4 renderable
      // session weeks = 14 dashes.
      expect(alpha.cells.filter((cell) => cell === '–')).toHaveLength(14)
      expect(beta.cells[0]).toBe('P')
      expect(beta.cells.slice(1).every((cell) => cell === '–')).toBe(true)
      // A student without any final record shows dashes even in session weeks.
      expect(gamma.cells.every((cell) => cell === '–')).toBe(true)
    })

    it('computes row totals and the rate using the standing denominator rule', () => {
      const grid = buildClassRecordGrid(classRecordSection.sessions, classRecords, roster, CLASS_RECORD_WEEKS)
      const [alpha, beta, gamma] = grid.rows

      expect(alpha.totals).toEqual({ present: 1, late: 0, absent: 3, excused: 1 })
      // counted = P1 + A3 + I1 = 5, attended = P1 → 20%; excused excluded, incomplete included.
      expect(alpha.rate).toBe('20%')
      expect(beta.totals).toEqual({ present: 1, late: 0, absent: 0, excused: 0 })
      expect(beta.rate).toBe('100%')
      expect(gamma.rate).toBe('–')
      expect(gamma.totals).toEqual({ present: 0, late: 0, absent: 0, excused: 0 })
    })

    it('snaps the ?from anchor override to the first Monday on/after it and drops earlier sessions', () => {
      const grid = buildClassRecordGrid(
        classRecordSection.sessions,
        classRecords,
        roster,
        CLASS_RECORD_WEEKS,
        '2026-08-14',
      )
      expect(grid.startIso).toBe('2026-08-17')
      // The Aug 10/11 sessions precede the override anchor and render nowhere.
      expect(grid.rows[0].cells[0]).toBe('A')
      expect(grid.rows[0].cells[1]).toBe('E')
      expect(grid.rows[0].rate).toBe('0%')
    })

    it('renders a valid PDF class record for the owning teacher with the official filename', async () => {
      const prisma = createClassRecordPrisma()
      const service = new DocsService(prisma as never)

      const document = await service.classRecord(teacher, 'sec-1', 'pdf')

      expect(document.filename).toBe('EPP-ClassRecord-COMP-20043-BSIT-1-A-2026-2027-First-Semester.pdf')
      expect(document.contentType).toBe('application/pdf')
      expect(document.body.subarray(0, 4).toString()).toBe('%PDF')
      expect(document.body.length).toBeGreaterThan(1_000)
      // The PDF Info dictionary is uncompressed — the title must be present.
      expect(document.body.toString('latin1')).toContain('(OFFICIAL CLASS RECORD)')
      expect(prisma.attendanceRecord.findMany).toHaveBeenCalledWith({
        where: { sectionId: 'sec-1' },
        select: { studentId: true, status: true, sessionId: true },
      })
      expect(prisma.section.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'sec-1' } }))
      // Roster/sessions come pre-ordered by the query; the builder must not reorder.
      expect(prisma.section.findUnique.mock.calls[0][0].select.sessions.orderBy).toEqual([
        { date: 'asc' },
        { startTime: 'asc' },
      ])
      expect(prisma.section.findUnique.mock.calls[0][0].select.enrollments.orderBy).toEqual({
        student: { fullName: 'asc' },
      })
    })

    it('renders a valid DOCX class record', async () => {
      const service = new DocsService(createClassRecordPrisma() as never)

      const document = await service.classRecord(teacher, 'sec-1', 'docx')

      expect(document.filename).toBe('EPP-ClassRecord-COMP-20043-BSIT-1-A-2026-2027-First-Semester.docx')
      expect(document.contentType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      expect(document.body[0]).toBe(0x50)
      expect(document.body[1]).toBe(0x4b)
      expect(document.body.length).toBeGreaterThan(1_000)
    })

    it('returns not found for an unknown section', async () => {
      const service = new DocsService(createClassRecordPrisma(null) as never)

      await expect(service.classRecord(teacher, 'missing', 'pdf')).rejects.toBeInstanceOf(NotFoundException)
    })

    describe('scope matrix', () => {
      it('allows the owning teacher without scoping queries', async () => {
        const prisma = createClassRecordPrisma()
        const service = new DocsService(prisma as never)

        await expect(service.classRecord(teacher, 'sec-1', 'pdf')).resolves.toMatchObject({
          contentType: 'application/pdf',
        })
        expect(prisma.section.findFirst).not.toHaveBeenCalled()
      })

      it('forbids a colleague teacher without the academic-oversight designation', async () => {
        const service = new DocsService(createClassRecordPrisma() as never)

        await expect(service.classRecord(otherTeacher, 'sec-1', 'pdf')).rejects.toBeInstanceOf(ForbiddenException)
      })

      it.each([
        ['CCIS', true],
        ['CEP', false],
        [null, false],
      ])('opens the class record to a department head with department %s: %j', async (department, allowed) => {
        const prisma = createClassRecordPrisma()
        const head: RequestUser = { id: 'head-1', role: 'teacher', isDepartmentHead: true, department }
        const service = new DocsService(prisma as never)

        const result = service.classRecord(head, 'sec-1', 'pdf')
        if (allowed) {
          await expect(result).resolves.toMatchObject({ contentType: 'application/pdf' })
          expect(prisma.section.findFirst).not.toHaveBeenCalled()
        } else {
          await expect(result).rejects.toBeInstanceOf(ForbiddenException)
        }
      })

      describe('in course mode (COURSE_SCOPE_MODE=course)', () => {
        const original = process.env.COURSE_SCOPE_MODE
        beforeEach(() => {
          process.env.COURSE_SCOPE_MODE = 'course'
        })
        afterEach(() => {
          if (original === undefined) delete process.env.COURSE_SCOPE_MODE
          else process.env.COURSE_SCOPE_MODE = original
        })

        it.each([
          ['BSIT head', { managedCourses: ['BSIT'] }, true],
          ['BSHM head', { managedCourses: ['BSHM'] }, false],
          ['Head of Academic Programs', { managesAllCourses: true }, true],
          ['head with no courses', {}, false],
        ])('opens the class record of a BSIT section to the %s: %j', async (_label, scope, allowed) => {
          // The section teacher's department is irrelevant in course mode.
          const prisma = createClassRecordPrisma({
            ...(classRecordSection as object),
            course: 'BSIT',
            teacher: { fullName: 'Prof. Cruz', department: 'Unspecified' },
          })
          const head: RequestUser = {
            id: 'head-1',
            role: 'teacher',
            isDepartmentHead: true,
            department: 'CCIS',
            ...scope,
          }
          const result = new DocsService(prisma as never).classRecord(head, 'sec-1', 'pdf')
          if (allowed) await expect(result).resolves.toMatchObject({ contentType: 'application/pdf' })
          else await expect(result).rejects.toBeInstanceOf(ForbiddenException)
        })
      })

      it('keeps department admins behind adminSectionInScope and institution admins open', async () => {
        const denied = createClassRecordPrisma()
        const departmentAdminService = new DocsService(denied as never)

        await expect(departmentAdminService.classRecord(departmentAdmin, 'sec-1', 'pdf')).rejects.toBeInstanceOf(
          ForbiddenException,
        )
        expect(denied.section.findFirst).toHaveBeenCalledWith({
          where: { id: 'sec-1', teacher: { department: { equals: 'CCIS', mode: 'insensitive' } } },
          select: { id: true },
        })

        const allowed = createClassRecordPrisma()
        await expect(
          new DocsService(allowed as never).classRecord(institutionAdmin, 'sec-1', 'pdf'),
        ).resolves.toMatchObject({
          contentType: 'application/pdf',
        })
        expect(allowed.section.findFirst).not.toHaveBeenCalled()
      })

      it('forbids students from reaching the service directly', async () => {
        const service = new DocsService(createClassRecordPrisma() as never)

        await expect(service.classRecord({ id: 'student-1', role: 'student' }, 'sec-1', 'pdf')).rejects.toBeInstanceOf(
          ForbiddenException,
        )
      })
    })
  })

  describe('DPO summary (F6)', () => {
    const itCoordinator: RequestUser = { id: 'teacher-it', role: 'teacher', isItCoordinator: true }
    const plainFaculty: RequestUser = { id: 'teacher-x', role: 'teacher' }
    const student: RequestUser = { id: 'student-1', role: 'student' }

    function createDpoPrisma(options: { retentionDays?: string; covered?: number; totalActive?: number } = {}) {
      return {
        institutionSetting: {
          findUnique: jest.fn(async ({ where }: { where: { key: string } }) =>
            where.key === 'geolocation_retention_days' && options.retentionDays
              ? { value: options.retentionDays }
              : settingLookup({ where }),
          ),
        },
        attendanceRecord: { count: jest.fn().mockResolvedValue(0) },
        scanAttempt: { count: jest.fn().mockResolvedValue(0) },
        user: {
          count: jest
            .fn()
            .mockResolvedValueOnce(options.covered ?? 0)
            .mockResolvedValueOnce(options.totalActive ?? 0),
        },
      }
    }

    const config = { get: jest.fn(() => '2026-09-05') }

    it('is limited to IT coordinators and institution administrators', async () => {
      const allowed = createDpoPrisma()
      await expect(
        new DocsService(allowed as never, config as never).dpoSummary(itCoordinator, 'pdf'),
      ).resolves.toMatchObject({ filename: 'dpo-summary.pdf', contentType: 'application/pdf' })
      await expect(
        new DocsService(allowed as never, config as never).dpoSummary(institutionAdmin, 'pdf'),
      ).resolves.toMatchObject({
        filename: 'dpo-summary.pdf',
      })

      const denied = createDpoPrisma()
      await expect(
        new DocsService(denied as never, config as never).dpoSummary(plainFaculty, 'pdf'),
      ).rejects.toBeInstanceOf(ForbiddenException)
      await expect(new DocsService(denied as never, config as never).dpoSummary(student, 'pdf')).rejects.toBeInstanceOf(
        ForbiddenException,
      )
    })

    it('computes the retention attestation and consent coverage live at render time', async () => {
      const prisma = createDpoPrisma({ retentionDays: '75', covered: 3, totalActive: 4 })
      const service = new DocsService(prisma as never, config as never)

      await service.dpoSummary(itCoordinator, 'pdf')

      const retentionWhere = prisma.attendanceRecord.count.mock.calls[0][0].where
      expect(retentionWhere.OR).toEqual([{ latitude: { not: null } }, { longitude: { not: null } }])
      const cutoff = retentionWhere.timestamp.lt as Date
      expect(Date.now() - cutoff.getTime()).toBeGreaterThanOrEqual(74 * 24 * 60 * 60 * 1000)
      expect(prisma.scanAttempt.count).toHaveBeenCalledWith({
        where: expect.objectContaining({ OR: expect.anything() }),
      })
      expect(prisma.user.count).toHaveBeenNthCalledWith(1, {
        where: { isActive: true, privacyConsentVersion: '2026-09-05' },
      })
      expect(prisma.user.count).toHaveBeenNthCalledWith(2, { where: { isActive: true } })
      expect(prisma.institutionSetting.findUnique).toHaveBeenCalledWith({
        where: { key: 'geolocation_retention_days' },
        select: { value: true },
      })
    })

    it('renders a valid PDF one-pager with the inventory table and sections', async () => {
      const service = new DocsService(createDpoPrisma({ covered: 7, totalActive: 8 }) as never, config as never)

      const document = await service.dpoSummary(itCoordinator, 'pdf')

      expect(document.filename).toBe('dpo-summary.pdf')
      expect(document.contentType).toBe('application/pdf')
      expect(document.body.subarray(0, 4).toString()).toBe('%PDF')
      const raw = document.body.toString('latin1')
      expect(raw).toContain('DATA PROTECTION OFFICER')
      expect(raw).toContain('RA 10173')
      expect(raw).toContain('/Count 1')
    })

    it('renders a valid DOCX DPO summary', async () => {
      const service = new DocsService(createDpoPrisma() as never, config as never)

      const document = await service.dpoSummary(itCoordinator, 'docx')

      expect(document.filename).toBe('dpo-summary.docx')
      expect(document.contentType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      expect(document.body[0]).toBe(0x50)
      expect(document.body[1]).toBe(0x4b)
      expect(document.body.length).toBeGreaterThan(500)
    })

    it('defaults the retention attestation to 30 days when the setting row is absent', async () => {
      const prisma = createDpoPrisma()
      const service = new DocsService(prisma as never, config as never)

      await service.dpoSummary(itCoordinator, 'pdf')

      const cutoff = prisma.attendanceRecord.count.mock.calls[0][0].where.timestamp.lt as Date
      expect(Date.now() - cutoff.getTime()).toBeGreaterThanOrEqual(29 * 24 * 60 * 60 * 1000)
      expect(Date.now() - cutoff.getTime()).toBeLessThanOrEqual(31 * 24 * 60 * 60 * 1000)
    })
  })

  describe('at-risk referral notice (F5, WF-LD7)', () => {
    const headOfCcIs: RequestUser = { id: 'head-ccis', role: 'teacher', department: 'CCIS', isDepartmentHead: true }
    const plainFaculty: RequestUser = { id: 'teacher-2', role: 'teacher' }
    const student: RequestUser = { id: 'student-1', role: 'student' }

    const noticeReferral = {
      id: 'ref-1',
      studentId: 'stu-1',
      sectionId: 'sec-1',
      generatedById: 'teacher-1',
      status: 'generated',
      note: 'Two consecutive absences.',
      createdAt: new Date('2026-11-02T01:00:00.000Z'),
      updatedAt: new Date('2026-11-02T01:00:00.000Z'),
      student: { id: 'stu-1', studentId: '2023-0001', fullName: 'Juan Dela Cruz', program: 'BSIT' },
      section: {
        teacherId: 'teacher-1',
        section: 'BSIT 1-A',
        semester: '2026-2027 First Semester',
        subject: { name: 'Software Engineering', code: 'COMP 20043' },
        teacher: { fullName: 'Prof. Maria Santos', department: 'CCIS' },
      },
      generatedBy: { fullName: 'Prof. Maria Santos' },
    }

    function createNoticePrisma() {
      return {
        atRiskReferral: { findUnique: jest.fn().mockResolvedValue(noticeReferral) },
        session: { count: jest.fn().mockResolvedValue(0) },
        section: {
          findUnique: jest.fn(),
          findFirst: jest.fn(
            async ({ where }: { where: { id: string; teacher: { department: { equals: string } } } }) =>
              where.teacher.department.equals === 'CCIS' ? { id: where.id } : null,
          ),
        },
        institutionSetting: {
          findUnique: jest.fn(async ({ where }: { where: { key: string } }) =>
            where.key === 'attendance_min_rate_percent' ? { value: '75' } : settingLookup({ where }),
          ),
        },
        attendanceRecord: {
          groupBy: jest.fn().mockResolvedValue([
            { status: 'present', _count: { _all: 15 } },
            { status: 'absent', _count: { _all: 5 } },
          ]),
          findMany: jest.fn().mockResolvedValue([
            {
              timestamp: new Date('2026-10-27T01:00:00.000Z'),
              notes: null,
              session: { date: '2026-10-27', startTime: '08:00' },
            },
            {
              timestamp: new Date('2026-10-20T01:00:00.000Z'),
              notes: null,
              session: { date: '2026-10-20', startTime: '08:00' },
            },
          ]),
        },
      }
    }

    it('probes the directive-mandated content pieces', () => {
      expect(AT_RISK_NOTICE_TITLE).toBe('NOTICE OF IMPENDING DROP')
      const citations = atRiskNoticeCitationLines('EPP').join(' ')
      expect(citations).toContain('CHED CMO No. 40')
      expect(citations).toContain('Article V, Section 21')
      expect(citations).toContain('EPP Student Handbook')
      expect(AT_RISK_NOTICE_ACTIONS).toEqual(['Guidance counseling', 'Chair consultation', 'Parental contact'])
      expect(AT_RISK_NOTICE_SIGNOFFS).toEqual(['Advisor', 'Guidance Counselor', 'Department Chairperson'])
      expect(noticeComputationLine(5, 20)).toBe(
        '5 unexcused absences of 20 sessions = 25% — at/below the 20% impending-drop threshold',
      )
      expect(noticeComputationLine(0, 20)).toBe(
        '0 unexcused absences of 20 sessions = 0% — at/below the 20% impending-drop threshold',
      )
    })

    it('builds the threshold-counting absence ledger sorted by session date', () => {
      const rows = buildNoticeLedgerRows([
        {
          timestamp: new Date('2026-10-27T01:00:00.000Z'),
          notes: null,
          session: { date: '2026-10-27', startTime: '10:00' },
        },
        {
          timestamp: new Date('2026-10-13T01:00:00.000Z'),
          notes: 'excuse rejected',
          session: { date: '2026-10-13', startTime: '08:00' },
        },
        { timestamp: new Date('2026-10-20T01:00:00.000Z'), notes: null, session: null },
      ])
      expect(rows).toEqual([
        { date: '2026-10-13', time: '08:00', status: 'absent' },
        { date: '2026-10-20', status: 'absent' },
        { date: '2026-10-27', time: '10:00', status: 'absent' },
      ])
    })

    it('renders the official PDF with the engine stats, ledger, and citation header', async () => {
      const prisma = createNoticePrisma()
      const service = new DocsService(prisma as never)

      const document = await service.atRiskNotice(teacherNoticeOwner(), 'ref-1', 'pdf')

      expect(document.filename).toBe('EPP-AtRiskNotice-2023-0001-BSIT-1-A.pdf')
      expect(document.contentType).toBe('application/pdf')
      expect(document.body.subarray(0, 4).toString()).toBe('%PDF')
      expect(document.body.length).toBeGreaterThan(1_000)
      const raw = document.body.toString('latin1')
      expect(raw).toContain('NOTICE OF IMPENDING DROP')
      // The absence ledger and classification reuse the deterministic engine.
      expect(prisma.attendanceRecord.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ by: ['status'], where: { sectionId: 'sec-1', studentId: 'stu-1' } }),
      )
      expect(prisma.attendanceRecord.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { sectionId: 'sec-1', studentId: 'stu-1', status: 'absent' },
        }),
      )
    })

    it('renders the DOCX twin', async () => {
      const service = new DocsService(createNoticePrisma() as never)

      const document = await service.atRiskNotice(teacherNoticeOwner(), 'ref-1', 'docx')

      expect(document.filename).toBe('EPP-AtRiskNotice-2023-0001-BSIT-1-A.docx')
      expect(document.contentType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      expect(document.body[0]).toBe(0x50)
      expect(document.body[1]).toBe(0x4b)
      expect(document.body.length).toBeGreaterThan(500)
    })

    function teacherNoticeOwner(): RequestUser {
      return { id: 'teacher-1', role: 'teacher' }
    }

    it('scopes like the referral read: owner/dept-head allowed, others rejected', async () => {
      const allowed = createNoticePrisma()
      const service = new DocsService(allowed as never)
      // The owning teacher and the department head of the section teacher pass.
      await expect(service.atRiskNotice(teacherNoticeOwner(), 'ref-1', 'pdf')).resolves.toBeTruthy()
      await expect(service.atRiskNotice(headOfCcIs, 'ref-1', 'pdf')).resolves.toBeTruthy()

      const denied = createNoticePrisma()
      const deniedService = new DocsService(denied as never)
      await expect(deniedService.atRiskNotice(plainFaculty, 'ref-1', 'pdf')).rejects.toBeInstanceOf(ForbiddenException)
      await expect(deniedService.atRiskNotice(student, 'ref-1', 'pdf')).rejects.toBeInstanceOf(ForbiddenException)

      // A department-scoped super admin outside the department is rejected.
      const scopedAdmin: RequestUser = { id: 'admin-2', role: 'super_admin', scope: 'department', department: 'COE' }
      await expect(deniedService.atRiskNotice(scopedAdmin, 'ref-1', 'pdf')).rejects.toBeInstanceOf(ForbiddenException)
      expect(denied.section.findFirst).toHaveBeenCalledWith({
        where: { id: 'sec-1', teacher: { department: { equals: 'COE', mode: 'insensitive' } } },
        select: { id: true },
      })
    })

    it('throws NotFound for an unknown referral', async () => {
      const prisma = createNoticePrisma()
      prisma.atRiskReferral.findUnique.mockResolvedValue(null)
      const service = new DocsService(prisma as never)

      await expect(service.atRiskNotice(teacherNoticeOwner(), 'ref-missing', 'pdf')).rejects.toBeInstanceOf(
        NotFoundException,
      )
    })
  })
})
