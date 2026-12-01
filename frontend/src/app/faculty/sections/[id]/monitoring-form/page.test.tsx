import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MonitoringFormPreview } from '@polycheck/shared'
import MonitoringFormPage from './page'
import { attendanceLine, classTimeLabel, monthChoices } from '@/lib/monitoring-form'

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getMonitoringForm: vi.fn(),
  saveMonitoringFormSettings: vi.fn(),
  getClassDetails: vi.fn(),
  saveClassDetails: vi.fn(),
  monthly: vi.fn(),
  monthlyCsv: vi.fn(),
  classForm: vi.fn(),
  notify: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'sec-1' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))
vi.mock('@/lib/api-client', () => ({
  api: {
    getCurrentUser: mocks.getCurrentUser,
    getMonitoringForm: mocks.getMonitoringForm,
    saveMonitoringFormSettings: mocks.saveMonitoringFormSettings,
    getClassDetails: mocks.getClassDetails,
    saveClassDetails: mocks.saveClassDetails,
  },
  requestUserLogout: vi.fn(),
}))
vi.mock('@/lib/download', () => ({
  downloadMonthlyMonitoringForm: mocks.monthly,
  downloadMonthlyMonitoringCsv: mocks.monthlyCsv,
  downloadClassMonitoringForm: mocks.classForm,
}))
vi.mock('@/lib/notifications', () => ({ useNotifications: () => ({ addNotification: mocks.notify }) }))
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => null }))

const preview = (changes: Partial<MonitoringFormPreview> = {}): MonitoringFormPreview => ({
  sectionId: 'sec-1',
  courseSection: 'BSIT 3-1',
  subjectCode: 'SUBJ 101',
  subjectName: 'Sample Subject',
  semester: 'First Semester, AY 2026-2027',
  month: '2026-10',
  months: ['2026-11', '2026-10'],
  facultyName: 'Juan Dela Cruz',
  printedName: null,
  academicHeadName: 'Dr. Head',
  campusDirectorName: null,
  onlinePlatform: null,
  meetingLink: null,
  canEdit: true,
  notHeld: 1,
  classes: [
    {
      sessionId: 'ses-1',
      date: '2026-10-03',
      startTime: '17:30',
      endTime: '19:30',
      mode: 'online',
      room: null,
      platform: null,
      meetingLink: null,
      details: { onlinePlatform: null, meetingLink: null, activities: null, teachingStrategy: null },
      attendance: { students: 28, present: 25, late: 2, absent: 1, excused: 0, incomplete: 0, disputed: 0, unrecorded: 0 },
      photoCount: 0,
      warnings: ['Online class without a platform'],
    },
  ],
  ...changes,
})

describe('monthly monitoring form page', () => {
  beforeEach(() => {
    mocks.getCurrentUser.mockReturnValue({ id: 't-1', role: 'teacher', fullName: 'Juan Dela Cruz' })
    mocks.getMonitoringForm.mockResolvedValue(preview())
    mocks.saveMonitoringFormSettings.mockResolvedValue(undefined)
    mocks.monthly.mockResolvedValue(undefined)
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('lists the classes held with their counts and what to check', async () => {
    render(<MonitoringFormPage />)
    expect(await screen.findByText('25 present · 2 late · 1 absent of 28')).toBeTruthy()
    expect(screen.getByText('Online class without a platform')).toBeTruthy()
    expect(screen.getByText(/1 scheduled class was not held/)).toBeTruthy()
    expect(screen.getByText(/Approved by: blank line to write on/)).toBeTruthy()
  })

  it('downloads the chosen month with the date submitted and the class sheets switch', async () => {
    render(<MonitoringFormPage />)
    await screen.findByText('Online class without a platform')
    fireEvent.change(screen.getByLabelText('Date submitted'), { target: { value: '2026-10-31' } })
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByRole('button', { name: /Download monthly form/ }))
    await waitFor(() =>
      expect(mocks.monthly).toHaveBeenCalledWith('sec-1', 'SUBJ 101-BSIT 3-1', {
        month: '2026-10',
        dateSubmitted: '2026-10-31',
        attachSheets: false,
      }),
    )
  })

  it('asks for the month the professor picks', async () => {
    render(<MonitoringFormPage />)
    await screen.findByText('Online class without a platform')
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-11' } })
    await waitFor(() => expect(mocks.getMonitoringForm).toHaveBeenLastCalledWith('sec-1', '2026-11'))
  })

  it('saves only the printed name; there is no section-wide meeting to type', async () => {
    render(<MonitoringFormPage />)
    await screen.findByText('Online class without a platform')
    expect(screen.queryByLabelText(/Usual meeting link/)).toBeNull()
    expect(screen.queryByText(/saved one/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Your name as printed'), { target: { value: 'Prof. Juan Dela Cruz' } })
    expect(screen.getByText(/Save your name first/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(mocks.saveMonitoringFormSettings).toHaveBeenCalledWith('sec-1', {
        printedName: 'Prof. Juan Dela Cruz',
      }),
    )
  })

  it('shows a section meeting saved by an older app, and removes it', async () => {
    mocks.getMonitoringForm.mockResolvedValue(
      preview({ onlinePlatform: 'Zoom', meetingLink: 'https://zoom.us/j/9' }),
    )
    render(<MonitoringFormPage />)
    expect(await screen.findByText(/use this section’s saved one: Zoom · https:\/\/zoom\.us\/j\/9/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() =>
      expect(mocks.saveMonitoringFormSettings).toHaveBeenCalledWith('sec-1', {
        onlinePlatform: null,
        meetingLink: null,
      }),
    )
  })

  const twoOnline = () => {
    const [first] = preview().classes
    return preview({
      classes: [
        { ...first!, online: true, warnings: [] },
        { ...first!, sessionId: 'ses-2', date: '2026-10-10', online: true, warnings: [] },
        {
          ...first!,
          sessionId: 'ses-3',
          date: '2026-10-17',
          mode: 'in_person',
          online: false,
          room: 'Room 204',
          canMarkHeldOnline: true,
          warnings: [],
        },
      ],
    })
  }

  it('shows the meeting fields on online classes only, with the month counted above', async () => {
    const [first] = preview().classes
    mocks.getMonitoringForm.mockResolvedValue(
      preview({
        classes: [
          {
            ...first!,
            online: true,
            platform: 'Zoom',
            meetingLink: 'https://zoom.us/j/1',
            details: { ...first!.details, onlinePlatform: 'Zoom', meetingLink: 'https://zoom.us/j/1' },
            warnings: [],
          },
          { ...first!, sessionId: 'ses-2', mode: 'in_person', online: false, room: 'Room 204', warnings: [] },
        ],
      }),
    )
    render(<MonitoringFormPage />)

    expect(await screen.findByText('Online delivery')).toBeTruthy()
    expect((screen.getByLabelText('Meeting link') as HTMLInputElement).value).toBe('https://zoom.us/j/1')
    expect((screen.getByLabelText('Platform') as HTMLInputElement).value).toBe('Zoom')
    expect(screen.getByText('Room 204')).toBeTruthy()
    expect(screen.getByText('Online without a link').nextSibling?.textContent).toBe('0')
    expect(screen.queryByRole('button', { name: 'Save meetings' })).toBeNull()
  })

  it('takes a month of links on the list, copies one to the others, and saves them together', async () => {
    mocks.getMonitoringForm.mockResolvedValue(twoOnline())
    mocks.saveClassDetails.mockResolvedValue({})
    render(<MonitoringFormPage />)

    const [first] = await screen.findAllByLabelText('Meeting link')
    fireEvent.change(first!, { target: { value: 'https://meet.google.com/abc-defg-hij' } })
    expect((screen.getAllByLabelText('Platform')[0] as HTMLInputElement).value).toBe('Google Meet')
    // Nothing else is saved or downloadable as new until the professor saves.
    expect(screen.getByText('1 class with unsaved changes')).toBeTruthy()
    expect((screen.getByLabelText('Month') as HTMLSelectElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /Use this meeting for the other online classes/ }))
    expect(screen.getByText('2 classes with unsaved changes')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save meetings' }))

    const meeting = { meetingLink: 'https://meet.google.com/abc-defg-hij', onlinePlatform: 'Google Meet' }
    await waitFor(() => expect(mocks.saveClassDetails).toHaveBeenCalledTimes(2))
    expect(mocks.saveClassDetails).toHaveBeenNthCalledWith(1, 'ses-1', meeting)
    expect(mocks.saveClassDetails).toHaveBeenNthCalledWith(2, 'ses-2', meeting)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save meetings' })).toBeNull())
  })

  it('marks an unscanned class as held online from the list, and holds back a bad link', async () => {
    mocks.getMonitoringForm.mockResolvedValue(twoOnline())
    mocks.saveClassDetails.mockResolvedValue({})
    render(<MonitoringFormPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Held online' }))
    const links = screen.getAllByLabelText('Meeting link')
    fireEvent.change(links[2]!, { target: { value: 'javascript:alert(1)' } })
    expect((screen.getByRole('button', { name: 'Save meetings' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(links[2]!, { target: { value: 'https://zoom.us/j/7' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save meetings' }))

    await waitFor(() =>
      expect(mocks.saveClassDetails).toHaveBeenCalledWith('ses-3', {
        heldOnline: true,
        meetingLink: 'https://zoom.us/j/7',
        onlinePlatform: 'Zoom',
      }),
    )
  })

  it('discards typed meetings without saving them', async () => {
    mocks.getMonitoringForm.mockResolvedValue(twoOnline())
    render(<MonitoringFormPage />)
    const [first] = await screen.findAllByLabelText('Meeting link')
    fireEvent.change(first!, { target: { value: 'https://zoom.us/j/1' } })

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))

    expect((screen.getAllByLabelText('Meeting link')[0] as HTMLInputElement).value).toBe('')
    expect(mocks.saveClassDetails).not.toHaveBeenCalled()
  })

  it('downloads the month as a spreadsheet', async () => {
    render(<MonitoringFormPage />)
    await screen.findByText('Online class without a platform')

    fireEvent.click(screen.getByRole('button', { name: 'Excel (CSV)' }))

    await waitFor(() => expect(mocks.monthlyCsv).toHaveBeenCalledWith('sec-1', 'SUBJ 101-BSIT 3-1', '2026-10'))
  })

  const details = (changes: Record<string, unknown> = {}) => ({
    sessionId: 'ses-1',
    sectionId: 'sec-1',
    mode: 'online',
    details: { onlinePlatform: null, meetingLink: null, activities: null, teachingStrategy: null, heldOnline: false },
    sectionDefaults: { onlinePlatform: null, meetingLink: null },
    held: true,
    canMarkHeldOnline: false,
    canEdit: true,
    ...changes,
  })
  const openDetails = async () => {
    render(<MonitoringFormPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Class details (2026-10-03 17:30)' }))
    await screen.findByLabelText('Activities')
    return within(screen.getByRole('dialog'))
  }

  it('names the platform from an online class’s pasted link and holds back a bad one', async () => {
    mocks.getClassDetails.mockResolvedValue(details())
    mocks.saveClassDetails.mockResolvedValue({})
    const dialog = await openDetails()
    const save = () => dialog.getByRole('button', { name: 'Save details' }) as HTMLButtonElement
    fireEvent.change(dialog.getByLabelText('Meeting link'), { target: { value: 'javascript:alert(1)' } })
    expect(dialog.getByText('Paste the whole meeting link, starting with https://')).toBeTruthy()
    expect(save().disabled).toBe(true)
    fireEvent.change(dialog.getByLabelText('Meeting link'), {
      target: { value: 'https://meet.google.com/abc-defg-hij' },
    })
    expect((dialog.getByLabelText('Platform') as HTMLInputElement).value).toBe('Google Meet')
    fireEvent.change(dialog.getByLabelText('Activities'), { target: { value: 'Group reporting' } })
    fireEvent.click(save())
    await waitFor(() =>
      expect(mocks.saveClassDetails).toHaveBeenCalledWith('ses-1', {
        onlinePlatform: 'Google Meet',
        meetingLink: 'https://meet.google.com/abc-defg-hij',
        activities: 'Group reporting',
        teachingStrategy: '',
      }),
    )
  })

  it('sends no meeting for a face-to-face class a student scanned in to', async () => {
    mocks.getClassDetails.mockResolvedValue(details({ mode: 'in_person' }))
    mocks.saveClassDetails.mockResolvedValue({})
    const dialog = await openDetails()
    expect(dialog.queryByLabelText('Meeting link')).toBeNull()
    expect(dialog.queryByRole('checkbox', { name: /Held online/ })).toBeNull()
    expect(dialog.getByText('Platform and meeting link print as N/A.')).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: 'Save details' }))
    await waitFor(() =>
      expect(mocks.saveClassDetails).toHaveBeenCalledWith('ses-1', { activities: '', teachingStrategy: '' }),
    )
  })

  it('lets an unscanned face-to-face class be marked as held online', async () => {
    mocks.getClassDetails.mockResolvedValue(details({ mode: 'in_person', canMarkHeldOnline: true }))
    mocks.saveClassDetails.mockResolvedValue({})
    const dialog = await openDetails()
    fireEvent.click(dialog.getByRole('checkbox', { name: /Held online/ }))
    fireEvent.change(dialog.getByLabelText('Meeting link'), { target: { value: 'https://zoom.us/j/7' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save details' }))
    await waitFor(() =>
      expect(mocks.saveClassDetails).toHaveBeenCalledWith('ses-1', {
        onlinePlatform: 'Zoom',
        meetingLink: 'https://zoom.us/j/7',
        heldOnline: true,
        activities: '',
        teachingStrategy: '',
      }),
    )
  })

  it('is read-only for an administrator', async () => {
    mocks.getCurrentUser.mockReturnValue({ id: 'a-1', role: 'super_admin', fullName: 'Admin' })
    mocks.getMonitoringForm.mockResolvedValue(preview({ canEdit: false }))
    render(<MonitoringFormPage />)
    await screen.findByText('Online class without a platform')
    expect(screen.queryByLabelText('Your name as printed')).toBeNull()
    expect(screen.queryByRole('button', { name: /Class details/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Download monthly form/ })).toBeTruthy()
  })

  it('cannot download a month with no classes', async () => {
    mocks.getMonitoringForm.mockResolvedValue(preview({ classes: [], notHeld: 0 }))
    render(<MonitoringFormPage />)
    await screen.findByText('No classes were held this month.')
    expect((screen.getByRole('button', { name: /Download monthly form/ }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('monitoring form labels', () => {
  it('keeps the campus calendar date and 12-hour times', () => {
    expect(classTimeLabel({ date: '2026-10-03', startTime: '17:30', endTime: '19:30' })).toBe(
      'Sat, Oct 3 · 5:30 PM – 7:30 PM',
    )
  })

  it('leaves out zero counts', () => {
    expect(attendanceLine({ attendance: preview().classes[0].attendance })).toBe('25 present · 2 late · 1 absent of 28')
  })

  it('always offers the month being shown', () => {
    expect(monthChoices(['2026-10'], '2026-12')).toEqual(['2026-12', '2026-10'])
  })
})
