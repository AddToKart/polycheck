import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReportOverview, Section, Subject } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSubjects: vi.fn(),
  getSections: vi.fn(),
  getTeachers: vi.fn(),
  getReportOverview: vi.fn(),
  getReportClasses: vi.fn(),
  getReportStudents: vi.fn(),
  exportAttendanceCsv: vi.fn(),
  downloadAssistantFile: vi.fn(),
  logout: vi.fn(),
}))

const navigation = await vi.hoisted(async () => (await import('@/test/navigation')).createNavigationMock('/faculty/reports'))

vi.mock('@/lib/api-client', () => ({ api: apiMock }))
vi.mock('next/navigation', () => navigation.module)
vi.mock('@/components/layout/sidebar', () => ({
  Sidebar: () => <aside data-testid="sidebar" />,
}))

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:mock-url')
  URL.revokeObjectURL = vi.fn()
  HTMLAnchorElement.prototype.click = () => {}
})

import ReportsPage from './page'
import { NotificationProvider } from '@/lib/notifications'

const superAdmin = {
  id: 'admin-1',
  fullName: 'System Administrator',
  email: 'admin@example.edu.ph',
  role: 'super_admin' as const,
  scope: 'institution' as const,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const subjects: Subject[] = [
  {
    id: 'subj-1',
    name: 'Introduction to Computing',
    code: 'CS 101',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
]

const sections: Section[] = [
  {
    id: 'sec-1',
    subjectId: 'subj-1',
    section: 'A',
    room: 'CS Lab 1',
    schedule: [],
    semester: '1st Semester 2026-2027',
    teacherId: 't-001',
    teacherName: 'Prof. Juan Dela Cruz',
    studentCount: 12,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'sec-2',
    subjectId: 'subj-1',
    section: 'B',
    room: 'CS Lab 2',
    schedule: [],
    semester: '1st Semester 2026-2027',
    teacherId: 't-001',
    teacherName: 'Prof. Juan Dela Cruz',
    studentCount: 15,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
]

const noMarks = { present: 0, late: 0, absent: 0, incomplete: 0, excused: 0, pending: 0, disputed: 0 }

const emptyReport: ReportOverview = {
  range: { startDate: '2026-06-19', endDate: '2026-07-18' },
  appliedTerm: null,
  thresholdPercent: 75,
  totals: {
    ...noMarks,
    totalMarks: 0,
    attended: 0,
    counted: 0,
    attendanceRate: null,
    classesHeld: 0,
    classesHeldOnline: 0,
    classesNotStarted: 0,
    sections: 0,
    sectionsWithoutClasses: 0,
    professors: 0,
    students: 0,
    studentsBelowRequired: 0,
    sectionsBelowRequired: 0,
  },
  days: [],
  bySection: [],
  byProfessor: [],
  byCourse: [],
  bySubject: [],
}

/** Every report filter is on screen at once. */
function chooseSection(value: string) {
  fireEvent.change(screen.getByLabelText('Section'), { target: { value } })
}

function renderPage() {
  return render(
    <NotificationProvider>
      <ReportsPage />
    </NotificationProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  navigation.reset()
  URL.createObjectURL = vi.fn(() => 'blob:mock-url') as unknown as typeof URL.createObjectURL
  URL.revokeObjectURL = vi.fn()
  apiMock.getCurrentUser.mockReturnValue(superAdmin)
  apiMock.getSubjects.mockResolvedValue(subjects)
  apiMock.getSections.mockResolvedValue(sections)
  apiMock.getTeachers.mockResolvedValue([])
  apiMock.getReportOverview.mockResolvedValue(emptyReport)
  apiMock.exportAttendanceCsv.mockResolvedValue('')
})

afterEach(cleanup)

describe('Reports page (F4 class record export)', () => {
  it('omits the class record action until a section filter is chosen', async () => {
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Attendance Reports' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export every mark' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Class record' })).not.toBeInTheDocument()
  })

  it('exports the official class record when a section is selected', async () => {
    apiMock.downloadAssistantFile.mockResolvedValue(new Blob(['%PDF-fake']))

    renderPage()

    await screen.findByRole('heading', { name: 'Attendance Reports' })
    chooseSection('sec-1')
    await waitFor(() => expect(apiMock.getReportOverview).toHaveBeenCalledTimes(2))

    fireEvent.click(await screen.findByRole('button', { name: 'Class record' }))

    await waitFor(() =>
      expect(apiMock.downloadAssistantFile).toHaveBeenCalledWith(
        '/docs/class-record/sec-1?format=pdf',
      ),
    )
    expect(URL.createObjectURL).toHaveBeenCalled()
    expect(await screen.findByText('Class record downloaded')).toBeInTheDocument()

    // Selecting another section re-exports from the new section id.
    apiMock.downloadAssistantFile.mockClear()
    chooseSection('sec-2')
    await waitFor(() => expect(apiMock.getReportOverview).toHaveBeenCalledTimes(3))
    fireEvent.click(screen.getByRole('button', { name: 'Class record' }))
    await waitFor(() =>
      expect(apiMock.downloadAssistantFile).toHaveBeenCalledWith(
        '/docs/class-record/sec-2?format=pdf',
      ),
    )
  })

  it('surfaces download failures as an error toast', async () => {
    apiMock.downloadAssistantFile.mockRejectedValue(new Error('Not authorized for this section'))

    renderPage()

    await screen.findByRole('heading', { name: 'Attendance Reports' })
    chooseSection('sec-1')

    fireEvent.click(await screen.findByRole('button', { name: 'Class record' }))

    expect(await screen.findByText('Download failed')).toBeInTheDocument()
    expect(screen.getByText('Not authorized for this section')).toBeInTheDocument()
  })
})

describe('Reports page course filter and scope banner', () => {
  const head = (extra: Record<string, unknown> = {}) => ({
    id: 'head-1',
    fullName: 'Dr. Head',
    email: 'head@example.edu.ph',
    role: 'teacher' as const,
    isActive: true,
    isDepartmentHead: true,
    department: 'CCIS',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  })

  it('lets an institution admin filter by any catalog course and sends it to the report API', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Attendance Reports' })

    const select = screen.getByLabelText('Course')
    expect(Array.from(select.querySelectorAll('option')).map((option) => option.value)).toEqual(
      expect.arrayContaining(['', 'BSIT', 'BSHM', 'BSA', 'DOMTLOM']),
    )
    fireEvent.change(select, { target: { value: 'BSHM' } })

    await waitFor(() =>
      expect(apiMock.getReportOverview).toHaveBeenLastCalledWith(expect.objectContaining({ course: 'BSHM' })),
    )
  })

  it('limits a course head to their own courses and explains the pinned scope', async () => {
    apiMock.getCurrentUser.mockReturnValue(
      head({ managedCourses: ['BSIT', 'BSHM'], courseScopeMode: 'course' }),
    )
    renderPage()
    await screen.findByRole('heading', { name: 'Attendance Reports' })

    const select = screen.getByLabelText('Course')
    expect(Array.from(select.querySelectorAll('option')).map((option) => option.value)).toEqual(['', 'BSHM', 'BSIT'])
    expect(screen.getByText('Course oversight')).toBeInTheDocument()
    expect(screen.getByText(/sections of BSIT, BSHM/)).toBeInTheDocument()
  })

  it('shows an all-courses head every course', async () => {
    apiMock.getCurrentUser.mockReturnValue(head({ managesAllCourses: true, courseScopeMode: 'course' }))
    renderPage()
    await screen.findByRole('heading', { name: 'Attendance Reports' })

    expect(screen.getByLabelText('Course').querySelectorAll('option').length).toBeGreaterThan(8)
    expect(screen.getByText(/every course/)).toBeInTheDocument()
  })

  it('keeps the department wording and hides the course filter while the server is in legacy mode', async () => {
    apiMock.getCurrentUser.mockReturnValue(head({ courseScopeMode: 'legacy' }))
    renderPage()
    await screen.findByRole('heading', { name: 'Attendance Reports' })

    expect(screen.getByText('Department oversight')).toBeInTheDocument()
    expect(screen.queryByLabelText('Course')).not.toBeInTheDocument()
  })
})

describe('Reports page filters', () => {
  it('asks for the current term and keeps the department filter only where there are departments', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Attendance Reports' })

    await waitFor(() =>
      expect(apiMock.getReportOverview).toHaveBeenCalledWith(expect.objectContaining({ term: 'current' })),
    )
    expect(screen.getByLabelText('Class type')).toBeInTheDocument()
    expect(screen.queryByLabelText('Department')).not.toBeInTheDocument()
  })

  it('exports with the same filters that are on screen', async () => {
    navigation.reset('course=BSIT&from=2026-11-02&to=2026-11-06')
    renderPage()
    await screen.findByRole('heading', { name: 'Attendance Reports' })

    fireEvent.click(screen.getByRole('button', { name: 'Export every mark' }))

    await waitFor(() =>
      expect(apiMock.exportAttendanceCsv).toHaveBeenCalledWith(
        expect.objectContaining({ course: 'BSIT', startDate: '2026-11-02', endDate: '2026-11-06', term: 'current' }),
      ),
    )
  })
})
