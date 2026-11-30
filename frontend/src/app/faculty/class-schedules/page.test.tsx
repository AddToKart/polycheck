import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProfessorSchedule, SchedulePreview } from '@polycheck/shared'

// Made-up people and subjects only.
const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getScheduleMode: vi.fn(),
  getScheduleProfessors: vi.fn(),
  getProfessorSchedule: vi.fn(),
  getProfessorCalendar: vi.fn(),
  previewClassSchedule: vi.fn(),
  saveClassSchedule: vi.fn(),
  removeScheduledClass: vi.fn(),
  setSetting: vi.fn(),
  getSubjects: vi.fn(),
  getRooms: vi.fn(),
  getTerms: vi.fn(),
}))
const navigation = await vi.hoisted(async () =>
  (await import('@/test/navigation')).createNavigationMock('/faculty/class-schedules'),
)
const readFileMock = vi.hoisted(() => vi.fn())
const notify = vi.hoisted(() => vi.fn())

const ApiError = vi.hoisted(
  () =>
    class ApiHttpError extends Error {
      constructor(
        message: string,
        readonly code?: string,
      ) {
        super(message)
      }
    },
)

vi.mock('@/lib/api-client', () => ({ api: apiMock, ApiHttpError: ApiError, requestUserLogout: vi.fn() }))
vi.mock('next/navigation', () => navigation.module)
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <aside /> }))
vi.mock('@/lib/notifications', () => ({ useNotifications: () => ({ addNotification: notify }) }))
vi.mock('@/lib/schedule-upload', async (original) => ({
  ...(await original<typeof import('@/lib/schedule-upload')>()),
  readScheduleFile: readFileMock,
}))

import ClassSchedulesPage from './page'

const admin = { id: 'a-1', fullName: 'Admin Person', role: 'super_admin', scope: 'institution' }
const term = { key: '2026-1', label: '1st Semester AY 2026-2027' }

const schedule: ProfessorSchedule = {
  professor: { id: 'p-1', fullName: 'Prof. Sample Person' },
  term,
  classes: [
    {
      sectionId: 'sec-1',
      subjectId: 'sub-1',
      subjectCode: 'ITE 401',
      subjectName: 'Sample Elective',
      course: 'BSIT',
      section: '4-1',
      semester: term.label,
      meetings: [
        { day: 'Tue', startTime: '18:00', endTime: '20:00', room: 'Lab 1' },
        { day: 'Sat', startTime: '14:00', endTime: '17:00', room: '' },
      ],
      studentCount: 12,
      hasHistory: true,
    },
  ],
}

const preview = (extra: Partial<SchedulePreview> = {}): SchedulePreview => ({
  professor: schedule.professor,
  term,
  problems: [],
  warnings: [],
  rows: [
    {
      row: 10,
      status: 'added',
      subjectCode: 'IT 205',
      subjectTitle: 'Sample Subject B',
      newSubject: true,
      course: 'BSIT',
      section: '2-1',
      meetings: [{ day: 'Tue', startTime: '09:00', endTime: '12:00', room: '201' }],
      problems: [],
      warnings: [],
      changes: [],
    },
  ],
  missing: [{ sectionId: 'sec-1', label: 'ITE 401 BSIT 4-1' }],
  counts: { added: 1, changed: 0, unchanged: 0, blocked: 0, newSubjects: 1 },
  canSave: true,
  checksum: 'check-1',
  ...extra,
})

const content = {
  professorName: 'PERSON, SAMPLE',
  professorEmail: '',
  schoolYear: '2026-2027',
  semester: '1st Semester',
  rows: [{ row: 10, subjectCode: 'IT 205', subjectTitle: 'Sample Subject B', courseSection: 'BSIT-SM 2-1', meetings: [] }],
}

const chooseFile = () =>
  fireEvent.change(screen.getByLabelText('Schedule file'), {
    target: { files: [new File(['x'], 'schedule.xlsx')] },
  })

beforeEach(() => {
  vi.clearAllMocks()
  navigation.reset('professorId=p-1&view=classes')
  apiMock.getProfessorCalendar.mockResolvedValue([])
  apiMock.getCurrentUser.mockReturnValue(admin)
  apiMock.getTerms.mockResolvedValue({ terms: [term], currentTermKey: term.key })
  apiMock.getScheduleMode.mockResolvedValue({ adminManaged: false })
  apiMock.getScheduleProfessors.mockResolvedValue([{ id: 'p-1', fullName: 'Prof. Sample Person', classCount: 1 }])
  apiMock.getProfessorSchedule.mockResolvedValue(schedule)
  apiMock.getSubjects.mockResolvedValue([])
  apiMock.getRooms.mockResolvedValue([])
  readFileMock.mockResolvedValue(content)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Class Schedules page', () => {
  it('opens on a month calendar that repeats the weekly classes', async () => {
    navigation.reset('professorId=p-1')
    render(<ClassSchedulesPage />)

    const calendar = await screen.findByRole('region', { name: /^Calendar for / })
    expect(within(calendar).getAllByRole('button', { name: /, 1 class$/ }).length).toBeGreaterThanOrEqual(8)
    expect(within(calendar).getByRole('list', { name: 'Key' })).toHaveTextContent('Planned')
    expect(apiMock.getProfessorSchedule).toHaveBeenCalledWith('p-1', 'current')
    await waitFor(() =>
      expect(apiMock.getProfessorCalendar).toHaveBeenCalledWith('p-1', expect.stringMatching(/-01$/), expect.any(String)),
    )
  })

  it('shows the week and the class list, including a class that meets twice', async () => {
    navigation.reset('professorId=p-1&view=week')
    const { unmount } = render(<ClassSchedulesPage />)
    const week = await screen.findByRole('region', { name: 'Weekly timetable' })
    expect(within(week).getByText('Tuesday')).toBeInTheDocument()
    expect(within(week).getByText('Saturday')).toBeInTheDocument()
    expect(within(week).getByText('6:00 PM – 8:00 PM')).toBeInTheDocument()
    unmount()

    navigation.reset('professorId=p-1&view=classes')
    render(<ClassSchedulesPage />)
    expect(await screen.findByText('Tue 6:00 PM – 8:00 PM · Lab 1')).toBeInTheDocument()
    expect(screen.getByText('Sat 2:00 PM – 5:00 PM')).toBeInTheDocument()
  })

  it('offers the blank template for download', async () => {
    render(<ClassSchedulesPage />)

    expect(await screen.findByRole('link', { name: 'Download template' })).toHaveAttribute(
      'href',
      '/templates/class-schedule-template.xlsx',
    )
  })

  it('previews a file first and saves only what was previewed', async () => {
    apiMock.previewClassSchedule.mockResolvedValue(preview())
    apiMock.saveClassSchedule.mockResolvedValue({ added: 1, changed: 0, unchanged: 0, newSubjects: 1 })
    render(<ClassSchedulesPage />)
    await screen.findByRole('button', { name: 'Edit' })

    chooseFile()

    expect(await screen.findByRole('heading', { name: 'Check before saving' })).toBeInTheDocument()
    expect(apiMock.previewClassSchedule).toHaveBeenCalledWith(
      expect.objectContaining({
        teacherId: 'p-1',
        term: { semester: '1st Semester', schoolYear: '2026-2027' },
        fileProfessorName: 'PERSON, SAMPLE',
      }),
    )
    expect(apiMock.saveClassSchedule).not.toHaveBeenCalled()
    expect(screen.getByText('Not in this file, so they stay as they are')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save classes' }))
    await waitFor(() =>
      expect(apiMock.saveClassSchedule).toHaveBeenCalledWith(expect.objectContaining({ checksum: 'check-1' })),
    )
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Check before saving' })).not.toBeInTheDocument())
  })

  it('cannot save a file with a blocked row, and says why', async () => {
    const row = { ...preview().rows[0], status: 'blocked' as const, problems: ['This class already belongs to Prof. Other.'] }
    apiMock.previewClassSchedule.mockResolvedValue(
      preview({ rows: [row], canSave: false, counts: { added: 0, changed: 0, unchanged: 0, blocked: 1, newSubjects: 0 } }),
    )
    render(<ClassSchedulesPage />)
    await screen.findByRole('button', { name: 'Edit' })

    chooseFile()

    expect(await screen.findByText('Problem: This class already belongs to Prof. Other.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save classes' })).toBeDisabled()
  })

  it('shows the new preview when something changed before saving', async () => {
    apiMock.previewClassSchedule.mockResolvedValueOnce(preview()).mockResolvedValueOnce(preview({ checksum: 'check-2' }))
    apiMock.saveClassSchedule.mockRejectedValueOnce(
      new ApiError('Something changed since the preview.', 'schedule_preview_changed'),
    )
    render(<ClassSchedulesPage />)
    await screen.findByRole('button', { name: 'Edit' })
    chooseFile()
    fireEvent.click(await screen.findByRole('button', { name: 'Save classes' }))

    expect(await screen.findByText('Something changed since the preview.')).toBeInTheDocument()
    expect(apiMock.previewClassSchedule).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('heading', { name: 'Check before saving' })).toBeInTheDocument()
  })

  it('keeps a class with meetings on record from being removed', async () => {
    render(<ClassSchedulesPage />)
    await screen.findByRole('button', { name: 'Edit' })

    fireEvent.click(screen.getByRole('button', { name: 'More actions for ITE 401 BSIT 4-1' }))

    expect(screen.getByRole('button', { name: 'Remove class' })).toBeDisabled()
  })

  it('asks before changing who manages schedules', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    apiMock.setSetting.mockResolvedValue({})
    render(<ClassSchedulesPage />)
    const toggle = await screen.findByRole('switch')

    fireEvent.click(toggle)
    expect(apiMock.setSetting).not.toHaveBeenCalled()

    fireEvent.click(toggle)
    await waitFor(() => expect(apiMock.setSetting).toHaveBeenCalledWith('admin_managed_schedules', 'true'))
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(await screen.findByText('The office manages class schedules')).toBeInTheDocument()
  })

  it('is read-only for a department administrator', async () => {
    apiMock.getCurrentUser.mockReturnValue({ ...admin, scope: 'department' })
    render(<ClassSchedulesPage />)

    await screen.findByText('Sample Elective')
    expect(screen.queryByRole('button', { name: 'Upload schedule' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add class' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.getByRole('switch')).toBeDisabled()
  })

  it('sends professors away', async () => {
    apiMock.getCurrentUser.mockReturnValue({ ...admin, role: 'teacher' })
    render(<ClassSchedulesPage />)

    await waitFor(() => expect(navigation.router.replace).toHaveBeenCalledWith('/faculty'))
  })

  it('lists professors until one is chosen, and cannot upload before that', async () => {
    navigation.reset()
    render(<ClassSchedulesPage />)

    const professor = await screen.findByRole('button', { name: /Prof\. Sample Person/ })
    expect(screen.getByRole('button', { name: 'Upload schedule' })).toBeDisabled()
    fireEvent.click(professor)
    await waitFor(() => expect(navigation.search()).toBe('professorId=p-1'))
  })
})
