import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const route = vi.hoisted(() => ({ pathname: '/faculty/subjects' }))
vi.mock('next/navigation', () => ({
  usePathname: () => route.pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))
vi.mock('@/lib/api-client', () => {
  const user = { id: 'teacher-1', fullName: 'Prof. Test', email: 't@example.edu.ph', role: 'teacher' }
  return { api: { getCurrentUser: () => user }, requestUserLogout: vi.fn() }
})
vi.mock('./sidebar', async () => {
  const { createContext, useContext, useEffect } = await import('react')
  const SidebarShellContext = createContext<{ setBack: (back: unknown) => void } | null>(null)
  return {
    SidebarShellContext,
    SidebarView: ({ backLabel }: { backLabel?: string }) => <nav aria-label="Menu">{backLabel}</nav>,
    Sidebar: ({ backHref, backLabel }: { backHref?: string; backLabel?: string }) => {
      const shell = useContext(SidebarShellContext)
      useEffect(() => shell?.setBack(backHref ? { href: backHref, label: backLabel } : null), [shell, backHref, backLabel])
      return null
    },
  }
})

import { AppShell } from './AppShell'
import { Sidebar } from './sidebar'

const page = (name: string) => (
  <AppShell>
    <Sidebar user={{} as never} onLogout={() => undefined} backHref="/faculty/subjects" backLabel="Back to Subjects" />
    <p>{name}</p>
  </AppShell>
)

describe('AppShell', () => {
  afterEach(cleanup)

  it('keeps the same menu on screen while the page beside it changes', () => {
    route.pathname = '/faculty/subjects'
    const view = render(page('first page'))
    const menu = screen.getByRole('navigation', { name: 'Menu' })
    expect(menu).toHaveTextContent('Back to Subjects')

    view.rerender(page('second page'))

    expect(screen.getByRole('navigation', { name: 'Menu' })).toBe(menu)
    expect(screen.getByText('second page')).toBeInTheDocument()
  })

  it('leaves the projector screen without a menu', () => {
    route.pathname = '/faculty/sessions/abc/kiosk'
    render(<AppShell><p>stage</p></AppShell>)

    expect(screen.queryByRole('navigation', { name: 'Menu' })).not.toBeInTheDocument()
  })
})
