import { reviewPage, type ReviewPageFilter } from './review-page'

const SECTIONS = [
  {
    id: 'sec-now',
    section: '4-1',
    course: 'BSIT',
    semester: '1st Semester AY 2026-2027',
    subjectId: 'subject-1',
    teacherId: 'teacher-1',
    subject: { name: 'Software Engineering', code: 'CCIS 3104' },
    teacher: { fullName: 'Prof. Cruz' },
  },
  {
    id: 'sec-old',
    section: '3-1',
    course: 'BSHM',
    semester: '2nd Semester AY 2025-2026',
    subjectId: 'subject-2',
    teacherId: 'teacher-1',
    subject: { name: 'Ethics', code: 'GEED 1' },
    teacher: { fullName: 'Prof. Cruz' },
  },
]

function run(filter: ReviewPageFilter, counts = { pending: 45, resolved: 3 }) {
  const prisma = {
    section: { findMany: jest.fn().mockResolvedValue(SECTIONS) },
    institutionSetting: { findUnique: jest.fn().mockResolvedValue(null) },
    attendanceRecord: {
      count: jest.fn(({ where }: { where: { AND: unknown[] } }) =>
        Promise.resolve(JSON.stringify(where.AND.at(-1)).includes('"pending"') ? counts.pending : counts.resolved),
      ),
      findMany: jest.fn().mockResolvedValue([{ id: 'record-1' }]),
    },
  }
  const result = reviewPage(prisma as never, filter, {
    sectionScope: { teacherId: 'teacher-1' },
    recordScope: { session: { teacherId: 'teacher-1' } },
    states: { pending: { status: 'pending' }, resolved: { disputeResolved: true } },
    extra: [],
    present: (record: { id: string }) => record.id,
  })
  return { prisma, result }
}

const queriedWhere = (prisma: ReturnType<typeof run>['prisma']) =>
  JSON.stringify(prisma.attendanceRecord.findMany.mock.calls[0][0].where)

describe('reviewPage', () => {
  it('pages in the database and counts both tabs with the same filters', async () => {
    const { prisma, result } = run({ page: 3, pageSize: 20 })

    await expect(result).resolves.toMatchObject({
      items: ['record-1'],
      total: 45,
      page: 3,
      totalPages: 3,
      statusCounts: { pending: 45, resolved: 3 },
    })
    expect(prisma.attendanceRecord.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 40, take: 20 }))
  })

  it('keeps the viewer limit on every query, whatever the filters ask for', async () => {
    const { prisma, result } = run({ sectionId: 'someone-elses', term: 'all' })
    await result

    expect(queriedWhere(prisma)).toContain('"session":{"teacherId":"teacher-1"}')
    expect(queriedWhere(prisma)).toContain('"sectionId":{"in":[]}')
  })

  it('narrows to the current term, then by search and dates', async () => {
    const { prisma, result } = run({ term: 'current', q: ' 2024-00001 ', from: '2026-08-01', to: '2026-12-01' })

    await expect(result).resolves.toMatchObject({ appliedTerm: '2026-1' })
    const where = queriedWhere(prisma)
    expect(where).toContain('"sectionId":{"in":["sec-now"]}')
    expect(where).toContain('"studentId":{"contains":"2024-00001","mode":"insensitive"}')
    expect(where).toContain('"date":{"gte":"2026-08-01","lte":"2026-12-01"}')
  })

  it('never asks for a page past the end', async () => {
    const { result } = run({ state: 'resolved', page: 9 })

    await expect(result).resolves.toMatchObject({ page: 1, total: 3, totalPages: 1 })
  })
})
