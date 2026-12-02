import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A section president asks to use a room another class already has. Rooms are monitored, not reserved, so the
 * president is asked once and is never refused; confirming resends the request with `allowRoomOverlap`.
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
    getSection: vi.fn(),
    getSubject: vi.fn(),
    checkSessionPermission: vi.fn(),
    createSession: vi.fn(),
  }
  return { api, ApiHttpError, requestUserLogout: vi.fn() }
})
const apiMock = apiModule.api
const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))

vi.mock('@/lib/api-client', () => apiModule)
vi.mock('next/navigation', () => ({ useRouter: () => routerMock, useParams: () => ({ id: 'sec-1' }) }))
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <aside aria-label="Sidebar" /> }))
vi.mock('@/components/MapPicker', () => ({ default: () => <div data-testid="map" /> }))
vi.mock('@/lib/signed-in', () => ({ signedInAs: () => ({ id: 'stu-1', role: 'student', fullName: 'Ana Reyes' }), isStudent: () => true }))

import StudentCreateSessionPage from './page'

const conflict = {
  roomId: 'room-1',
  roomCode: 'CCIS Lab 3',
  date: '2099-03-02',
  startTime: '09:00',
  endTime: '10:30',
  subjectName: 'Discrete Structures',
  sectionLabel: 'BSIT 3-B',
  teacherName: 'Prof. Occupant',
  live: false,
  sectionId: 'sec-other',
}

describe('president create session', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMock.getCurrentUser.mockReturnValue({ id: 'stu-1', role: 'student', fullName: 'Ana Reyes' })
    apiMock.getSection.mockResolvedValue({
      id: 'sec-1',
      subjectId: 'subj-1',
      section: '3-1',
      room: 'CCIS Lab 3',
      teacherId: 't-1',
      schedule: [{ day: 'Mon', startTime: '09:00', endTime: '10:30' }],
    })
    apiMock.getSubject.mockResolvedValue({ id: 'subj-1', name: 'Networks', code: 'IT301' })
    apiMock.checkSessionPermission.mockResolvedValue(true)
    apiMock.createSession.mockResolvedValue({ id: 'sess-new' })
  })
  afterEach(cleanup)

  it('asks once when the room is busy, and resends with the confirmation', async () => {
    const error = new apiModule.ApiHttpError('CCIS Lab 3 is already scheduled.', 409, 'room_conflict')
    error.conflicts = [conflict]
    apiMock.createSession.mockRejectedValueOnce(error)

    render(<StudentCreateSessionPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Create Session' }))

    expect((await screen.findByRole('alertdialog')).textContent).toContain('Discrete Structures')
    expect(apiMock.createSession).toHaveBeenCalledTimes(1)
    expect(apiMock.createSession.mock.calls[0][0]).not.toHaveProperty('allowRoomOverlap')
    expect(routerMock.push).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Use it anyway' }))

    await waitFor(() => expect(apiMock.createSession).toHaveBeenCalledTimes(2))
    expect(apiMock.createSession.mock.calls[1][0]).toMatchObject({ allowRoomOverlap: true })
    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith('/student/subjects/sec-1/sessions/sess-new'))
  })

  it('sends nothing more when the president picks another room instead', async () => {
    const error = new apiModule.ApiHttpError('CCIS Lab 3 is already scheduled.', 409, 'room_conflict')
    error.conflicts = [conflict]
    apiMock.createSession.mockRejectedValueOnce(error)

    render(<StudentCreateSessionPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Create Session' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Pick another room or time' }))

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(apiMock.createSession).toHaveBeenCalledTimes(1)
  })
})
