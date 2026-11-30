import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Made-up people only.
const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSystemReports: vi.fn(),
  getSystemReportStats: vi.fn(),
  updateSystemReportStatus: vi.fn(),
}))
const navigation = await vi.hoisted(async () => (await import('@/test/navigation')).createNavigationMock('/faculty/system-reports'))

vi.mock('@/lib/api-client', () => ({ api: apiMock, ApiHttpError: class extends Error {}, requestUserLogout: vi.fn() }))
vi.mock('next/navigation', () => navigation.module)
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <aside /> }))
vi.mock('@/lib/notifications', () => ({ useNotifications: () => ({ addNotification: vi.fn() }) }))

import SystemReportsPage from './page'

const report = {
  id: 'report-1',
  title: 'Sample scanner problem',
  description: 'The camera stays black.',
  category: 'scanner',
  severity: 'high',
  status: 'open',
  createdAt: '2026-11-23T01:00:00.000Z',
  user: { id: 's-1', fullName: 'Sample Student', role: 'student' },
}

beforeEach(() => {
  vi.clearAllMocks()
  navigation.reset()
  apiMock.getCurrentUser.mockReturnValue({ id: 'admin-1', role: 'super_admin' })
  apiMock.getSystemReports.mockResolvedValue({ data: [report], total: 60, hasMore: true })
  apiMock.getSystemReportStats.mockResolvedValue({
    total: 60, open: 40, inReview: 5, scannerAndGps: 12, resolvedThisMonth: 3, critical: 1,
  })
})

afterEach(cleanup)

describe('Issue Reports page', () => {
  it('asks the server for one page with the filters in the address', async () => {
    navigation.reset('status=open&role=student&page=2')
    render(<SystemReportsPage />)

    await waitFor(() =>
      expect(apiMock.getSystemReports).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'open', role: 'student', limit: 25, offset: 25 }),
      ),
    )
    expect(await screen.findByText('60 reports')).toBeInTheDocument()
    expect(screen.getByTestId('stat-total')).toHaveTextContent('60')
  })

  it('opens a report from a button that works with the keyboard', async () => {
    render(<SystemReportsPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'View report Sample scanner problem' }))

    expect(screen.getByText('The camera stays black.')).toBeInTheDocument()
  })
})
