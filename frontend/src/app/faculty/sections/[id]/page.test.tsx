import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Section, Student, Subject, User } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  enrollStudent: vi.fn(),
  getSection: vi.fn(),
  getSectionStudents: vi.fn(),
  getSectionSessions: vi.fn(),
  getSectionRoles: vi.fn(),
  getPhotoSessions: vi.fn(),
  getActiveSessionPermissions: vi.fn(),
  getStudents: vi.fn(),
  getEnrollCandidates: vi.fn(),
  getSubject: vi.fn(),
  downloadAssistantFile: vi.fn(),
  logout: vi.fn(),
}))
const downloadAssistantFileMock = vi.hoisted(() => vi.fn())
const previewMock = vi.hoisted(() => vi.fn())

const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
const searchParamsMock = vi.hoisted(() => ({ current: new URLSearchParams() }))

vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-client')>()),
  api: apiMock,
  downloadAssistantFile: downloadAssistantFileMock,
  fetchAttendanceExportPreview: previewMock,
}))
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  useParams: () => ({ id: 'sec-1' }),
  useSearchParams: () => searchParamsMock.current,
}))
vi.mock('@/components/layout/sidebar', () => ({
  Sidebar: () => <aside data-testid="sidebar" />,
}))
vi.mock('@/components/import/BulkImportDialog', () => ({
  BulkImportDialog: ({ open }: { open: boolean }) => (open ? <div data-testid="roster-import" /> : null),
}))

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:mock-url')
  URL.revokeObjectURL = vi.fn()
  HTMLAnchorElement.prototype.click = () => {}
})

import SectionDetailPage from './page'
import { ApiHttpError } from '@/lib/api-client'
import { NotificationProvider } from '@/lib/notifications'

const teacherUser: User = {
  id: 't-001',
  fullName: 'Prof. Juan Dela Cruz',
  role: 'teacher',
  department: 'CCIS',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const subject: Subject = {
  id: 'subj-1',
  name: 'Introduction to Computing',
  code: 'CS 101',
  description: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const section: Section = {
  id: 'sec-1',
  subjectId: 'subj-1',
  section: 'A',
  room: 'CS Lab 1',
  schedule: [{ day: 'Mon', startTime: '08:00', endTime: '11:00', room: 'CS Lab 1' }],
  semester: '1st Semester 2026-2027',
  teacherId: 't-001',
  teacherName: 'Prof. Juan Dela Cruz',
  enrollmentCode: 'ENROLL1',
  studentCount: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const rosterStudent: Student & {
  attendance: { present: number; late: number; absent: number }
} = {
  id: 's-001',
  studentId: '2026-01234',
  fullName: 'Ana Reyes',
  role: 'student',
  program: 'BS Computer Science',
  yearLevel: 1,
  enrolledSectionIds: ['sec-1'],
  isActive: true,
  attendance: { present: 9, late: 1, absent: 0 },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function renderPage() {
  return render(
    <NotificationProvider>
      <SectionDetailPage />
    </NotificationProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  searchParamsMock.current = new URLSearchParams()
  URL.createObjectURL = vi.fn(() => 'blob:mock-url') as unknown as typeof URL.createObjectURL
  URL.revokeObjectURL = vi.fn()
  apiMock.getCurrentUser.mockReturnValue(teacherUser)
  apiMock.getSection.mockResolvedValue(section)
  apiMock.getSectionStudents.mockResolvedValue([rosterStudent])
  apiMock.getSectionSessions.mockResolvedValue([])
  apiMock.getSectionRoles.mockResolvedValue([])
  apiMock.getActiveSessionPermissions.mockResolvedValue([])
  apiMock.getStudents.mockResolvedValue([rosterStudent])
  apiMock.getEnrollCandidates.mockResolvedValue({ students: [], more: false })
  apiMock.getSubject.mockResolvedValue(subject)
})

afterEach(cleanup)

describe('Section roster and enrolling', () => {
  beforeEach(() => {
    searchParamsMock.current = new URLSearchParams('tab=students')
  })

  it('marks a retake and a student of another program', async () => {
    apiMock.getSectionStudents.mockResolvedValue([{ ...rosterStudent, isRetake: true, differentProgram: true }])
    renderPage()

    expect(await screen.findByText('Retake')).toBeInTheDocument()
    expect(screen.getByText('Other program')).toBeInTheDocument()
  })

  it('marks nobody on an ordinary roster', async () => {
    renderPage()

    await screen.findByText('Ana Reyes')
    expect(screen.queryByText('Retake')).not.toBeInTheDocument()
    expect(screen.queryByText('Other program')).not.toBeInTheDocument()
  })

  async function searchFor(name: string) {
    renderPage()
    const search = await screen.findByPlaceholderText('Search students by name or ID...')
    fireEvent.change(search, { target: { value: name } })
  }

  it('searches the server once typing pauses, never downloading every student', async () => {
    apiMock.getEnrollCandidates.mockResolvedValue({ students: [candidate], more: true })
    await searchFor('Be')
    expect(await screen.findByText('Ben Cruz')).toBeInTheDocument()
    expect(apiMock.getEnrollCandidates).toHaveBeenCalledWith('sec-1', 'Be', expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(apiMock.getStudents).not.toHaveBeenCalled()
    expect(screen.getByText(/More students match/)).toBeInTheDocument()
  })

  it('does not ask the server for a single letter', async () => {
    await searchFor('B')
    expect(await screen.findByText(/Type at least 2 letters/)).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(apiMock.getEnrollCandidates).not.toHaveBeenCalled()
  })

  const candidate = { ...rosterStudent, id: 's-002', studentId: '2026-05678', fullName: 'Ben Cruz', program: 'BSED-EN' }
  const programMismatch = () =>
    new ApiHttpError('This student is in BSEDEN, but this section is for BSIT students.', 409, 'student_program_mismatch')

  it('adds a student of another program only after the professor confirms', async () => {
    apiMock.getEnrollCandidates.mockResolvedValue({ students: [candidate], more: false })
    apiMock.enrollStudent.mockRejectedValueOnce(programMismatch()).mockResolvedValueOnce(true)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)

    await searchFor('Ben')
    fireEvent.click(await screen.findByRole('button', { name: 'Enroll' }))

    await waitFor(() => expect(apiMock.enrollStudent).toHaveBeenCalledTimes(2))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('this section is for BSIT students'))
    expect(apiMock.enrollStudent.mock.calls[0][0]).not.toHaveProperty('allowDifferentProgram')
    expect(apiMock.enrollStudent.mock.calls[1][0]).toMatchObject({ studentId: 's-002', allowDifferentProgram: true })
  })

  it('leaves the student out when the professor says no', async () => {
    apiMock.getEnrollCandidates.mockResolvedValue({ students: [candidate], more: false })
    apiMock.enrollStudent.mockRejectedValue(programMismatch())
    vi.spyOn(window, 'confirm').mockReturnValue(false)

    await searchFor('Ben')
    fireEvent.click(await screen.findByRole('button', { name: 'Enroll' }))

    await waitFor(() => expect(apiMock.enrollStudent).toHaveBeenCalledTimes(1))
  })

  it('never offers to add a student already in the subject this term', async () => {
    apiMock.getEnrollCandidates.mockResolvedValue({ students: [candidate], more: false })
    apiMock.enrollStudent.mockRejectedValue(
      new ApiHttpError('This student is already in Section B of this subject this term.', 409, 'student_already_in_subject'),
    )
    const confirm = vi.spyOn(window, 'confirm')

    await searchFor('Ben')
    fireEvent.click(await screen.findByRole('button', { name: 'Enroll' }))

    await waitFor(() => expect(apiMock.enrollStudent).toHaveBeenCalledTimes(1))
    expect(confirm).not.toHaveBeenCalled()
  })
})

describe('Section detail page (F4 class record export)', () => {
  // Documents have their own tab.
  beforeEach(() => {
    searchParamsMock.current = new URLSearchParams('tab=documents')
  })

  it('renders the section with the "Class record" export action', async () => {
    renderPage()

    expect(
      await screen.findByRole('button', { name: 'Class record PDF' }),
    ).toBeEnabled()
    expect(screen.getAllByText('Introduction to Computing').length).toBeGreaterThan(0)
  })

  it('renders a retryable error state when the section load fails', async () => {
    apiMock.getSection.mockRejectedValueOnce(new Error('Backend unavailable'))

    renderPage()

    expect(await screen.findByText('Something went wrong')).toBeInTheDocument()
    expect(screen.getByText('Backend unavailable')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }))

    expect(
      await screen.findByRole('button', { name: 'Class record PDF' }),
    ).toBeEnabled()
  })

  it('downloads the class record through the authenticated docs path', async () => {
    apiMock.downloadAssistantFile.mockResolvedValue(new Blob(['%PDF-fake']))

    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Class record PDF' }))

    await waitFor(() =>
      expect(apiMock.downloadAssistantFile).toHaveBeenCalledWith(
        '/docs/class-record/sec-1?format=pdf',
      ),
    )
    expect(URL.createObjectURL).toHaveBeenCalled()
    expect(await screen.findByText('Class record downloaded')).toBeInTheDocument()
  })

  it('surfaces download failures as an error toast and keeps the button usable', async () => {
    apiMock.downloadAssistantFile.mockRejectedValue(new Error('Not authorized for this section'))

    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Class record PDF' }))

    expect(await screen.findByText('Download failed')).toBeInTheDocument()
    expect(screen.getByText('Not authorized for this section')).toBeInTheDocument()

    apiMock.downloadAssistantFile.mockResolvedValue(new Blob(['%PDF-fake']))
    fireEvent.click(screen.getByRole('button', { name: 'Class record PDF' }))
    await waitFor(() =>
      expect(apiMock.downloadAssistantFile).toHaveBeenCalledTimes(2),
    )
  })

  it('ignores re-entrant clicks while a download is pending', async () => {
    let resolveDownload: (value: Blob) => void = () => {}
    apiMock.downloadAssistantFile.mockReturnValue(
      new Promise<Blob>((resolve) => {
        resolveDownload = resolve
      }),
    )

    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Class record PDF' }))
    expect(screen.getByRole('button', { name: 'Class record PDF' })).toBeDisabled()

    resolveDownload(new Blob(['%PDF-fake']))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Class record PDF' })).toBeEnabled(),
    )
    expect(apiMock.downloadAssistantFile).toHaveBeenCalledTimes(1)
  })

  it('downloads the section attendance report with the chosen range and format', async () => {
    downloadAssistantFileMock.mockResolvedValue(new Blob(['csv']))

    renderPage()

    fireEvent.change(await screen.findByLabelText('Attendance report range'), {
      target: { value: '30' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Export attendance report CSV/ }))

    await waitFor(() =>
      expect(downloadAssistantFileMock).toHaveBeenCalledWith(
        '/docs/section-attendance/sec-1?format=csv&range=30',
      ),
    )
    expect(await screen.findByText('Attendance report exported')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Export attendance report PDF/ }))
    await waitFor(() =>
      expect(downloadAssistantFileMock).toHaveBeenCalledWith(
        '/docs/section-attendance/sec-1?format=pdf&range=30',
      ),
    )
  })
})

describe('Section detail roster import handoff', () => {
  it('does not open the roster import on a normal visit', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Introduction to Computing' })
    expect(screen.queryByTestId('roster-import')).not.toBeInTheDocument()
  })

  it('opens the roster import once when arriving from section creation', async () => {
    searchParamsMock.current = new URLSearchParams('importRoster=1')
    renderPage()
    expect(await screen.findByTestId('roster-import')).toBeInTheDocument()
  })

  it('never opens it for a non-teacher, even with the flag', async () => {
    searchParamsMock.current = new URLSearchParams('importRoster=1')
    apiMock.getCurrentUser.mockReturnValue({ ...teacherUser, id: 'admin-1', role: 'super_admin', scope: 'institution' })
    renderPage()
    await screen.findByRole('button', { name: /Documents & reports/ })
    expect(screen.queryByTestId('roster-import')).not.toBeInTheDocument()
  })
})

it('previews a weekly register, applies optional details, and reuses the saved default for quick exports', async () => {
  searchParamsMock.current = new URLSearchParams('tab=documents')
  previewMock.mockResolvedValue({
    title: 'Section attendance report',
    context: ['Introduction to Computing'],
    columns: ['Student number', 'Student', 'W1'],
    rows: [['2026-01234', 'Ana Reyes', 'P']],
    studentCount: 1,
    meetingCount: 1,
    shownMeetings: 1,
    legend: ['P · Present'],
    notes: [],
    signatureLines: [],
  })
  downloadAssistantFileMock.mockResolvedValue(new Blob(['report']))
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Preview and more options' }))
  fireEvent.click(screen.getByRole('button', { name: 'Weekly Register' }))
  fireEvent.change(screen.getByLabelText('Reporting period'), { target: { value: '30' } })
  fireEvent.click(screen.getByLabelText('Attendance percentage'))
  expect(await screen.findByRole('columnheader', { name: 'W1' })).toBeInTheDocument()
  expect(previewMock).toHaveBeenLastCalledWith(
    '/docs/section-attendance/sec-1/preview?range=30&layout=week&details=totals%2Clegend%2Csignatures',
    expect.any(AbortSignal),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Save as my default' }))
  expect(screen.getByText('Saved as your default on this browser.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }))
  await waitFor(() => expect(downloadAssistantFileMock).toHaveBeenCalledWith(
    '/docs/section-attendance/sec-1?format=csv&range=30&layout=week&details=totals%2Clegend%2Csignatures',
  ))
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  fireEvent.click(screen.getByRole('button', { name: /Export attendance report PDF/ }))
  await waitFor(() => expect(downloadAssistantFileMock).toHaveBeenCalledWith(
    '/docs/section-attendance/sec-1?format=pdf&range=all&layout=week&details=totals%2Clegend%2Csignatures',
  ))
})

it('heads the class record by date and saves it, and the master list, as spreadsheets', async () => {
  searchParamsMock.current = new URLSearchParams('tab=documents')
  apiMock.downloadAssistantFile.mockResolvedValue(new Blob(['file']))
  renderPage()

  fireEvent.change(await screen.findByLabelText('Class record columns'), { target: { value: 'week-date' } })
  fireEvent.click(screen.getByRole('button', { name: 'Class record CSV' }))
  await waitFor(() =>
    expect(apiMock.downloadAssistantFile).toHaveBeenLastCalledWith('/docs/class-record/sec-1?format=csv&layout=week-date'),
  )

  await waitFor(() => expect(screen.getByRole('button', { name: 'Master list CSV' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Master list CSV' }))
  await waitFor(() => expect(apiMock.downloadAssistantFile).toHaveBeenLastCalledWith('/docs/master-list/sec-1?format=csv'))
})

it('builds the photo PDF from the classes ticked, one by one', async () => {
  searchParamsMock.current = new URLSearchParams('tab=documents')
  const base = { startTime: '09:00', endTime: '10:30', room: 'Lab 1', platform: null, meetingLink: null }
  apiMock.getPhotoSessions.mockResolvedValue([
    { ...base, sessionId: 'online', date: '2026-10-12', online: true, platform: 'Google Meet', photoCount: 2 },
    { ...base, sessionId: 'room', date: '2026-10-05', online: false, photoCount: 3 },
    { ...base, sessionId: 'none', date: '2026-10-01', online: true, photoCount: 0 },
  ])
  downloadAssistantFileMock.mockResolvedValue(new Blob(['file']))
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Choose classes' }))

  expect(await screen.findByRole('button', { name: 'Choose at least one class' })).toBeDisabled()
  // A class without a photo cannot be ticked, and leads to where proof is added.
  expect(screen.getByRole('checkbox', { name: /Include 2026-10-01/ })).toBeDisabled()
  expect(screen.getByRole('link', { name: 'Add proof' })).toHaveAttribute('href', '/faculty/sessions/none#proof')

  fireEvent.click(screen.getByRole('checkbox', { name: /Include 2026-10-12/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Download 1 class (2 photos)' }))
  await waitFor(() =>
    expect(downloadAssistantFileMock).toHaveBeenCalledWith('/docs/proof-photos?sectionId=sec-1&sessionIds=online'),
  )
})
