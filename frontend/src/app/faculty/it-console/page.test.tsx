import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItAccountRow, User } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getItAccounts: vi.fn(),
  getItSessions: vi.fn(),
  getItDiagnostics: vi.fn(),
  runItAccountAction: vi.fn(),
  endItSession: vi.fn(),
}))
const navState = vi.hoisted(() => ({ params: new URLSearchParams() }))
const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))

vi.mock('@/lib/api-client', () => ({ api: apiMock, requestUserLogout: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  usePathname: () => '/faculty/it-console',
  useSearchParams: () => navState.params,
}))
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <div /> }))

import { NotificationProvider } from '@/lib/notifications'
import ItConsolePage from './page'

const base = { isActive: true, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }
const coordinator: User = { id: 'it-1', fullName: 'Ivy IT', role: 'teacher', isItCoordinator: true, ...base }

const student: ItAccountRow = {
  id: 'stu-1',
  fullName: 'Ana Reyes',
  role: 'student',
  studentId: '2026-00001-SM-0',
  isActive: true,
  activeSessions: 2,
  protected: false,
}
const adminRow: ItAccountRow = { id: 'admin-1', fullName: 'Dee Admin', role: 'super_admin', isActive: true, activeSessions: 1, protected: true }

describe('IT console', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    navState.params = new URLSearchParams()
    apiMock.getCurrentUser.mockReturnValue(coordinator)
    apiMock.getItAccounts.mockResolvedValue({ items: [student, adminRow], total: 2, page: 1, pageSize: 25 })
    apiMock.getItDiagnostics.mockResolvedValue({
      generatedAt: '2026-12-04T00:00:00.000Z',
      queues: [],
      mail: { configured: false, driver: 'disabled', dailyCap: 100, sentToday: 0, queued: 0, sending: 0, failedLast7Days: 0, webhookConfigured: false, recentFailures: [] },
      storage: { driver: 'local', writable: true, checkedAt: '2026-12-04T00:00:00.000Z' },
      instances: [],
      alerts: [],
    })
  })
  afterEach(cleanup)

  const renderPage = () =>
    render(
      <NotificationProvider>
        <ItConsolePage />
      </NotificationProvider>,
    )

  it('leaves administrator accounts to a super admin', async () => {
    renderPage()
    expect(await screen.findByText('Dee Admin')).toBeInTheDocument()
    expect(screen.getByText('Managed by a super admin')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Sign out everywhere/ })).toHaveLength(1)
  })

  it('needs a reason, then shows the temporary password once', async () => {
    apiMock.runItAccountAction.mockResolvedValue({
      account: student,
      sessionsEnded: 2,
      temporaryPassword: 'PCK-ABCD1234-XY!',
    })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Temporary password/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Issue password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 5 characters/)
    expect(apiMock.runItAccountAction).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Locked out before the exam' } })
    fireEvent.click(screen.getByRole('button', { name: 'Issue password' }))
    await waitFor(() =>
      expect(apiMock.runItAccountAction).toHaveBeenCalledWith('stu-1', 'reset_password', 'Locked out before the exam'),
    )
    expect(await screen.findByText('PCK-ABCD1234-XY!')).toBeInTheDocument()
  })
})
