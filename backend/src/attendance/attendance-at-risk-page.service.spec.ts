import { ForbiddenException } from '@nestjs/common'
import { AttendanceAtRiskService } from './attendance-at-risk.service'
import type { RequestUser } from '../auth/authenticated-principal'

const teacher: RequestUser = { id: 'teacher-1', role: 'teacher' }
const admin: RequestUser = { id: 'admin-1', role: 'super_admin', scope: 'institution' }

function section(id: string, semester: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    section: '4-1',
    course: 'BSIT',
    semester,
    subjectId: `subject-${id}`,
    teacherId: 'teacher-1',
    subject: { name: `Subject ${id}`, code: `CODE ${id}` },
    teacher: { fullName: 'Prof. Cruz' },
    ...overrides,
  }
}

const SECTIONS = [
  section('now', '1st Semester AY 2026-2027'),
  section('before', 'Second Semester, AY 2025-2026', { course: 'BSHM', teacherId: 'teacher-2' }),
]

/** 120 students in the current section; the last one by name is perfectly on track. */
function makeService(chosenTerm: string | null = null) {
  const students = Array.from({ length: 120 }, (_, index) => ({
    sectionId: 'now',
    student: {
      id: `stu-${index}`,
      fullName: `Student ${String(index).padStart(3, '0')}`,
      studentId: `2024-${String(index).padStart(5, '0')}-MN-0`,
    },
  }))
  const prisma = {
    section: {
      findMany: jest.fn().mockResolvedValue(SECTIONS),
    },
    institutionSetting: {
      findUnique: jest.fn().mockResolvedValue(chosenTerm ? { value: chosenTerm } : null),
    },
    enrollment: {
      findMany: jest.fn(({ where }: { where: { sectionId: { in: string[] } } }) =>
        Promise.resolve(students.filter((row) => where.sectionId.in.includes(row.sectionId))),
      ),
    },
    attendanceRecord: {
      groupBy: jest.fn().mockResolvedValue(
        students.map((row, index) => ({
          sectionId: 'now',
          studentId: row.student.id,
          status: index < 60 ? 'absent' : 'present',
          _count: { _all: 10 },
          _max: { timestamp: null },
        })),
      ),
    },
    session: { groupBy: jest.fn().mockResolvedValue([]) },
  }
  const standing = { thresholdPercent: jest.fn().mockResolvedValue(75) }
  return { service: new AttendanceAtRiskService(prisma as never, standing as never), prisma }
}

describe('AttendanceAtRiskService.page', () => {
  it('finds a student who is far outside the first fifty rows', async () => {
    const { service } = makeService()

    const result = await service.page(teacher, { term: 'current', q: '2024-00119' })

    expect(result.total).toBe(1)
    expect(result.items[0]).toMatchObject({ studentName: 'Student 119', status: 'on_track' })
  })

  it('counts every status with the other filters applied, then pages the chosen one', async () => {
    const { service } = makeService()

    const result = await service.page(teacher, { status: 'below_threshold', page: 3, pageSize: 25 })

    expect(result.statusCounts).toEqual({ below_threshold: 60, at_risk: 0, on_track: 60, insufficient_data: 0 })
    expect(result).toMatchObject({ total: 60, page: 3, pageSize: 25, totalPages: 3 })
    expect(result.items).toHaveLength(10)
  })

  it('applies the current term, which the administrator may choose', async () => {
    await expect(makeService().service.page(teacher, { term: 'current' })).resolves.toMatchObject({
      appliedTerm: '2026-1',
      total: 120,
    })
    await expect(
      makeService('2nd Semester AY 2025-2026').service.page(teacher, { term: 'current' }),
    ).resolves.toMatchObject({ appliedTerm: '2025-2', total: 0 })
  })

  it('shows a chosen section even when it is outside the default term', async () => {
    const { service } = makeService('2nd Semester AY 2025-2026')

    const result = await service.page(teacher, { term: 'current', sectionId: 'now' })

    expect(result.appliedTerm).toBeNull()
    expect(result.total).toBe(120)
  })

  it('offers only the choices inside the scope and never widens it', async () => {
    const { service, prisma } = makeService()

    const result = await service.page(teacher, { sectionId: 'someone-elses' })

    expect(result.total).toBe(0)
    expect(prisma.section.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ teacherId: 'teacher-1' }) }),
    )
    expect(result.facets.terms.map((term) => term.key)).toEqual(['2026-1', '2025-2'])
    expect(result.facets.courses.map((course) => course.value)).toEqual(['BSHM', 'BSIT'])
    expect(result.facets.sections.map((item) => item.value).sort()).toEqual(['before', 'now'])
  })

  it('sorts by name when asked', async () => {
    const { service } = makeService()

    const result = await service.page(admin, { sort: 'name', pageSize: 2 })

    expect(result.items.map((row) => row.studentName)).toEqual(['Student 000', 'Student 001'])
  })

  it('refuses students', async () => {
    const { service } = makeService()

    await expect(service.page({ id: 'stu-1', role: 'student' }, {})).rejects.toBeInstanceOf(ForbiddenException)
  })
})
