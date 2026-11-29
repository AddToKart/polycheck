import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSessions: vi.fn(),
  getSubjects: vi.fn(),
  getSections: vi.fn(),
}))
const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
const searchParamsMock = vi.hoisted(() => new URLSearchParams(''))
const downloadSessionAttendanceMock = vi.hoisted(() => vi.fn())
const addNotificationMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/api-client', () => ({ api: apiMock }))
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  useSearchParams: () => searchParamsMock,
  usePathname: () => '/faculty/sessions',
}))
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <aside aria-label="Sidebar" /> }))
vi.mock('@/components/faculty/RescheduleSessionDialog', () => ({
  RescheduleSessionDialog: () => <div>Reschedule dialog</div>,
}))
vi.mock('@/lib/notifications', () => ({ useNotifications: () => ({ addNotification: addNotificationMock }) }))
vi.mock('@/lib/download', () => ({ downloadSessionAttendance: downloadSessionAttendanceMock }))

import SessionsPage from './page'

const teacher = {
  id: 'teacher-1',
  fullName: 'Prof. Test',
  role: 'teacher' as const,
  isActive: true,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

const baseSession: Session = {
  id: 'sess-1',
  sectionId: 'sec-1',
  subjectName: 'Algebra',
  mode: 'in_person',
  date: '2099-01-10',
  startTime: '08:00',
  endTime: '10:00',
  qrValidityMinutes: 10,
  gracePeriodMinutes: 15,
  isActive: false,
  teacherId: teacher.id,
  createdAt: '2026-08-01T00:00:00.000Z',
}

const completedSession: Session = {
  ...baseSession,
  id: 'sess-done',
  date: '2026-01-10',
  endedAt: '2026-01-10T10:00:00.000Z',
}

const activeSession: Session = { ...baseSession, id: 'sess-live', date: '2099-01-12', isActive: true }

describe('faculty sessions list', () => {
  beforeEach(() => {
    Object.values(apiMock).forEach((mock) => mock.mockReset())
    apiMock.getCurrentUser.mockReturnValue(teacher)
    apiMock.getSessions.mockResolvedValue([completedSession, baseSession, activeSession])
    apiMock.getSubjects.mockResolvedValue([])
    apiMock.getSections.mockResolvedValue([])
    downloadSessionAttendanceMock.mockReset()
    downloadSessionAttendanceMock.mockResolvedValue(undefined)
    routerMock.push.mockReset()
  })

  afterEach(() => {
    cleanup()
  })

  it('shows Activate only for sessions that can still start', async () => {
    render(<SessionsPage />)

    const completedRow = await screen.findByRole('row', { name: /Open session on 2026-01-10/ })
    expect(within(completedRow).queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument()
    expect(within(completedRow).getByText('Completed')).toBeInTheDocument()

    const scheduledRow = screen.getByRole('row', { name: /Open session on 2099-01-10/ })
    expect(within(scheduledRow).getByRole('button', { name: 'Activate' })).toBeInTheDocument()
    expect(within(scheduledRow).queryByRole('button', { name: 'CSV' })).not.toBeInTheDocument()
  })

  it('exports a completed session as CSV and PDF without navigating away', async () => {
    render(<SessionsPage />)

    const completedRow = await screen.findByRole('row', { name: /Open session on 2026-01-10/ })
    fireEvent.click(within(completedRow).getByRole('button', { name: /Export attendance CSV/ }))

    await waitFor(() =>
      expect(downloadSessionAttendanceMock).toHaveBeenCalledWith('sess-done', 'Algebra-2026-01-10', 'csv'),
    )
    expect(addNotificationMock).toHaveBeenCalledWith('success', 'Attendance exported', 'The CSV file has been saved.')
    expect(routerMock.push).not.toHaveBeenCalled()

    fireEvent.click(within(completedRow).getByRole('button', { name: /Export attendance PDF/ }))
    await waitFor(() =>
      expect(downloadSessionAttendanceMock).toHaveBeenCalledWith('sess-done', 'Algebra-2026-01-10', 'pdf'),
    )
  })

  it('exports each completed session independently', async () => {
    const secondCompleted: Session = {
      ...completedSession,
      id: 'sess-done-2',
      date: '2026-01-11',
      endedAt: '2026-01-11T10:00:00.000Z',
    }
    apiMock.getSessions.mockResolvedValue([completedSession, secondCompleted, baseSession, activeSession])

    render(<SessionsPage />)

    const firstRow = await screen.findByRole('row', { name: /Open session on 2026-01-10/ })
    const secondRow = await screen.findByRole('row', { name: /Open session on 2026-01-11/ })
    expect(within(firstRow).getByRole('button', { name: /Export attendance CSV/ })).toBeInTheDocument()
    expect(within(secondRow).getByRole('button', { name: /Export attendance CSV/ })).toBeInTheDocument()
  })
})
