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

  const openMenu = (date: string) =>
    fireEvent.click(screen.getByRole('button', { name: `More actions for the session on ${date}` }))

  it('shows Activate only for sessions that can still start', async () => {
    render(<SessionsPage />)

    const completedRow = await screen.findByRole('row', { name: /Open session on 2026-01-10/ })
    expect(within(completedRow).queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument()
    expect(within(completedRow).getByRole('button', { name: 'Open' })).toBeInTheDocument()
    expect(within(completedRow).getByText('Completed')).toBeInTheDocument()

    const scheduledRow = screen.getByRole('row', { name: /Open session on 2099-01-10/ })
    expect(within(scheduledRow).getByRole('button', { name: 'Activate' })).toBeInTheDocument()
    openMenu('2099-01-10')
    expect(screen.getByRole('button', { name: 'Reschedule' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Export attendance/ })).not.toBeInTheDocument()
  })

  it('shows dates and times in the one shared format', async () => {
    render(<SessionsPage />)

    const row = await screen.findByRole('row', { name: /Open session on 2099-01-10/ })
    expect(row).toHaveTextContent('Sat, Jan 10, 2099')
    expect(row).toHaveTextContent('8:00 AM – 10:00 AM')
  })

  it('exports a completed session as CSV and PDF without navigating away', async () => {
    render(<SessionsPage />)

    await screen.findByRole('row', { name: /Open session on 2026-01-10/ })
    openMenu('2026-01-10')
    fireEvent.click(screen.getByRole('button', { name: 'Export attendance CSV' }))

    await waitFor(() =>
      expect(downloadSessionAttendanceMock).toHaveBeenCalledWith('sess-done', 'Algebra-2026-01-10', 'csv'),
    )
    expect(addNotificationMock).toHaveBeenCalledWith('success', 'Attendance exported', 'The CSV file has been saved.')
    expect(routerMock.push).not.toHaveBeenCalled()

    openMenu('2026-01-10')
    fireEvent.click(screen.getByRole('button', { name: 'Export attendance PDF' }))
    await waitFor(() =>
      expect(downloadSessionAttendanceMock).toHaveBeenCalledWith('sess-done', 'Algebra-2026-01-10', 'pdf'),
    )
  })

  it('counts each status tab and filters by the chosen one', async () => {
    render(<SessionsPage />)

    await screen.findByRole('row', { name: /Open session on 2026-01-10/ })
    const tabs = screen.getByRole('group', { name: 'Session status' })
    expect(within(tabs).getByRole('button', { name: /^All 3$/ })).toBeInTheDocument()
    expect(within(tabs).getByRole('button', { name: /^Completed 1$/ })).toBeInTheDocument()
    fireEvent.click(within(tabs).getByRole('button', { name: /^Active 1$/ }))
    expect(routerMock.replace).toHaveBeenCalledWith('/faculty/sessions?status=active', { scroll: false })
  })
})
