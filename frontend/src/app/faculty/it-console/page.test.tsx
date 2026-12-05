import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItAccountRow, ItOverview, User } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getItAccounts: vi.fn(),
  getItSessions: vi.fn(),
  getItDiagnostics: vi.fn(),
  getItOverview: vi.fn(),
  getItAccount: vi.fn(),
  getItActivity: vi.fn(),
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
const superAdmin: User = { id: 'admin-1', fullName: 'Dee Admin', role: 'super_admin', ...base }

const student: ItAccountRow = {
  id: 'stu-1',
  fullName: 'Ana Reyes',
  role: 'student',
  studentId: '2026-00001-SM-0',
  program: 'BSIT',
  isActive: true,
  activeSessions: 2,
  devices: { mobile: 1, web: 1, unknown: 0 },
  mustChangePassword: true,
  protected: false,
}
const adminRow: ItAccountRow = { id: 'admin-1', fullName: 'Dee Admin', role: 'super_admin', isActive: true, activeSessions: 1, protected: true }

const overview: ItOverview = {
  generatedAt: '2026-12-04T00:00:00.000Z',
  accounts: { total: 46, students: 40, professors: 5, administrators: 1, disabled: 3, mustChangePassword: 2, invited: 1, staffWithoutTwoStep: 4 },
  sessions: { total: 12, people: 9, mobile: 7, web: 5, unknown: 0, startedLast24h: 4 },
  twoStepLockouts24h: 0,
  actionsLast7Days: 6,
}

describe('IT console', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    navState.params = new URLSearchParams()
    apiMock.getCurrentUser.mockReturnValue(coordinator)
    apiMock.getItOverview.mockResolvedValue(overview)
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

  it('is not offered to super admins, who use User Management', async () => {
    apiMock.getCurrentUser.mockReturnValue(superAdmin)
    renderPage()
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/faculty'))
  })

  it('opens with figures that filter the list, and describes each account', async () => {
    renderPage()
    expect(await screen.findByText('Ana Reyes')).toBeInTheDocument()
    expect(screen.getByText('Must change password')).toBeInTheDocument()
    expect(screen.getByText('Signed in on 1 phone and 1 browser')).toBeInTheDocument()
    expect(screen.getByText('Managed by a super admin')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actions for Dee Admin' })).not.toBeInTheDocument()

    const figures = screen.getByLabelText('IT figures')
    fireEvent.click(within(figures).getByText('Disabled accounts'))
    // The filter goes into the address without a server round trip.
    await waitFor(() => expect(window.location.search).toContain('status=disabled'))
  })

  it('needs a reason, then shows the temporary password once', async () => {
    apiMock.runItAccountAction.mockResolvedValue({ account: student, sessionsEnded: 2, temporaryPassword: 'PCK-ABCD1234-XY!' })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Ana Reyes' }))
    fireEvent.click(await screen.findByRole('button', { name: /Issue temporary password/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Issue password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 5 characters/)
    expect(apiMock.runItAccountAction).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Locked out before the exam' } })
    fireEvent.click(screen.getByRole('button', { name: 'Issue password' }))
    await waitFor(() => expect(apiMock.runItAccountAction).toHaveBeenCalledWith('stu-1', 'reset_password', 'Locked out before the exam'))
    expect(await screen.findByText('PCK-ABCD1234-XY!')).toBeInTheDocument()
  })

  it('shows one account’s devices and history in the details panel', async () => {
    navState.params = new URLSearchParams('account=stu-1')
    apiMock.getItAccount.mockResolvedValue({
      account: student,
      sessions: [
        {
          id: 'sess-1',
          userId: 'stu-1',
          userName: 'Ana Reyes',
          userRole: 'student',
          deviceKind: 'mobile',
          deviceLabel: 'PolyCheck app on Android',
          createdAt: '2026-12-04T00:00:00.000Z',
          lastActiveAt: '2026-12-04T00:00:00.000Z',
          expiresAt: '2026-12-11T00:00:00.000Z',
          current: false,
          protected: false,
        },
      ],
      history: [{ id: 'h1', action: 'it.account.password_reset', label: 'IT issued a temporary password', at: '2026-12-03T00:00:00.000Z', actorName: 'Ivy IT', bySelf: false, reason: 'Forgot password' }],
    })
    renderPage()
    const drawer = await screen.findByTestId('it-account-drawer')
    expect(await within(drawer).findByText('PolyCheck app on Android')).toBeInTheDocument()
    expect(within(drawer).getByText('IT issued a temporary password')).toBeInTheDocument()
    expect(within(drawer).getByText('“Forgot password”')).toBeInTheDocument()
    expect(apiMock.getItAccount).toHaveBeenCalledWith('stu-1')
  })
})
