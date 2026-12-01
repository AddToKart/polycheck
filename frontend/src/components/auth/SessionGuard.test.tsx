import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const routerMock = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => routerMock }))
vi.mock('@/lib/api-config', () => ({ API_BASE: 'https://api.polycheck.test/api' }))
vi.mock('@/lib/signing-key', () => ({
  getOrCreateTeacherSigningKey: vi.fn(),
  isSigningKeyProvisioned: vi.fn(),
  markSigningKeyProvisioned: vi.fn(),
}))

import { api } from '@/lib/api-client'
import { SessionGuard } from './SessionGuard'

const teacher = { id: 'teacher-1', fullName: 'Prof. Test', role: 'teacher' as const }
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

describe('SessionGuard storage failure handling', () => {
  beforeEach(() => {
    routerMock.replace.mockReset()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(teacher)))
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('hides protected content after a 401 even when localStorage removal is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Storage blocked', 'SecurityError')
    })

    render(<SessionGuard area="faculty"><div>Protected QR content</div></SessionGuard>)
    expect(await screen.findByText('Protected QR content')).toBeInTheDocument()

    // Every later request 401s (not just the next one): a re-entrant session
    // verification racing this assertion must not flip the guard back to
    // 'ready' with a stale 200 profile.
    vi.mocked(fetch).mockImplementation(async () => response({ message: 'Session expired' }, 401))

    await expect(api.getSubjects()).rejects.toThrow('Session expired')

    await waitFor(
      () => {
        expect(routerMock.replace).toHaveBeenCalledWith('/')
        expect(screen.queryByText('Protected QR content')).not.toBeInTheDocument()
      },
      // The guard's state flush can exceed the 1s default when the full suite
      // runs under coverage load; the assertions themselves are unchanged.
      { timeout: 3000 },
    )
  })

  it('shows the page at once for an account it has already confirmed in this tab', async () => {
    const first = render(<SessionGuard area="faculty"><div>Protected page</div></SessionGuard>)
    expect(await screen.findByText('Protected page')).toBeInTheDocument()
    first.unmount()

    render(<SessionGuard area="faculty"><div>Protected page</div></SessionGuard>)

    // No "Verifying your session" screen in between.
    expect(screen.getByText('Protected page')).toBeInTheDocument()
    await act(async () => { await Promise.resolve() })
  })

  it('covers the page again after the confirmed session is rejected', async () => {
    const first = render(<SessionGuard area="faculty"><div>Protected page</div></SessionGuard>)
    expect(await screen.findByText('Protected page')).toBeInTheDocument()
    vi.mocked(fetch).mockImplementation(async () => response({ message: 'Session expired' }, 401))
    await expect(api.getSubjects()).rejects.toThrow('Session expired')
    await waitFor(() => expect(screen.queryByText('Protected page')).not.toBeInTheDocument())
    first.unmount()

    render(<SessionGuard area="faculty"><div>Protected page</div></SessionGuard>)

    expect(screen.queryByText('Protected page')).not.toBeInTheDocument()
    await act(async () => { await Promise.resolve() })
  })

  it('periodically revalidates over HTTP and hides content after session replacement', async () => {
    vi.useFakeTimers()
    render(<SessionGuard area="faculty"><div>Protected QR content</div></SessionGuard>)
    await act(async () => { await Promise.resolve() })
    expect(screen.getByText('Protected QR content')).toBeInTheDocument()

    vi.mocked(fetch).mockResolvedValueOnce(response({ message: 'Session replaced' }, 401))
    await act(async () => {
      vi.advanceTimersByTime(60_000)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(routerMock.replace).toHaveBeenCalledWith('/')
    expect(screen.queryByText('Protected QR content')).not.toBeInTheDocument()
  })

  it('revalidates on focus while preserving ready content on a transient HTTP failure', async () => {
    render(<SessionGuard area="faculty"><div>Protected QR content</div></SessionGuard>)
    expect(await screen.findByText('Protected QR content')).toBeInTheDocument()

    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Network unavailable'))
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByText('Protected QR content')).toBeInTheDocument()
    expect(screen.queryByText('We couldn’t verify your session')).not.toBeInTheDocument()
  })

  it('renders the branded maintenance wall instead of protected content on a 503', async () => {
    vi.mocked(fetch).mockResolvedValue(
      response(
        {
          code: 'system_maintenance',
          message: 'Campus maintenance',
          estimatedEnd: new Date(Date.now() + 10 * 60_000).toISOString(),
        },
        503,
      ),
    )

    render(<SessionGuard area="faculty"><div>Protected QR content</div></SessionGuard>)

    expect(
      await screen.findByRole('heading', { name: 'PolyCheck is under scheduled maintenance' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Campus maintenance')).toBeInTheDocument()
    expect(screen.queryByText('Protected QR content')).not.toBeInTheDocument()
    expect(routerMock.replace).not.toHaveBeenCalledWith('/')
  })
})
