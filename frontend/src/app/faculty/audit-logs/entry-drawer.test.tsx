import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuditLogEntry, User } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAuditLogs: vi.fn(),
  verifyLedger: vi.fn(),
  getLastLedgerCheck: vi.fn().mockResolvedValue(null),
}))
const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))

vi.mock('@/lib/api-client', () => ({ api: apiMock }))
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  usePathname: () => '/faculty/audit-logs',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <div data-testid="sidebar" /> }))

import AuditLogsPage from './page'
import { auditEntryText } from '@/components/audit/AuditEntryDrawer'

const base = { isActive: true, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }
const admin: User = { id: 'admin-1', fullName: 'Super Admin', role: 'super_admin', ...base }
const coordinator: User = { id: 'it-1', fullName: 'Ivy IT', role: 'teacher', isItCoordinator: true, ...base }
const professor: User = { id: 'prof-1', fullName: 'Plain Prof', role: 'teacher', ...base }

const entry: AuditLogEntry = {
  id: 'audit-77',
  actorId: 'prof-1',
  actorName: 'Juan Dela Cruz',
  actorRole: 'teacher',
  action: 'PATCH /api/attendance/:id/status',
  entityType: 'attendance',
  entityId: 'rec-42',
  outcome: 'succeeded',
  ipAddress: '203.0.113.9',
  createdAt: '2026-12-04T01:30:00.000Z',
  summary: 'Changed an attendance mark',
  context: 'Ana Reyes · INTE 403',
  detail: 'absent → present',
  severity: 'review',
  flag: 'Attendance changed by hand',
  href: '/faculty/sessions/sess-1',
}

describe('Audit log entry details', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMock.getCurrentUser.mockReturnValue(admin)
    apiMock.getAuditLogs.mockResolvedValue({ items: [entry], total: 1, page: 1, pageSize: 25, totalPages: 1 })
  })
  afterEach(cleanup)

  it('opens the full record from the row and keeps Open as its own link', async () => {
    render(<AuditLogsPage />)
    const row = await screen.findByTestId('audit-entry-inspect')
    // The Open link is not inside the inspect button.
    expect(within(row).queryByRole('link')).toBeNull()
    expect(screen.getByRole('link', { name: /Open Ana Reyes/ })).toHaveAttribute('href', '/faculty/sessions/sess-1')

    fireEvent.click(row)
    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).getByText('203.0.113.9')).toBeInTheDocument()
    expect(within(drawer).getByText('PATCH /api/attendance/:id/status')).toBeInTheDocument()
    expect(within(drawer).getByText('prof-1')).toBeInTheDocument()
    expect(within(drawer).getByText('rec-42')).toBeInTheDocument()
    expect(within(drawer).getByText('2026-12-04T01:30:00.000Z')).toBeInTheDocument()
    expect(within(drawer).getByText(/Review: Attendance changed by hand/)).toBeInTheDocument()

    fireEvent.keyDown(drawer, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('copies a plain-text record investigators can paste', () => {
    const text = auditEntryText(entry)
    expect(text).toContain('IP address: 203.0.113.9')
    expect(text).toContain('Action: PATCH /api/attendance/:id/status')
    expect(text).toContain('Target: attendance rec-42')
    expect(text).toContain('Highlighted: Review — Attendance changed by hand')
  })

  it('lets IT coordinators read the log, but not plain professors', async () => {
    apiMock.getCurrentUser.mockReturnValue(coordinator)
    render(<AuditLogsPage />)
    expect(await screen.findByText(/Read-only for IT coordinators/)).toBeInTheDocument()
    cleanup()

    apiMock.getCurrentUser.mockReturnValue(professor)
    render(<AuditLogsPage />)
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/faculty'))
  })
})
