import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LedgerLastCheck, LedgerVerifyResult, User } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAuditLogs: vi.fn(),
  verifyLedger: vi.fn(),
  getLastLedgerCheck: vi.fn(),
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

const admin: User = {
  id: 'admin-1',
  fullName: 'Super Admin',
  email: 'admin@example.edu.ph',
  role: 'super_admin',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const emptyPage = { items: [], total: 0, page: 1, pageSize: 25, totalPages: 0 }

const verifiedResult: LedgerVerifyResult = {
  status: 'verified',
  verified: true,
  recordsChecked: 1204,
  sessionsChecked: 42,
  unhashedRecords: 0,
  lastAnchorDate: '2026-11-01',
}

const brokenResult: LedgerVerifyResult = {
  status: 'broken',
  verified: false,
  recordsChecked: 300,
  sessionsChecked: 9,
  unhashedRecords: 0,
  checkedAt: '2026-12-04T02:00:00.000Z',
  brokenAt: {
    sessionId: 'sess-9',
    recordId: 'rec-77',
    reason: 'hash_mismatch',
    details: { subjectCode: 'IT 101', subjectName: 'Programming', sectionName: 'Section 3-1 · BSIT', sessionDate: '2026-12-02', startTime: '08:00', studentName: 'Juan Dela Cruz', studentNumber: '2024-00001-MN-0' },
  },
}

const unanchoredResult: LedgerVerifyResult = {
  status: 'insufficient_data',
  verified: false,
  recordsChecked: 0,
  sessionsChecked: 0,
  unhashedRecords: 16,
}

describe('Attendance tamper check (audit logs)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMock.getCurrentUser.mockReturnValue(admin)
    apiMock.getAuditLogs.mockResolvedValue(emptyPage)
    apiMock.getLastLedgerCheck.mockResolvedValue(null)
  })

  afterEach(cleanup)

  it('explains the check in plain words and says it has never run', async () => {
    render(<AuditLogsPage />)

    await screen.findByText('Nothing to show yet.')
    expect(screen.getByRole('button', { name: /check attendance records/i })).toBeInTheDocument()
    expect(screen.getByText(/changed or deleted after it was saved/i)).toBeInTheDocument()
    expect(await screen.findByTestId('tamper-last-check')).toHaveTextContent(/never been checked/i)
    expect(screen.queryByText(/ledger|hash/i)).not.toBeInTheDocument()
    expect(apiMock.verifyLedger).not.toHaveBeenCalled()
  })

  it('shows when and by whom the records were last checked, and warns when that is over a day ago', async () => {
    const last: LedgerLastCheck = {
      checkedAt: '2026-11-01T02:00:00.000Z',
      checkedBy: { id: 'admin-2', name: 'Ana Cruz', role: 'super_admin' },
      result: verifiedResult,
    }
    apiMock.getLastLedgerCheck.mockResolvedValue(last)
    render(<AuditLogsPage />)

    const line = await screen.findByText(/Ana Cruz/)
    expect(line.closest('[data-testid="tamper-last-check"]')).toHaveTextContent('1,204 records intact')
    expect(screen.getByText(/more than a day ago/i)).toBeInTheDocument()
    // A passing run from before is summarised in one line, not repeated as a banner.
    expect(screen.queryByTestId('ledger-verify-result')).not.toBeInTheDocument()
  })

  it('keeps a stored failure on screen as evidence', async () => {
    apiMock.getLastLedgerCheck.mockResolvedValue({ checkedAt: brokenResult.checkedAt!, checkedBy: null, result: brokenResult })
    render(<AuditLogsPage />)

    const banner = await screen.findByTestId('ledger-verify-result')
    expect(banner).toHaveTextContent('A changed or deleted attendance record was found')
  })

  it('shows a busy state, then an intact result with counts, and refreshes the log', async () => {
    let resolveVerify!: (result: LedgerVerifyResult) => void
    apiMock.verifyLedger.mockImplementation(
      () => new Promise<LedgerVerifyResult>((resolve) => { resolveVerify = resolve }),
    )
    render(<AuditLogsPage />)

    await screen.findByText('Nothing to show yet.')
    const logCallsBefore = apiMock.getAuditLogs.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /check attendance records/i }))

    expect(await screen.findByRole('button', { name: /checking/i })).toBeDisabled()

    resolveVerify(verifiedResult)
    const banner = await screen.findByTestId('ledger-verify-result')
    expect(banner).toHaveTextContent('All attendance records are intact')
    expect(banner).toHaveTextContent('1,204 records in 42 classes were checked')
    expect(banner.className).toContain('emerald')
    await waitFor(() => expect(apiMock.getAuditLogs.mock.calls.length).toBeGreaterThan(logCallsBefore))
    expect(screen.getByTestId('tamper-last-check')).toHaveTextContent('Super Admin')
  })

  it('names the class and student of a failed record, says what to do, and offers the report and the class', async () => {
    apiMock.verifyLedger.mockResolvedValue(brokenResult)
    render(<AuditLogsPage />)

    await screen.findByText('Nothing to show yet.')
    fireEvent.click(screen.getByRole('button', { name: /check attendance records/i }))

    const banner = await screen.findByTestId('ledger-verify-result')
    expect(banner).toHaveAttribute('role', 'alert')
    expect(banner).toHaveTextContent('This attendance record was changed after it was saved.')
    expect(banner).toHaveTextContent('IT 101 Programming')
    expect(banner).toHaveTextContent('Juan Dela Cruz (2024-00001-MN-0)')
    expect(banner).toHaveTextContent(/do not edit or delete/i)
    expect(screen.getByTestId('tamper-download-report')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /open the class/i })).toHaveAttribute('href', '/faculty/sessions/sess-9')
  })

  it('tells a fresh install apart from records saved before protection, without looking like an error', async () => {
    apiMock.verifyLedger.mockResolvedValueOnce(unanchoredResult)
    render(<AuditLogsPage />)

    await screen.findByText('Nothing to show yet.')
    fireEvent.click(screen.getByRole('button', { name: /check attendance records/i }))
    const banner = await screen.findByTestId('ledger-verify-result')
    expect(banner).toHaveTextContent('No records are protected yet')
    expect(banner).toHaveTextContent('16 records')
    expect(banner.className).not.toContain('red')
    expect(banner.className).not.toContain('amber')

    cleanup()
    apiMock.verifyLedger.mockResolvedValueOnce({ ...unanchoredResult, unhashedRecords: 0 })
    render(<AuditLogsPage />)
    await screen.findByText('Nothing to show yet.')
    fireEvent.click(screen.getByRole('button', { name: /check attendance records/i }))
    expect(await screen.findByTestId('ledger-verify-result')).toHaveTextContent('Nothing to check yet')
  })

  it('shows a retryable alert when the check cannot finish', async () => {
    apiMock.verifyLedger.mockRejectedValueOnce(new Error('timed out'))
    render(<AuditLogsPage />)

    await screen.findByText('Nothing to show yet.')
    fireEvent.click(screen.getByRole('button', { name: /check attendance records/i }))

    const alertBox = await screen.findByRole('alert')
    expect(alertBox).toHaveTextContent('The check could not finish: timed out')

    apiMock.verifyLedger.mockResolvedValueOnce(verifiedResult)
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByTestId('ledger-verify-result')).toHaveTextContent('All attendance records are intact')
    expect(apiMock.verifyLedger).toHaveBeenCalledTimes(2)
  })
})
