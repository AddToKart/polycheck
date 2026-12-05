import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Room, Subject, User } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSubject: vi.fn(),
  getSubjectCatalog: vi.fn(),
  getRooms: vi.fn(),
  getRoomAvailability: vi.fn(),
  createSection: vi.fn(),
  logout: vi.fn(),
}))

const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
const searchParams = vi.hoisted(() => ({ value: new URLSearchParams('subjectId=subj-1') }))

vi.mock('@/lib/api-client', () => ({ api: apiMock }))
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  usePathname: () => '/faculty/sections/create',
  useSearchParams: () => searchParams.value,
}))
vi.mock('@/components/layout/sidebar', () => ({
  Sidebar: () => <aside data-testid="sidebar" />,
}))

import CreateSectionPage from './page'
import { nextOccurrenceDate } from '@/lib/session-slots'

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

const catalogSubject: Subject = {
  id: 'subj-2',
  name: 'Data Structures',
  code: 'CS 102',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const room: Room = {
  id: 'room-1',
  code: 'CS Lab 1',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function renderPage() {
  return render(<CreateSectionPage />)
}

/** Chooses "Other — specify manually" and types the room name. */
async function fillRoomManually(value = 'CS Lab 1') {
  const roomSelect = await screen.findByLabelText('Room')
  fireEvent.change(roomSelect, { target: { value: '__custom__' } })
  fireEvent.change(await screen.findByLabelText('Room'), { target: { value } })
}

async function fillRequiredFields() {
  fireEvent.change(await screen.findByLabelText('Year level'), { target: { value: '4' } })
  fireEvent.change(screen.getByLabelText('Section number'), { target: { value: '1' } })
  await fillRoomManually()
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(screen.getByText('9:00 AM – 10:30 AM')).toBeInTheDocument())
}

beforeEach(() => {
  vi.clearAllMocks()
  searchParams.value = new URLSearchParams('subjectId=subj-1')
  apiMock.getCurrentUser.mockReturnValue(teacherUser)
  apiMock.getSubject.mockResolvedValue(subject)
  apiMock.getSubjectCatalog.mockResolvedValue([catalogSubject])
  apiMock.getRooms.mockResolvedValue([room])
  apiMock.getRoomAvailability.mockResolvedValue([])
  apiMock.createSection.mockResolvedValue({
    id: 'sec-1',
    subjectId: 'subj-1',
    section: '4-1',
    course: 'BSIT',
    room: 'CS Lab 1',
    schedule: [{ day: 'Mon', startTime: '09:00', endTime: '10:30' }],
    semester: '1st Semester AY 2026-2027',
    teacherId: 't-001',
    teacherName: 'Prof. Juan Dela Cruz',
    studentCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })
})

afterEach(cleanup)

describe('Create Section page course selector', () => {
  it('keeps Create Section disabled until a course is chosen', async () => {
    renderPage()
    await fillRequiredFields()

    expect(screen.getByRole('button', { name: 'Create Section' })).toBeDisabled()
    expect(apiMock.createSection).not.toHaveBeenCalled()
  })

  it('lists the flat catalog and submits the selected course code', async () => {
    renderPage()
    await fillRequiredFields()

    const courseSelect = screen.getByLabelText('Course')
    expect(courseSelect.querySelectorAll('optgroup')).toHaveLength(0)
    expect(
      Array.from(courseSelect.querySelectorAll('option')).some(
        (option) => option.value === 'BSIT' && option.textContent === 'BSIT — Bachelor of Science in Information Technology',
      ),
    ).toBe(true)

    fireEvent.change(courseSelect, { target: { value: 'BSIT' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Section' }))

    await waitFor(() => expect(apiMock.createSection).toHaveBeenCalledTimes(1))
    expect(apiMock.createSection.mock.calls[0][0]).toMatchObject({
      subjectId: 'subj-1',
      section: '4-1',
      course: 'BSIT',
      room: 'CS Lab 1',
    })
    expect(routerMock.push).toHaveBeenCalledWith('/faculty/subjects/subj-1')
  })

  it('continues into the class-list import when asked, and only then', async () => {
    renderPage()
    await fillRequiredFields()
    expect(screen.getByLabelText(/Import the class list next/)).not.toBeChecked()

    fireEvent.change(screen.getByLabelText('Course'), { target: { value: 'BSIT' } })
    fireEvent.click(screen.getByLabelText(/Import the class list next/))
    fireEvent.click(screen.getByRole('button', { name: 'Create Section' }))

    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith('/faculty/sections/sec-1?importRoster=1'))
    expect(routerMock.push).not.toHaveBeenCalledWith('/faculty/subjects/subj-1')
  })

  it('submits the trimmed value typed into the "Other" course field', async () => {
    renderPage()
    await fillRequiredFields()

    fireEvent.change(screen.getByLabelText('Course'), { target: { value: '__custom__' } })
    const customInput = await screen.findByLabelText('Custom course code')
    expect(customInput).toHaveAttribute('maxLength', '30')

    fireEvent.change(customInput, { target: { value: '  BSIT-SM  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Section' }))

    await waitFor(() => expect(apiMock.createSection).toHaveBeenCalledTimes(1))
    expect(apiMock.createSection.mock.calls[0][0]).toMatchObject({ course: 'BSIT-SM' })
  })

  it('stays disabled when the "Other" course field is blank', async () => {
    renderPage()
    await fillRequiredFields()

    fireEvent.change(screen.getByLabelText('Course'), { target: { value: '__custom__' } })
    fireEvent.change(await screen.findByLabelText('Custom course code'), {
      target: { value: '   ' },
    })

    expect(screen.getByRole('button', { name: 'Create Section' })).toBeDisabled()
  })
})

describe('Create Section subject picker', () => {
  it('shows the catalog picker when the page is opened without a subject', async () => {
    searchParams.value = new URLSearchParams('')
    renderPage()

    expect(await screen.findByText('Pick a subject')).toBeInTheDocument()
    expect(screen.getByText('Data Structures')).toBeInTheDocument()
    expect(screen.queryByLabelText('Year level')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Use this subject/ }))
    expect(await screen.findByLabelText('Year level')).toBeInTheDocument()
    expect(screen.getByText('Data Structures')).toBeInTheDocument()
  })

  it('prefills the deep-linked subject without showing the picker', async () => {
    renderPage()

    expect(await screen.findByText('Introduction to Computing')).toBeInTheDocument()
    expect(screen.queryByText('Pick a subject')).not.toBeInTheDocument()
    expect(apiMock.getSubject).toHaveBeenCalledWith('subj-1')
  })

  it('searches the catalog by name or code', async () => {
    searchParams.value = new URLSearchParams('')
    renderPage()

    await screen.findByText('Data Structures')
    const search = screen.getByLabelText('Search the subject catalog')
    fireEvent.change(search, { target: { value: 'data str' } })
    expect(screen.getByText('Data Structures')).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'no such subject' } })
    expect(screen.getByText('No subject matches that search.')).toBeInTheDocument()
    // The catalog is loaded once and searched on the page.
    expect(apiMock.getSubjectCatalog).toHaveBeenCalledTimes(1)
  })
})

describe('Create Section room picker', () => {
  it('lists catalog rooms and submits the picked room id with the room string', async () => {
    renderPage()
    fireEvent.change(await screen.findByLabelText('Year level'), { target: { value: '4' } })
  fireEvent.change(screen.getByLabelText('Section number'), { target: { value: '1' } })

    const roomSelect = screen.getByLabelText('Room')
    expect(
      Array.from(roomSelect.querySelectorAll('option')).some((option) => option.textContent === 'CS Lab 1'),
    ).toBe(true)

    fireEvent.change(roomSelect, { target: { value: 'room-1' } })
    expect(await screen.findByLabelText('Room')).toHaveValue('room-1')

    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(screen.getByText('9:00 AM – 10:30 AM')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Course'), { target: { value: 'BSIT' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Section' }))

    await waitFor(() => expect(apiMock.createSection).toHaveBeenCalledTimes(1))
    expect(apiMock.createSection.mock.calls[0][0]).toMatchObject({
      roomId: 'room-1',
      room: 'CS Lab 1',
    })
  })

  it('submits a free-text room without a room id', async () => {
    renderPage()
    await fillRequiredFields()
    fireEvent.change(screen.getByLabelText('Course'), { target: { value: 'BSIT' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Section' }))

    await waitFor(() => expect(apiMock.createSection).toHaveBeenCalledTimes(1))
    const payload = apiMock.createSection.mock.calls[0][0]
    expect(payload.room).toBe('CS Lab 1')
    expect(payload.roomId).toBeUndefined()
  })

  it('checks availability for the per-meeting room on that meeting’s next occurrence', async () => {
    renderPage()
    await screen.findByLabelText('Year level')

    const scheduleRoomSelect = await screen.findByLabelText(
      `Room on Mon (${nextOccurrenceDate('Mon')})`,
    )
    fireEvent.change(scheduleRoomSelect, { target: { value: 'room-1' } })

    await waitFor(() =>
      expect(apiMock.getRoomAvailability).toHaveBeenCalledWith({
        date: nextOccurrenceDate('Mon'),
        startTime: '09:00',
        endTime: '10:30',
        roomId: 'room-1',
        excludeSectionId: undefined,
      }),
    )
  })
})
