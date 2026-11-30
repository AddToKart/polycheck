import { AttendanceInsightsService } from './attendance-insights.service'
import { AttendanceScopeService } from './attendance-scope.service'
import type { RequestUser } from '../auth/authenticated-principal'

const admin: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }
const teacher: RequestUser = { id: 'teacher-1', role: 'teacher' }

const section = (id: string, name: string, teacherId: string, teacherName: string, enrollments: number) => ({
  id,
  section: name,
  course: 'BSIT',
  subjectId: 'subj-1',
  subject: { name: 'Algorithms', code: 'CS 201' },
  teacherId,
  teacher: { fullName: teacherName },
  _count: { enrollments },
})

const session = (id: string, sectionId: string, date: string, over: Record<string, unknown> = {}) => ({
  id,
  sectionId,
  date,
  startTime: '09:00',
  endTime: '10:30',
  room: 'ITL207',
  mode: 'in_person',
  isActive: false,
  endedAt: new Date(`${date}T03:00:00Z`),
  ...over,
})

const sessions = [
  session('ses-1', 'sec-1', '2026-11-02'),
  session('ses-2', 'sec-1', '2026-11-09', { mode: 'online' }),
  // Created but never started: it is not a class that was held.
  session('ses-3', 'sec-1', '2026-11-16', { endedAt: null }),
]

const marksBySession = [
  { sessionId: 'ses-1', status: 'present', _count: { _all: 2 } },
  { sessionId: 'ses-1', status: 'absent', _count: { _all: 2 } },
  { sessionId: 'ses-2', status: 'late', _count: { _all: 3 } },
  { sessionId: 'ses-2', status: 'excused', _count: { _all: 1 } },
]

const marksByStudent = [
  { studentId: 's-1', sectionId: 'sec-1', status: 'present', _count: { _all: 1 } },
  { studentId: 's-1', sectionId: 'sec-1', status: 'late', _count: { _all: 1 } },
  { studentId: 's-2', sectionId: 'sec-1', status: 'absent', _count: { _all: 2 } },
]

function makeService() {
  const prisma = {
    session: { findMany: jest.fn().mockResolvedValue(sessions) },
    attendanceRecord: {
      groupBy: jest.fn(({ by }: { by: string[] }) =>
        Promise.resolve(by.includes('studentId') ? marksByStudent : marksBySession),
      ),
    },
    section: {
      findMany: jest
        .fn()
        .mockResolvedValue([section('sec-1', 'A', 't-1', 'Ana Cruz', 4), section('sec-2', 'B', 't-2', 'Ben Reyes', 5)]),
    },
    user: {
      findMany: jest.fn().mockResolvedValue([
        { id: 's-1', fullName: 'Dela Cruz, Juan', studentId: '2026-00001', program: 'BSIT' },
        { id: 's-2', fullName: 'Santos, Maria', studentId: '2026-00002', program: 'BSIT' },
      ]),
    },
    institutionSetting: { findUnique: jest.fn().mockResolvedValue({ value: '75' }) },
  }
  const scope = new AttendanceScopeService(prisma as never)
  return { prisma, service: new AttendanceInsightsService(prisma as never, scope) }
}

describe('AttendanceInsightsService', () => {
  const dates = { startDate: '2026-11-01', endDate: '2026-11-30' }

  it('rates marks by the standing rule and counts only classes that ran', async () => {
    const { service } = makeService()

    const overview = await service.overview(admin, dates)

    // 2 present + 3 late out of those plus 2 absent; excused is left out.
    expect(overview.totals).toMatchObject({ attended: 5, counted: 7, attendanceRate: 71.4, totalMarks: 8 })
    expect(overview.totals).toMatchObject({ classesHeld: 2, classesHeldOnline: 1, classesNotStarted: 1 })
    expect(overview.totals).toMatchObject({ students: 2, studentsBelowRequired: 1, sectionsBelowRequired: 1 })
    expect(overview.days.map((day) => [day.date, day.classesHeld])).toEqual([
      ['2026-11-02', 1],
      ['2026-11-09', 1],
    ])
  })

  it('lists a section that has not held a class, so nothing goes unnoticed', async () => {
    const { service } = makeService()

    const overview = await service.overview(admin, dates)

    expect(overview.totals).toMatchObject({ sections: 2, sectionsWithoutClasses: 1, professors: 2 })
    expect(overview.bySection.find((row) => row.key === 'sec-2')).toMatchObject({
      classesHeld: 0,
      attendanceRate: null,
      belowRequired: false,
      students: 5,
    })
    expect(overview.byProfessor.map((row) => row.label)).toEqual(['Ana Cruz', 'Ben Reyes'])
    expect(overview.byCourse).toEqual([expect.objectContaining({ key: 'BSIT', sections: 2, classesHeld: 2 })])
  })

  it('pages through class meetings with their own figures', async () => {
    const { service } = makeService()

    const newest = await service.classes(admin, { ...dates, pageSize: 2 })
    expect(newest).toMatchObject({ total: 3, totalPages: 2 })
    expect(newest.items.map((item) => [item.sessionId, item.state])).toEqual([
      ['ses-3', 'not_started'],
      ['ses-2', 'ended'],
    ])

    const weakest = await service.classes(admin, { ...dates, sort: 'lowest_rate', state: 'ended' })
    expect(weakest.items.map((item) => [item.sessionId, item.attendanceRate])).toEqual([
      ['ses-1', 50],
      ['ses-2', 100],
    ])
    expect((await service.classes(admin, { ...dates, search: 'no such class' })).total).toBe(0)
  })

  it('ranks students by lowest rate and can show only those below the required rate', async () => {
    const { service } = makeService()

    const all = await service.students(admin, dates)
    expect(all.items.map((row) => [row.studentNumber, row.attendanceRate])).toEqual([
      ['2026-00002', 0],
      ['2026-00001', 100],
    ])
    const below = await service.students(admin, { ...dates, belowOnly: 'true' })
    expect(below.items.map((row) => row.studentId)).toEqual(['s-2'])
    expect((await service.students(admin, { ...dates, search: 'juan' })).total).toBe(1)
  })

  it('applies the class type filter to the class meetings', async () => {
    const { service, prisma } = makeService()

    await service.classes(admin, { ...dates, mode: 'online' })

    expect(JSON.stringify(prisma.session.findMany.mock.calls[0][0])).toContain('"mode":"online"')
  })

  it('keeps a professor to their own sections', async () => {
    const { service, prisma } = makeService()

    await service.overview(teacher, dates)

    expect(JSON.stringify(prisma.section.findMany.mock.calls.at(-1))).toContain('"teacherId":"teacher-1"')
    await expect(service.overview(teacher, { ...dates, teacherId: 't-2' })).rejects.toThrow(
      'Teachers can only report on their own attendance',
    )
  })
})
