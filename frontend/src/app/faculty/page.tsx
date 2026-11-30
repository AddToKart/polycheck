'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { api, requestUserLogout } from '@/lib/api-client'
import type { User } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { OfflineSyncPanel } from '@/components/OfflineSyncPanel'
import { OutageSimulator } from '@/components/dev/OutageSimulator'
import { AdminHome } from '@/components/dashboard/AdminHome'
import { ProfessorHome } from '@/components/dashboard/ProfessorHome'
import { LoadingSpinner } from '@/lib/hooks'

// ============================================================================
// Main Page Component
// ============================================================================

export default function FacultyPortalPage() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fn = async () => {
      let cu = api.getCurrentUser()
      if (!cu) {
        cu = await api.restoreSession()
      }
      if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
        router.push('/login/faculty')
        return
      }
      setUser(cu)
      setLoading(false)
    }
    fn()
  }, [router])

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <LoadingSpinner size="lg" />
    </div>
  )
  if (!user) return null
  
  const isSuper = user.role === 'super_admin'

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background selection:bg-golden selection:text-maroon">
      <Sidebar user={user} onLogout={handleLogout} />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="p-4 sm:p-6 max-w-6xl mx-auto">
          {isSuper ? (
            <AdminHome />
          ) : (
            <>
              <OfflineSyncPanel className="mb-6" />
              <ProfessorHome user={user} />
              {/* F7 demo surface — flag-gated; env defaults off in production builds. */}
              {process.env.NEXT_PUBLIC_ENABLE_OUTAGE_SIMULATOR === 'true' ? <OutageSimulator /> : null}
            </>
          )}
        </div>
      </main>
    </div>
  )
}
