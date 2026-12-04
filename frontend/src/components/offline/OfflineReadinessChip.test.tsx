import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({
  owner: null as string | null,
  preparedAt: null as string | null,
  clock: 0 as number | null,
}))
vi.mock('@/lib/offline/store', () => ({
  SYNC_STATE_EVENT: 'polycheck-sync-state',
  getOfflineOwner: () => store.owner,
  getCachedSessions: async () => [],
  getEnrolledSectionIds: async () => [],
  getServerClockOffset: async () => store.clock,
  getPreparedAt: async () => store.preparedAt,
}))
const apiMock = vi.hoisted(() => ({ preSyncOfflineData: vi.fn() }))
vi.mock('@/lib/api-client', () => ({ api: apiMock }))

import { OfflineReadinessChip } from './OfflineReadinessChip'

describe('offline readiness', () => {
  beforeEach(() => {
    store.owner = null
    store.preparedAt = null
    store.clock = 0
    apiMock.preSyncOfflineData.mockReset()
  })
  afterEach(cleanup)

  it('waits for the account’s saved data after a reload instead of asking to prepare again', async () => {
    store.preparedAt = new Date().toISOString()
    render(<OfflineReadinessChip />)
    await act(async () => undefined)
    expect(screen.queryByTestId('offline-readiness')).not.toBeInTheDocument()

    store.owner = 'stu-1'
    await act(async () => {
      window.dispatchEvent(new CustomEvent('polycheck-sync-state'))
    })
    expect(await screen.findByTestId('offline-readiness')).toHaveAttribute('data-state', 'ready')
    expect(screen.getByTestId('offline-readiness')).toHaveTextContent(/saved/)
  })

  it('says so when preparing had no connection', async () => {
    store.owner = 'stu-1'
    store.clock = null
    apiMock.preSyncOfflineData.mockResolvedValue({ prepared: false })
    render(<OfflineReadinessChip />)
    fireEvent.click(await screen.findByRole('button', { name: /Prepare for offline class/ }))
    expect(await screen.findByTestId('offline-readiness-failed')).toHaveTextContent(/No connection/)
  })

  it('offers an update when the saved data is more than a day old', async () => {
    store.owner = 'stu-1'
    store.preparedAt = new Date(Date.now() - 2 * 86_400_000).toISOString()
    render(<OfflineReadinessChip />)
    expect(await screen.findByTestId('offline-readiness')).toHaveAttribute('data-state', 'stale')
  })
})
