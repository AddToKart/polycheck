import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Subject } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSubjectCatalog: vi.fn(),
  createSubject: vi.fn(),
}))
const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))

vi.mock('@/lib/api-client', () => ({ api: apiMock, requestUserLogout: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => routerMock }))
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => null }))
vi.mock('@/lib/notifications', () => ({ useNotifications: () => ({ addNotification: vi.fn() }) }))

import CreateSubjectPage from './page'

const subject = (code: string, name: string, extra: Partial<Subject> = {}): Subject => ({
  id: `subj-${code}`,
  code,
  name,
  approvedAt: '2026-08-01T00:00:00.000Z',
  mine: false,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
  ...extra,
})

const catalog = [
  ...Array.from({ length: 22 }, (_, index) => subject(`SUBJ ${index + 1}`, `Sample Subject ${index + 1}`)),
  subject('ACCO 305', 'Financial Management', { mine: true, approvedAt: null }),
]

const rows = () => screen.queryAllByRole('row').slice(1)

describe('Add a subject', () => {
  beforeEach(() => {
    apiMock.getCurrentUser.mockReturnValue({ id: 't-1', role: 'teacher', fullName: 'Prof. Sample' })
    apiMock.getSubjectCatalog.mockResolvedValue(catalog)
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  const ready = async () => {
    render(<CreateSubjectPage />)
    await screen.findByText('Financial Management')
  }

  it('shows ten subjects a page, in code order, with one button each', async () => {
    await ready()
    expect(rows()).toHaveLength(10)
    expect(rows()[0]).toHaveTextContent('ACCO 305')
    expect(rows()[1]).toHaveTextContent('SUBJ 1')
    expect(rows()[2]).toHaveTextContent('SUBJ 2')
    fireEvent.click(screen.getByRole('button', { name: 'Go to next page' }))
    expect(rows()).toHaveLength(10)
    expect(rows()[0]).toHaveTextContent('SUBJ 10')
    expect(screen.getByRole('link', { name: 'Add section for SUBJ 10 Sample Subject 10' })).toHaveAttribute(
      'href',
      '/faculty/sections/create?subjectId=subj-SUBJ 10',
    )
    // The create form waits on its own tab.
    expect(screen.queryByRole('textbox', { name: 'Subject Name' })).not.toBeInTheDocument()
  })

  it('searches at once and returns to the first page', async () => {
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Go to next page' }))
    fireEvent.change(screen.getByLabelText('Search the subject catalog'), { target: { value: 'financial' } })
    expect(rows()).toHaveLength(1)
    expect(apiMock.getSubjectCatalog).toHaveBeenCalledTimes(1)
  })

  it('lists only the professor’s own subjects, marked as waiting for approval', async () => {
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'My subjects (1)' }))
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toHaveTextContent('Yours')
    expect(rows()[0]).toHaveTextContent('Waiting for approval')
  })

  it('starts a new subject from a search that found nothing', async () => {
    await ready()
    fireEvent.change(screen.getByLabelText('Search the subject catalog'), { target: { value: 'ELEC 400' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create it as a new subject' }))
    expect(screen.getByRole('tab', { name: 'Create new' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('ELEC 400')
  })

  it('points at the existing subject instead of creating a second one', async () => {
    await ready()
    fireEvent.click(screen.getByRole('tab', { name: 'Create new' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Code' }), { target: { value: '  acco   305 ' } })
    expect(screen.getByRole('link', { name: 'Add a section instead' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create Subject' })).toBeDisabled()
  })

  it('creates a subject that is not in the catalog', async () => {
    apiMock.createSubject.mockResolvedValue(subject('ELEC 400', 'Elective'))
    await ready()
    fireEvent.click(screen.getByRole('tab', { name: 'Create new' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Subject Name' }), { target: { value: 'Elective' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Code' }), { target: { value: 'ELEC 400' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create Subject' }))
    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith('/faculty/subjects/subj-ELEC 400'))
  })

  it('gives the administrator only the form', async () => {
    apiMock.getCurrentUser.mockReturnValue({ id: 'a-1', role: 'super_admin', fullName: 'Admin' })
    render(<CreateSubjectPage />)
    expect(await screen.findByRole('textbox', { name: 'Subject Name' })).toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(apiMock.getSubjectCatalog).not.toHaveBeenCalled()
  })
})
