import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AttendanceRecord, DisputeReason, User } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSubjects: vi.fn(),
  getSections: vi.fn(),
  getSessions: vi.fn(),
  getDisputePage: vi.fn(),
  resolveDispute: vi.fn(),
}))

const navigation = await vi.hoisted(async () => (await import('@/test/navigation')).createNavigationMock('/faculty/disputes'))

vi.mock('@/lib/api-client', () => ({ api: apiMock, requestUserLogout: vi.fn() }))
vi.mock('next/navigation', () => navigation.module)
vi.mock('@/components/layout/sidebar', () => ({
  Sidebar: () => <aside data-testid="sidebar" />,
}))
vi.mock('@/components/disputes/DisputeTimeline', () => ({
  DisputeTimeline: () => <div data-testid="timeline" />,
}))

import DisputesPage from './page'
import { NotificationProvider } from '@/lib/notifications'

const teacher: User = {
  id: 't-001',
  fullName: 'Prof. Test',
  role: 'teacher',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function dispute(
  overrides: Partial<AttendanceRecord> & { disputePreviousStatus?: AttendanceRecord['status'] | null },
): AttendanceRecord {
  return {
    id: 'rec-1',
    sessionId: 'sess-1',
    sectionId: 'sec-1',
    studentId: 'stu-1',
    studentName: 'Ada Student',
    timestamp: '2026-11-10T08:00:00.000Z',
    status: 'disputed',
    coordinates: { latitude: null, longitude: null },
    isSynced: true,
    disputeReason: 'missing_scan_evidence',
    disputeResolved: false,
    ...overrides,
  }
}

/** What the server's queue returns for these records, split by tab. */
function serve(...rounds: AttendanceRecord[][]) {
  let call = 0
  apiMock.getDisputePage.mockImplementation(async (query: { state: 'pending' | 'resolved' }) => {
    const records = rounds[Math.min(call, rounds.length - 1)]
    call += 1
    const pending = records.filter((record) => !record.disputeResolved)
    const resolved = records.filter((record) => record.disputeResolved)
    const items = query.state === 'resolved' ? resolved : pending
    return {
      items,
      total: items.length,
      page: 1,
      pageSize: 20,
      totalPages: 1,
      statusCounts: { pending: pending.length, resolved: resolved.length },
      appliedTerm: null,
      facets: { terms: [], currentTermKey: null, courses: [], subjects: [], sections: [], professors: [] },
    }
  })
}

function renderPage() {
  return render(
    <NotificationProvider>
      <DisputesPage />
    </NotificationProvider>,
  )
}

describe('Disputes page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    navigation.reset()
    apiMock.getCurrentUser.mockReturnValue(teacher)
    apiMock.getSubjects.mockResolvedValue([])
    apiMock.getSections.mockResolvedValue([])
    apiMock.getSessions.mockResolvedValue([])
    serve([
      dispute({ id: 'rec-1', studentName: 'Ada Student', disputeReason: 'missing_scan_evidence' }),
      dispute({
        id: 'rec-2',
        studentName: 'Grace Future',
        disputeReason: 'quantum_anomaly' as DisputeReason,
        timestamp: '2026-11-10T08:05:00.000Z',
      }),
    ])
  })

  afterEach(cleanup)

  it('labels missing_scan_evidence and renders an unknown reason without crashing', async () => {
    renderPage()

    expect(await screen.findByText('Missing Scan Evidence')).toBeInTheDocument()
    // ING-07 re-pin: an unknown wire value used to render the bare word
    // "Unknown"; it now renders a humanized label. (Never crashes either way.)
    expect(screen.getByText('Quantum Anomaly')).toBeInTheDocument()
    expect(screen.getByText('Ada Student')).toBeInTheDocument()
    expect(screen.getByText('Grace Future')).toBeInTheDocument()
  })

  it('renders a retryable error state when the dispute load fails', async () => {
    apiMock.getDisputePage.mockRejectedValueOnce(new Error('Backend unavailable'))
    renderPage()

    expect(await screen.findByText('Something went wrong')).toBeInTheDocument()
    expect(screen.getByText('Backend unavailable')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }))

    expect(await screen.findByText('Ada Student')).toBeInTheDocument()
  })

  it('resolves a dispute once and never double-fires', async () => {
    const gate = Promise.withResolvers<AttendanceRecord>()
    apiMock.resolveDispute.mockReturnValue(gate.promise)
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: /Review dispute from Ada Student/ }))
    const accept = await screen.findByRole('button', { name: /Accept — Mark as Present/ })
    fireEvent.click(accept)
    fireEvent.click(accept)

    expect(apiMock.resolveDispute).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(accept).toBeDisabled())

    gate.resolve(dispute({ disputeResolved: true, status: 'present' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Accept — Mark as Present/ })).not.toBeInTheDocument())
  })

  it('surfaces a resolve failure and keeps the dispute open', async () => {
    apiMock.resolveDispute.mockRejectedValue(new Error('Dispute already resolved'))
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: /Review dispute from Ada Student/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Accept — Mark as Present/ }))

    expect(await screen.findByText('Could not resolve dispute')).toBeInTheDocument()
    expect(screen.getByText('Dispute already resolved')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Accept — Mark as Present/ })).toBeEnabled()
  })

  // ── WEB-04: resolved disputes are reachable ──────────────────────────────

  it('shows resolved disputes on their own tab, with both counts', async () => {
    serve([
      dispute({ id: 'rec-1', studentName: 'Ada Student' }),
      dispute({ id: 'rec-old', studentName: 'Rita Settled', disputeResolved: true, status: 'present' }),
    ])
    renderPage()

    expect(await screen.findByText('1 pending, 1 resolved')).toBeInTheDocument()
    expect(apiMock.getDisputePage).toHaveBeenCalledWith(expect.objectContaining({ state: 'pending', term: 'all' }))

    fireEvent.click(screen.getByRole('button', { name: /^Resolved 1$/ }))

    expect(await screen.findByText('Rita Settled')).toBeInTheDocument()
    expect(screen.queryByText('Ada Student')).not.toBeInTheDocument()
  })

  it('sends the filters from the page address to the server', async () => {
    navigation.reset('sectionId=sec-9&reason=other&q=ada')
    renderPage()

    await waitFor(() =>
      expect(apiMock.getDisputePage).toHaveBeenCalledWith(
        expect.objectContaining({ sectionId: 'sec-9', reason: 'other', q: 'ada' }),
      ),
    )
    expect(await screen.findByRole('button', { name: 'Remove filter Reason: Other' })).toBeInTheDocument()
  })

  // ── WEB-08: reject restores the authoritative pre-dispute status ─────────

  it('says that rejecting restores the earlier mark, and reports the status the server returns', async () => {
    const pending = dispute({ id: 'rec-late', studentName: 'Late Larry', disputePreviousStatus: 'late' })
    const settled = { ...pending, status: 'late' as const, disputeResolved: true }
    serve([pending], [settled])
    apiMock.resolveDispute.mockResolvedValue(settled)
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: /Review dispute from Late Larry/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Reject — Restore to Late' }))

    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('restore their status to Late'))
    expect(apiMock.resolveDispute).toHaveBeenCalledWith('rec-late', 'reject', undefined)
    expect(await screen.findByText(/rejected as Late/)).toBeInTheDocument()

    fireEvent.click(await screen.findByRole('button', { name: /^Resolved 1$/ }))
    fireEvent.click(await screen.findByRole('button', { name: /View dispute from Late Larry/ }))
    expect(await screen.findByText('RESOLVED AS LATE')).toBeInTheDocument()
    confirmSpy.mockRestore()
  })

  it('restores to absent for an older record without a saved earlier mark', async () => {
    const pending = dispute({ id: 'rec-legacy', studentName: 'Old Timer' })
    serve([pending])
    apiMock.resolveDispute.mockResolvedValue({ ...pending, status: 'absent', disputeResolved: true })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: /Review dispute from Old Timer/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Reject — Restore to Absent' }))

    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('restore their status to Absent'))
    expect(await screen.findByText(/rejected as Absent/)).toBeInTheDocument()
    confirmSpy.mockRestore()
  })
})
