'use client'

import { Suspense, useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { api, requestUserLogout } from '@/lib/api-client'
import { SidebarShellContext, SidebarView, type SidebarBack } from '@/components/layout/sidebar'
import { AppTourProvider } from '@/components/onboarding/AppTourProvider'

const subscribe = (onChange: () => void) => {
  window.addEventListener('polycheck-auth-changed', onChange)
  return () => window.removeEventListener('polycheck-auth-changed', onChange)
}
const signedInUser = () => api.getCurrentUser?.() ?? null
const nobody = () => null

/** The projector screen fills the whole window. */
const hasNoMenu = (pathname: string) => pathname.endsWith('/kiosk')

/**
 * The menu stays on screen while only the page beside it changes, so moving between pages no
 * longer redraws everything. A page's own `<Sidebar>` just tells this menu where "back" goes.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const user = useSyncExternalStore(subscribe, signedInUser, nobody)
  const [back, setBack] = useState<SidebarBack | null>(null)
  const slot = useMemo(() => ({ setBack }), [])

  const logout = useCallback(() => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }, [router])

  if (!user || hasNoMenu(pathname)) return <>{children}</>

  return (
    <AppTourProvider key={`${user.role}:${user.id}`} user={user}>
      <SidebarShellContext.Provider value={slot}>
        <div className="flex min-h-screen flex-col md:flex-row">
          <Suspense fallback={<div className="hidden w-64 shrink-0 border-r border-zinc-300 md:block dark:border-zinc-800" />}>
            <SidebarView
              user={{ ...user, email: user.email ?? '' }}
              onLogout={logout}
              backHref={back?.href}
              backLabel={back?.label}
            />
          </Suspense>
          <div className="app-content flex min-w-0 flex-1 flex-col">{children}</div>
        </div>
      </SidebarShellContext.Provider>
    </AppTourProvider>
  )
}
