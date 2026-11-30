'use client'

import { useEffect, useState } from 'react'
import { api } from '@/lib/api-client'

/**
 * Whether the office manages class schedules, which makes them read-only for professors. False
 * until known, and when it cannot be read (offline or an older server); the server refuses the
 * change either way.
 */
export function useScheduleMode(enabled = true): boolean {
  const [adminManaged, setAdminManaged] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let active = true
    Promise.resolve()
      .then(() => api.getScheduleMode())
      .then((mode) => active && setAdminManaged(mode.adminManaged === true))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [enabled])

  return enabled && adminManaged
}
