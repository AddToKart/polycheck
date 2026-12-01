import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Room, User } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getRooms: vi.fn(),
  createRoom: vi.fn(),
  updateRoom: vi.fn(),
  deleteRoom: vi.fn(),
  getRoomStatuses: vi.fn(),
  getRoomSchedule: vi.fn(),
  setRoomReservation: vi.fn(),
  logout: vi.fn(),
}))

const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))

vi.mock('@/lib/api-client', () => ({ api: apiMock }))
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  usePathname: () => '/faculty/rooms',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/components/layout/sidebar', () => ({
  Sidebar: () => <aside data-testid="sidebar" />,
}))

import RoomsPage from './page'

const superAdmin: User = {
  id: 'admin-1',
  fullName: 'Dr. Admin',
  role: 'super_admin',
  email: 'admin@example.edu.ph',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const teacher: User = {
  id: 't-1',
  fullName: 'Prof. Plain',
  role: 'teacher',
  email: 'prof@example.edu.ph',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const activeRoom: Room = {
  id: 'room-1',
  code: 'CCIS Lab 1',
  name: 'Laboratory Room',
  building: 'CCIS Building',
  capacity: 40,
  isActive: true,
  sectionCount: 3,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

const inactiveRoom: Room = {
  id: 'room-2',
  code: 'Room 205',
  isActive: false,
  sectionCount: 0,
  createdAt: '2026-08-02T00:00:00.000Z',
  updatedAt: '2026-08-02T00:00:00.000Z',
}

beforeEach(() => {
  vi.clearAllMocks()
  // jsdom has no matchMedia; the desktop breakpoint decides which layout
  // mounts (only one should exist in the tree).
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  )
  apiMock.getCurrentUser.mockReturnValue(superAdmin)
  apiMock.getRooms.mockResolvedValue([activeRoom, inactiveRoom])
  apiMock.createRoom.mockResolvedValue(activeRoom)
  apiMock.updateRoom.mockResolvedValue(activeRoom)
  apiMock.deleteRoom.mockResolvedValue(undefined)
  apiMock.getRoomStatuses.mockResolvedValue([
    { roomId: 'room-1', status: 'available', current: null, next: null },
    { roomId: 'room-2', status: 'inactive', current: null, next: null },
  ])
  apiMock.getRoomSchedule.mockResolvedValue([])
  apiMock.setRoomReservation.mockResolvedValue({})
  routerMock.push.mockReset()
  vi.spyOn(window, 'confirm').mockImplementation(() => true)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function renderPage() {
  return render(<RoomsPage />)
}

/** Opens the row menus in order until the wanted action is found for the nth row that has it. */
function chooseRowAction(action: string, index = 0) {
  let seen = 0
  for (const trigger of screen.getAllByRole('button', { name: /^More actions for / })) {
    fireEvent.click(trigger)
    const found = screen.queryByRole('button', { name: action })
    if (found && seen === index) {
      fireEvent.click(found)
      return
    }
    if (found) seen += 1
    fireEvent.click(trigger)
  }
  throw new Error(`No row offers "${action}"`)
}

describe('Rooms console', () => {
  it('redirects non-super-admins away', async () => {
    apiMock.getCurrentUser.mockReturnValue(teacher)
    renderPage()

    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith('/'))
    expect(apiMock.getRooms).not.toHaveBeenCalled()
  })

  it('loads the whole catalog including deactivated rooms and renders the table', async () => {
    renderPage()

    expect(apiMock.getRooms).toHaveBeenCalledWith(true)
    expect(await screen.findByText('CCIS Lab 1')).toBeInTheDocument()
    expect(screen.getByText('Room 205')).toBeInTheDocument()
    expect(screen.getByText('Laboratory Room · CCIS Building · 40 seats · 3 sections')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Free for the rest of today')).toBeInTheDocument())
    for (const name of ['Room', 'Now', 'Details', 'Next class']) {
      expect(screen.getByRole('columnheader', { name })).toBeInTheDocument()
    }
  })

  const booking = (overrides: Record<string, unknown> = {}) => ({
    sessionId: 'sess-1',
    sectionId: 'sec-1',
    date: '2099-03-02',
    startTime: '09:00',
    endTime: '12:00',
    subjectName: 'Software Engineering',
    sectionLabel: 'BSIT 3-1',
    teacherName: 'Prof. Reyes',
    reserved: true,
    started: false,
    live: false,
    released: false,
    ...overrides,
  })

  it('filters by what each room is doing now and says who has it', async () => {
    apiMock.getRoomStatuses.mockResolvedValue([
      { roomId: 'room-1', status: 'reserved', current: booking(), next: booking({ startTime: '13:00' }) },
    ])
    renderPage()

    expect(await screen.findByText('09:00 AM – 12:00 PM, not started')).toBeInTheDocument()
    expect(screen.getByText('Prof. Reyes · Software Engineering · BSIT 3-1')).toBeInTheDocument()
    expect(screen.getByText('01:00 PM · Prof. Reyes')).toBeInTheDocument()
    for (const name of ['Available 0', 'Occupied 0', 'Reserved 1', 'Inactive 1']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
  })

  it('shows ten rooms a page, numbers in order', async () => {
    apiMock.getRooms.mockResolvedValue(
      ['103', '2', '9', '10', '11', '12', '13', '14', '15', '16', '1', '17'].map((code) => ({
        ...activeRoom,
        id: `room-${code}`,
        code,
        name: undefined,
      })),
    )
    apiMock.getRoomStatuses.mockResolvedValue([])
    renderPage()
    await screen.findByText('Showing', { exact: false })

    const codes = () => screen.getAllByRole('row').slice(1).map((row) => row.querySelector('td .font-semibold')?.textContent)
    expect(codes()).toEqual(['1', '2', '9', '10', '11', '12', '13', '14', '15', '16'])
    fireEvent.click(screen.getByRole('button', { name: 'Go to next page' }))
    expect(codes()).toEqual(['17', '103'])
  })

  it('cancels a reservation from a room’s schedule only after confirming', async () => {
    apiMock.getRoomSchedule.mockResolvedValue([booking()])
    renderPage()
    await screen.findByText('CCIS Lab 1')
    fireEvent.click(screen.getAllByRole('button', { name: 'Schedule' })[0]!)
    const dialog = await screen.findByRole('dialog')

    fireEvent.click(await within(dialog).findByRole('button', { name: 'Cancel reservation' }))
    expect(apiMock.setRoomReservation).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, cancel it' }))

    await waitFor(() => expect(apiMock.setRoomReservation).toHaveBeenCalledWith('sess-1', false))
    await waitFor(() => expect(apiMock.getRoomStatuses.mock.calls.length).toBeGreaterThan(1))
  })

  it('creates a room through the dialog', async () => {
    renderPage()
    await screen.findByText('CCIS Lab 1')

    fireEvent.click(screen.getByRole('button', { name: 'New room' }))
    const dialog = await screen.findByRole('dialog')

    fireEvent.change(within(dialog).getByLabelText('Room code'), { target: { value: 'AVR' } })
    fireEvent.change(within(dialog).getByLabelText('Name (optional)'), { target: { value: 'Audio-Visual Room' } })
    fireEvent.change(within(dialog).getByLabelText('Capacity (optional)'), { target: { value: '120' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create room' }))

    await waitFor(() => expect(apiMock.createRoom).toHaveBeenCalledTimes(1))
    expect(apiMock.createRoom).toHaveBeenCalledWith({
      code: 'AVR',
      name: 'Audio-Visual Room',
      capacity: 120,
    })
  })

  it('surfaces a duplicate-code 409 inline next to the fields', async () => {
    apiMock.createRoom.mockRejectedValue(new Error('A room with this code already exists'))
    renderPage()
    await screen.findByText('CCIS Lab 1')

    fireEvent.click(screen.getByRole('button', { name: 'New room' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Room code'), { target: { value: 'CCIS Lab 1' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create room' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('A room with this code already exists')
    expect(apiMock.getRooms).toHaveBeenCalledTimes(1)
  })

  it('edits a room through the same dialog', async () => {
    renderPage()
    await screen.findByText('CCIS Lab 1')

    chooseRowAction('Edit', 0)
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Room code'), { target: { value: 'CCIS Lab 1A' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(apiMock.updateRoom).toHaveBeenCalledWith('room-1', {
        code: 'CCIS Lab 1A',
        name: 'Laboratory Room',
        building: 'CCIS Building',
        capacity: 40,
      }),
    )
  })

  it('deactivates and reactivates a room', async () => {
    renderPage()
    await screen.findByText('CCIS Lab 1')

    chooseRowAction('Deactivate', 0)
    await waitFor(() =>
      expect(apiMock.updateRoom).toHaveBeenCalledWith('room-1', { isActive: false }),
    )

    chooseRowAction('Activate', 0)
    await waitFor(() =>
      expect(apiMock.updateRoom).toHaveBeenCalledWith('room-2', { isActive: true }),
    )
  })

  it('asks for confirmation before deleting and explains a referenced-room 409', async () => {
    apiMock.deleteRoom.mockRejectedValue(new Error('This room is still referenced by sections. Deactivate it instead.'))
    renderPage()
    await screen.findByText('CCIS Lab 1')

    chooseRowAction('Delete', 0)

    expect(window.confirm).toHaveBeenCalled()
    await waitFor(() => expect(apiMock.deleteRoom).toHaveBeenCalledWith('room-1'))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Deactivate it instead')
    expect(apiMock.updateRoom).not.toHaveBeenCalled()
  })

  it('deletes an unreferenced room after confirmation', async () => {
    renderPage()
    await screen.findByText('Room 205')

    chooseRowAction('Delete', 1)
    await waitFor(() => expect(apiMock.deleteRoom).toHaveBeenCalledWith('room-2'))
    expect(await screen.findByText('CCIS Lab 1')).toBeInTheDocument()
  })
})
