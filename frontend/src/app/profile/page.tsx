'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { User } from '@polycheck/shared'
import { api, requestUserLogout } from '@/lib/api-client'
import { PendingPasswordChange } from '@/components/auth/PendingPasswordChange'
import { MfaSetupFlow } from '@/components/auth/MfaSetupFlow'
import { ProfilePage } from '@/components/profile/ProfilePage'
import { rememberVerifiedSession, verifiedSessionUser } from '@/components/auth/SessionGuard'
import { AppShell } from '@/components/layout/AppShell'
import { PageLoading } from '@/components/layout/PageLoading'

/**
 * Universal profile route for students, teachers, and super admins. Restores
 * the session, enforces the forced-rotation gate, and reuses the sidebar shell
 * so the route behaves like the rest of the dashboard.
 */
export default function ProfileRoute() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(verifiedSessionUser)
  const [pendingUser, setPendingUser] = useState<User | null>(null)
  const [state, setState] = useState<'checking' | 'ready' | 'unavailable'>(() =>
    verifiedSessionUser() ? 'ready' : 'checking',
  )

  const load = useCallback(async () => {
    try {
      const current = await api.restoreSession()
      if (!current) {
        router.replace('/')
        return
      }
      if (current.mustChangePassword || current.mfaSetupRequired) {
        setPendingUser(current)
        setState('ready')
        return
      }
      rememberVerifiedSession(current)
      setPendingUser(null)
      setUser(current)
      setState('ready')
    } catch {
      setState('unavailable')
    }
  }, [router])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const onAuthChanged = () => {
      if (!api.getCurrentUser()) router.replace('/')
    }
    window.addEventListener('polycheck-auth-changed', onAuthChanged)
    return () => window.removeEventListener('polycheck-auth-changed', onAuthChanged)
  }, [router])

  const logout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (pendingUser && !pendingUser.mustChangePassword && pendingUser.mfaSetupRequired) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 p-6 dark:bg-brand-black">
        <div className="w-full max-w-lg border border-zinc-200 border-t-[3px] border-t-maroon bg-white p-8 dark:border-zinc-800 dark:bg-zinc-950">
          <MfaSetupFlow
            onDone={() => {
              setPendingUser(null)
              void load()
            }}
            onCancel={logout}
          />
        </div>
      </div>
    )
  }

  if (pendingUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 p-6 dark:bg-brand-black">
        <div className="w-full max-w-md border border-zinc-200 border-t-[3px] border-t-maroon bg-white p-8 dark:border-zinc-800 dark:bg-zinc-950">
          <PendingPasswordChange
            user={pendingUser}
            onDone={(updated) => {
              if (updated.mfaSetupRequired) {
                setPendingUser(updated)
                return
              }
              setPendingUser(null)
              setUser(updated)
            }}
            onCancel={logout}
          />
        </div>
      </div>
    )
  }

  if (state === 'unavailable') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zinc-50 p-6 dark:bg-brand-black">
        <p className="text-sm text-zinc-600 dark:text-zinc-300">We could not verify your session.</p>
        <button
          type="button"
          className="bg-maroon px-4 py-2 text-sm font-semibold text-white"
          onClick={() => void load()}
        >
          Try again
        </button>
      </div>
    )
  }

  if (!user || state === 'checking') {
    return (
      <div className="flex min-h-screen flex-col bg-zinc-50 dark:bg-brand-black">
        <PageLoading />
      </div>
    )
  }

  return (
    <AppShell>
      <ProfilePage
        user={user}
        onUpdated={(updated) => setUser(updated)}
        onLogout={logout}
      />
    </AppShell>
  )
}
