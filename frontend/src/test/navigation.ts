/**
 * A working address bar for page tests: `router.replace` and `history.replaceState` (how filters change the
 * address without a server round trip) change what `useSearchParams` returns, so URL-synced filters behave as
 * they do in the browser.
 */
import { useSyncExternalStore } from 'react'
import { vi } from 'vitest'

export function createNavigationMock(pathname: string) {
  let search = ''
  const listeners = new Set<() => void>()
  const setSearch = (next: string) => {
    search = next.replace(/^\?/, '')
    listeners.forEach((listener) => listener())
  }
  const navigate = (href: string) => setSearch(href.includes('?') ? href.slice(href.indexOf('?')) : '')
  const router = { push: vi.fn(), replace: vi.fn() }
  router.replace.mockImplementation(navigate)
  // Next keeps useSearchParams in step with the browser's own history; the mock does the same.
  const watchHistory = () => {
    window.history.replaceState = ((_state: unknown, _title: string, url?: string | URL | null) =>
      navigate(url ? String(url) : '')) as History['replaceState']
  }
  watchHistory()

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  return {
    router,
    /** Call in `beforeEach` after clearing mocks, with the query the page opens with. */
    reset(next = '') {
      router.replace.mockImplementation(navigate)
      watchHistory()
      setSearch(next)
    },
    search: () => search,
    module: {
      useRouter: () => router,
      usePathname: () => pathname,
      useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => search, () => search)),
    },
  }
}
