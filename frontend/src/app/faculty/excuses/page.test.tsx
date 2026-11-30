import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Made-up people only.
const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSections: vi.fn(),
  getSubjects: vi.fn(),
  getExcusePage: vi.fn(),
  decideExcuse: vi.fn(),
}))
const navigation = await vi.hoisted(async () => (await import('@/test/navigation')).createNavigationMock('/faculty/excuses'))

vi.mock('@/lib/api-client', () => ({ api: apiMock, requestUserLogout: vi.fn() }))
vi.mock('next/navigation', () => navigation.module)
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <aside /> }))
vi.mock('@/lib/notifications', () => ({ useNotifications: () => ({ addNotification: vi.fn() }) }))

import ExcusesPage from './page'

const request = {
  id: 'rec-1',
  sectionId: 'sec-1',
  studentId: 's-1',
  studentName: 'Sample Student',
  timestamp: '2026-11-23T01:00:00.000Z',
  excuseStatus: 'requested',
  excuseReason: 'medical',
  excuseDescription: 'Clinic visit',
  session: { date: '2026-11-23', startTime: '09:00', endTime: '10:30', subjectName: 'Sample Subject' },
}

const page = (items: unknown[], pending = items.length) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 20,
  totalPages: 1,
  statusCounts: { pending, resolved: 0 },
  appliedTerm: null,
  facets: { terms: [], currentTermKey: null, courses: [], subjects: [], sections: [], professors: [] },
})

beforeEach(() => {
  vi.clearAllMocks()
  navigation.reset()
  apiMock.getCurrentUser.mockReturnValue({ id: 't-1', role: 'teacher' })
  apiMock.getSections.mockResolvedValue([])
  apiMock.getSubjects.mockResolvedValue([])
  apiMock.getExcusePage.mockResolvedValue(page([request]))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Excuse requests page', () => {
  it('starts on the pending queue of every term, so waiting work is never hidden', async () => {
    render(<ExcusesPage />)

    expect(await screen.findByText('1 awaiting review, 0 resolved')).toBeInTheDocument()
    expect(apiMock.getExcusePage).toHaveBeenCalledWith(expect.objectContaining({ state: 'pending', term: 'all' }))
    expect(screen.getByText('Mon, Nov 23, 2026 · 9:00 AM – 10:30 AM')).toBeInTheDocument()
  })

  it('sends the reason and evidence filters to the server', async () => {
    navigation.reset('reason=medical&evidence=without')
    render(<ExcusesPage />)

    await waitFor(() =>
      expect(apiMock.getExcusePage).toHaveBeenCalledWith(
        expect.objectContaining({ reason: 'medical', evidence: 'without' }),
      ),
    )
  })

  it('approves after confirmation and reloads the queue', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    apiMock.decideExcuse.mockResolvedValue({})
    render(<ExcusesPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Review excuse request from Sample Student' }))
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))

    await waitFor(() => expect(apiMock.decideExcuse).toHaveBeenCalledWith('rec-1', 'approve', undefined))
    await waitFor(() => expect(apiMock.getExcusePage.mock.calls.length).toBeGreaterThan(1))
  })
})
