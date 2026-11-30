import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The module mock carries a minimal `ApiHttpError` stand-in so the page's
 * `instanceof` room-conflict check works against mocked 409s.
 */
const apiModule = vi.hoisted(() => {
  class ApiHttpError extends Error {
    status: number
    code?: string
    conflicts?: unknown[]
    constructor(message: string, status: number, code?: string) {
      super(message)
      this.name = 'ApiHttpError'
      this.status = status
      this.code = code
    }
  }
  const api = {
    getCurrentUser: vi.fn(),
    getSubjects: vi.fn(),
    getSections: vi.fn(),
    getSettings: vi.fn(),
    getSessions: vi.fn(),
    getRooms: vi.fn(),
    getRoomAvailability: vi.fn(),
    checkRoomAvailability: vi.fn(),
    createSession: vi.fn(),
    createBulkSessions: vi.fn(),
    logout: vi.fn(),
  }
  return { api, ApiHttpError, requestUserLogout: vi.fn() }
})
const apiMock = apiModule.api
const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }))

vi.mock('@/lib/api-client', () => apiModule)
vi.mock('next/navigation', () => ({ useRouter: () => routerMock }))
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <aside aria-label="Sidebar" /> }))
vi.mock('@/components/MapPicker', () => ({ default: () => <div>Map</div> }))

import { formatCampusDate, sectionCourseLabel, type Room, type RoomAvailabilityResult } from '@polycheck/shared'
import CreateSessionPage from './page'
import {
  CUSTOM_SLOT_VALUE,
  defaultSlotSelection,
  nextOccurrenceDate,
} from '@/lib/session-slots'

const teacher = {
  id: 'teacher-1',
  fullName: 'Prof. Test',
  role: 'teacher' as const,
  isActive: true,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

const subject = {
  id: 'subj-1',
  name: 'Software Engineering',
  code: 'CCIS 3104',
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

const schedule = [
  { day: 'Mon' as const, startTime: '08:00', endTime: '10:30' },
  { day: 'Wed' as const, startTime: '09:00', endTime: '12:30' },
]

const section = {
  id: 'sec-1',
  subjectId: subject.id,
  section: '4-1',
  course: 'BSIT',
  room: 'CCIS Lab 3',
  schedule,
  semester: '1st Semester',
  teacherId: teacher.id,
  teacherName: teacher.fullName,
  studentCount: 0,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

const catalogRoom: Room = {
  id: 'room-1',
  code: 'CCIS Lab 3',
  isActive: true,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

const occupant = {
  startTime: '09:00',
  endTime: '10:30',
  subjectName: 'Discrete Structures',
  sectionLabel: 'BSIT 3-B',
  teacherName: 'Prof. Occupant',
  live: false,
  sectionId: 'sec-other',
}

const occupiedAvailability: RoomAvailabilityResult[] = [
  {
    roomId: 'room-1',
    code: 'CCIS Lab 3',
    status: 'occupied',
    blocked: true,
    occupants: [{ ...occupant, reserved: true, blocking: true }],
  },
]

const selectSection = async () => {
  render(<CreateSessionPage />)
  const subjectSelect = await screen.findByLabelText('Subject')
  fireEvent.change(subjectSelect, { target: { value: subject.id } })
  fireEvent.change(screen.getByLabelText('Section'), { target: { value: section.id } })
  await screen.findByLabelText('Class meeting')
}

const getDateInput = () => screen.getByLabelText('Date') as HTMLInputElement
const getStartInput = () => screen.getByLabelText('Start Time') as HTMLInputElement
const getEndInput = () => screen.getByLabelText('End Time') as HTMLInputElement
const getClassMeeting = () => screen.getByLabelText('Class meeting') as HTMLSelectElement
const getRoomControl = () => screen.getByLabelText('Room') as HTMLInputElement

describe('faculty create-session slot selector', () => {
  beforeEach(() => {
    Object.values(apiMock).forEach((mock) => mock.mockReset())
    vi.clearAllMocks()
    apiMock.getCurrentUser.mockReturnValue(teacher)
    apiMock.getSubjects.mockResolvedValue([subject])
    apiMock.getSections.mockResolvedValue([section])
    apiMock.getSettings.mockResolvedValue([])
    apiMock.getSessions.mockResolvedValue([])
    apiMock.getRooms.mockResolvedValue([catalogRoom])
    apiMock.getRoomAvailability.mockResolvedValue([])
    apiMock.checkRoomAvailability.mockResolvedValue([])
    apiMock.createSession.mockResolvedValue({ id: 'session-new' })
    apiMock.createBulkSessions.mockResolvedValue([])
    routerMock.push.mockReset()
    vi.spyOn(window, 'alert').mockImplementation(() => {})
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('lists the section course, every schedule slot, and the custom option', async () => {
    await selectSection()

    expect(
      screen.getByRole('option', {
        name: `Section ${section.section} — ${section.room} — Mon, Wed · ${sectionCourseLabel(section.course)}`,
      }),
    ).toBeInTheDocument()

    const options = Array.from(getClassMeeting().options).map((option) => option.textContent)
    expect(options).toEqual([
      'Mon 8:00 AM – 10:30 AM (CCIS Lab 3)',
      'Wed 9:00 AM – 12:30 PM (CCIS Lab 3)',
      'Not a scheduled day (custom)',
    ])
    // Default = the date's weekday when it matches, else the first slot.
    expect(getClassMeeting().value).toBe(defaultSlotSelection(schedule, formatCampusDate()))
  })

  it('picking a slot refills time/room and moves the date to its next occurrence', async () => {
    await selectSection()

    fireEvent.change(getClassMeeting(), { target: { value: '1' } })

    expect(getStartInput().value).toBe('09:00')
    expect(getEndInput().value).toBe('12:30')
    expect(getDateInput().value).toBe(nextOccurrenceDate('Wed'))
    expect(getRoomControl().value).toBe('CCIS Lab 3')
  })

  it('keeps the custom option neutral and couples date changes to matching slots', async () => {
    await selectSection()

    fireEvent.change(getClassMeeting(), { target: { value: '0' } })
    expect(getStartInput().value).toBe('08:00')
    const mondayDate = getDateInput().value

    fireEvent.change(getClassMeeting(), { target: { value: CUSTOM_SLOT_VALUE } })
    expect(getDateInput().value).toBe(mondayDate)
    expect(getStartInput().value).toBe('08:00')

    // Monday auto-selects the first slot…
    fireEvent.change(getDateInput(), { target: { value: '2026-11-09' } })
    expect(getClassMeeting().value).toBe('0')
    expect(getStartInput().value).toBe('08:00')
    expect(getEndInput().value).toBe('10:30')

    // …while an unscheduled weekday switches to the neutral option and leaves
    // times untouched.
    fireEvent.change(getDateInput(), { target: { value: '2026-11-10' } })
    expect(getClassMeeting().value).toBe(CUSTOM_SLOT_VALUE)
    expect(getStartInput().value).toBe('08:00')
    expect(getEndInput().value).toBe('10:30')
  })

  it('submits exactly one session for the selected slot', async () => {
    await selectSection()

    fireEvent.change(getClassMeeting(), { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Session' }))

    await waitFor(() => expect(apiMock.createSession).toHaveBeenCalledTimes(1))
    expect(apiMock.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        sectionId: section.id,
        subjectName: subject.name,
        date: nextOccurrenceDate('Wed'),
        startTime: '09:00',
        endTime: '12:30',
        room: section.room,
      }),
    )
    // The room stays free text until the teacher explicitly picks a catalog room.
    expect(apiMock.createSession.mock.calls[0][0]).not.toHaveProperty('roomId')
    expect(apiMock.createSession.mock.calls[0][0]).not.toHaveProperty('allowRoomOverlap')
    expect(apiMock.createBulkSessions).not.toHaveBeenCalled()
    expect(routerMock.push).toHaveBeenCalledWith('/faculty/sessions')
  })

  /** The section prefill leaves the room in manual mode; switch to the catalog list. */
  async function pickCatalogRoom() {
    fireEvent.click(screen.getByRole('button', { name: 'Pick from the room catalog instead' }))
    const roomSelect = await screen.findByLabelText('Room')
    await screen.findByRole('option', { name: 'CCIS Lab 3' })
    fireEvent.change(roomSelect, { target: { value: 'room-1' } })
    return roomSelect
  }

  /**
   * The occupied chip renders one React commit before the parent stores the
   * reported availability; flush the follow-up commit so the click handler
   * observes it (a human click always lands after both).
   */
  async function flushAvailabilityReport() {
    await act(async () => {
      await Promise.resolve()
    })
  }

  it('sends the catalog room id when a room is picked from the list', async () => {
    await selectSection()

    await pickCatalogRoom()
    await screen.findByText('Available')
    fireEvent.click(screen.getByRole('button', { name: 'Create Session' }))

    await waitFor(() => expect(apiMock.createSession).toHaveBeenCalledTimes(1))
    expect(apiMock.createSession.mock.calls[0][0]).toMatchObject({
      roomId: 'room-1',
      room: 'CCIS Lab 3',
    })
  })

  it('shows who reserved the room and does not book over it', async () => {
    apiMock.getRoomAvailability.mockResolvedValue(occupiedAvailability)
    await selectSection()
    fireEvent.change(getClassMeeting(), { target: { value: '1' } })

    await pickCatalogRoom()

    // The chip carries every detail the owner decided to reveal (D-C).
    await screen.findByText('Reserved at this time')
    expect(screen.getByText('Discrete Structures')).toBeInTheDocument()
    expect(screen.getByText(/BSIT 3-B/)).toBeInTheDocument()
    expect(screen.getByText(/Prof\. Occupant/)).toBeInTheDocument()
    expect(screen.getByText(/9:00 AM – 10:30 AM/)).toBeInTheDocument()
    await flushAvailabilityReport()

    fireEvent.click(screen.getByRole('button', { name: 'Create Session' }))

    expect((await screen.findByRole('alertdialog')).textContent).toContain('Discrete Structures')
    expect(screen.queryByRole('button', { name: 'Use anyway' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pick another room or time' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(apiMock.createSession).not.toHaveBeenCalled()
  })

  it('books a room another class uses without reserving it', async () => {
    apiMock.getRoomAvailability.mockResolvedValue([
      { ...occupiedAvailability[0], blocked: false, occupants: [{ ...occupant, reserved: false, blocking: false }] },
    ])
    await selectSection()
    fireEvent.change(getClassMeeting(), { target: { value: '1' } })
    await pickCatalogRoom()
    await screen.findByText('Also used by another class, not reserved')
    await flushAvailabilityReport()

    fireEvent.click(screen.getByRole('button', { name: 'Create Session' }))

    await waitFor(() => expect(apiMock.createSession).toHaveBeenCalledTimes(1))
    expect(apiMock.createSession.mock.calls[0][0]).toMatchObject({ roomId: 'room-1', reserveRoom: true })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('reserves a listed room unless the professor switches it off', async () => {
    await selectSection()
    fireEvent.change(getClassMeeting(), { target: { value: '1' } })
    await pickCatalogRoom()
    const toggle = (await screen.findByRole('checkbox', { name: 'Reserve this room' })) as HTMLInputElement
    expect(toggle.checked).toBe(true)
    fireEvent.click(toggle)
    fireEvent.click(screen.getByRole('button', { name: 'Create Session' }))
    await waitFor(() => expect(apiMock.createSession).toHaveBeenCalledTimes(1))
    expect(apiMock.createSession.mock.calls[0][0]).toMatchObject({ reserveRoom: false })
  })

  it('saves the meeting link of an online class and names its platform', async () => {
    await selectSection()
    fireEvent.click(screen.getByRole('radio', { name: 'Online' }))
    fireEvent.change(screen.getByLabelText('Meeting link'), { target: { value: 'not a link' } })
    expect(screen.getByRole('button', { name: 'Create Session' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Meeting link'), { target: { value: 'https://zoom.us/j/123' } })

    fireEvent.click(screen.getByRole('button', { name: 'Create Session' }))

    await waitFor(() => expect(apiMock.createSession).toHaveBeenCalledTimes(1))
    const payload = apiMock.createSession.mock.calls[0][0]
    expect(payload).toMatchObject({ meetingLink: 'https://zoom.us/j/123', onlinePlatform: 'Zoom' })
    expect(payload).not.toHaveProperty('reserveRoom')
  })

  it('shows the reservation from a raced 409 room_conflict error', async () => {
    const conflict = {
      roomId: 'room-1',
      roomCode: 'CCIS Lab 3',
      date: nextOccurrenceDate('Wed'),
      startTime: '09:00',
      endTime: '12:30',
      subjectName: 'Discrete Structures',
      sectionLabel: 'BSIT 3-B',
      teacherName: 'Prof. Occupant',
      live: false,
      sectionId: 'sec-other',
    }
    const error = new apiModule.ApiHttpError('CCIS Lab 3 is reserved.', 409, 'room_conflict')
    error.conflicts = [conflict]
    apiMock.createSession.mockRejectedValueOnce(error)

    await selectSection()
    fireEvent.click(screen.getByRole('button', { name: 'Create Session' }))

    expect((await screen.findByRole('alertdialog')).textContent).toContain('Discrete Structures')
    fireEvent.click(screen.getByRole('button', { name: 'Pick another room or time' }))
    expect(apiMock.createSession).toHaveBeenCalledTimes(1)
    expect(routerMock.push).not.toHaveBeenCalled()
  })

  it('bulk-creates one series per slot with each row’s own edited times', async () => {
    await selectSection()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Create recurring sessions for the semester' }))
    fireEvent.change(screen.getByLabelText('Start Date'), { target: { value: '2099-11-01' } })
    fireEvent.change(screen.getByLabelText('End Date'), { target: { value: '2099-11-30' } })

    // November 2099 has five Mondays (2, 9, 16, 23, 30) and four Wednesdays.
    expect(screen.getByText('9 sessions will be created')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Wed end time'), { target: { value: '13:00' } })
    expect(screen.getByText('9 sessions will be created')).toBeInTheDocument()
    expect(screen.queryByLabelText('Start Time')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Create 9 Sessions' }))
    await waitFor(() => expect(apiMock.createBulkSessions).toHaveBeenCalledTimes(1))

    const payload = apiMock.createBulkSessions.mock.calls[0][0]
    expect(payload.slots).toEqual([
      { day: 'Mon', startTime: '08:00', endTime: '10:30' },
      { day: 'Wed', startTime: '09:00', endTime: '13:00' },
    ])
    expect(payload).not.toHaveProperty('daysOfWeek')
    expect(payload).not.toHaveProperty('startTime')
    expect(payload).not.toHaveProperty('endTime')
    expect(payload.startDate).toBe('2099-11-01')
    expect(payload.endDate).toBe('2099-11-30')
    expect(payload.room).toBe(section.room)
    expect(routerMock.push).toHaveBeenCalledWith('/faculty/sessions')
  })

  it('checks a whole series for reservations before creating it', async () => {
    apiMock.checkRoomAvailability.mockResolvedValue([
      {
        date: '2099-11-04',
        startTime: '09:00',
        endTime: '12:30',
        rooms: [
          {
            roomId: 'room-1',
            code: 'CCIS Lab 3',
            status: 'occupied',
            blocked: true,
            occupants: [{ ...occupant, reserved: true, blocking: true }],
          },
        ],
      },
    ])

    await selectSection()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Create recurring sessions for the semester' }))
    fireEvent.change(screen.getByLabelText('Start Date'), { target: { value: '2099-11-01' } })
    fireEvent.change(screen.getByLabelText('End Date'), { target: { value: '2099-11-30' } })

    fireEvent.click(screen.getByRole('button', { name: 'Create 9 Sessions' }))

    // The preflight runs before any bulk create, listing the occupied occurrence.
    await screen.findByRole('alertdialog')
    expect(apiMock.checkRoomAvailability).toHaveBeenCalledTimes(1)
    const [windows, roomId, excludeSectionId] = apiMock.checkRoomAvailability.mock.calls[0]
    expect(roomId).toBe('room-1')
    expect(excludeSectionId).toBe(section.id)
    expect(windows.length).toBe(9)
    expect(windows.every((window: { date: string }) => window.date >= '2099-11-01' && window.date <= '2099-11-30')).toBe(true)
    expect(apiMock.createBulkSessions).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Pick another room or time' }))
    expect(apiMock.createBulkSessions).not.toHaveBeenCalled()
  })

  it('only sends checked bulk rows and recounts per selected slot', async () => {
    await selectSection()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Create recurring sessions for the semester' }))
    fireEvent.change(screen.getByLabelText('Start Date'), { target: { value: '2099-11-01' } })
    fireEvent.change(screen.getByLabelText('End Date'), { target: { value: '2099-11-30' } })

    fireEvent.click(screen.getByRole('checkbox', { name: 'Mon' }))
    expect(screen.getByText('4 sessions will be created')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Create 4 Sessions' }))
    await waitFor(() => expect(apiMock.createBulkSessions).toHaveBeenCalledTimes(1))

    expect(apiMock.createBulkSessions.mock.calls[0][0].slots).toEqual([
      { day: 'Wed', startTime: '09:00', endTime: '12:30' },
    ])
  })

  it('hides the room field entirely for online sessions', async () => {
    await selectSection()
    expect(getRoomControl()).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Online' }))
    expect(screen.queryByLabelText('Room')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Create Session' }))
    await waitFor(() => expect(apiMock.createSession).toHaveBeenCalledTimes(1))
    const payload = apiMock.createSession.mock.calls[0][0]
    expect(payload).not.toHaveProperty('room')
    expect(payload).not.toHaveProperty('roomId')
  })

  it('ignores a stale duplicate-check response so submit is never blocked by it', async () => {
    const staleCheck = Promise.withResolvers<never[]>()
    const freshCheck = Promise.withResolvers<never[]>()
    apiMock.getSessions
      .mockReturnValueOnce(staleCheck.promise as Promise<never[]>)
      .mockReturnValue(freshCheck.promise as Promise<never[]>)

    render(<CreateSessionPage />)
    const subjectSelect = await screen.findByLabelText('Subject')
    fireEvent.change(subjectSelect, { target: { value: subject.id } })
    fireEvent.change(screen.getByLabelText('Section'), { target: { value: section.id } })
    await screen.findByLabelText('Class meeting')

    // Switch the date, superseding the in-flight check for the previous date.
    fireEvent.change(getDateInput(), { target: { value: '2099-12-01' } })

    freshCheck.resolve([])
    await waitFor(() => expect(apiMock.getSessions).toHaveBeenCalledTimes(2))
    // The stale answer names the CURRENT date — without a sequence guard it
    // would both render a phantom conflict and disable submit forever.
    staleCheck.resolve([
      {
        id: 'existing-session',
        sectionId: section.id,
        subjectId: subject.id,
        subjectName: subject.name,
        date: '2099-12-01',
      } as never,
    ])

    await waitFor(() =>
      expect(screen.queryByText('Session Conflict Detected')).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: 'Create Session' })).toBeEnabled()
  })

  it('starts with the subject and section the professor came from', async () => {
    window.history.replaceState(null, '', `/faculty/sessions/create?sectionId=${section.id}`)
    render(<CreateSessionPage />)

    await screen.findByLabelText('Class meeting')
    expect(screen.getByLabelText('Subject')).toHaveValue(subject.id)
    expect(screen.getByLabelText('Section')).toHaveValue(section.id)
    window.history.replaceState(null, '', '/')
  })

  it('ignores a section id that is not one of the professor’s', async () => {
    window.history.replaceState(null, '', '/faculty/sessions/create?sectionId=someone-elses')
    render(<CreateSessionPage />)

    expect(await screen.findByLabelText('Subject')).toHaveValue('')
    window.history.replaceState(null, '', '/')
  })

  it('lists what is wrong beside the button and blocks submit', async () => {
    await selectSection()
    fireEvent.change(getDateInput(), { target: { value: '2020-01-06' } })
    fireEvent.change(getStartInput(), { target: { value: '09:00' } })
    fireEvent.change(getEndInput(), { target: { value: '09:05' } })

    const button = screen.getByRole('button', { name: 'Create Session' })
    expect(button).toBeDisabled()
    const problems = document.getElementById('session-form-problems') as HTMLElement
    expect(problems).toHaveTextContent('at least 15 minutes')
    expect(problems).toHaveTextContent('cannot be in the past')
    // The explanation sits next to the button, not at the top of the form.
    expect(problems.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
