'use client'

import { useEffect, useState } from 'react'
import type { TermList } from '@polycheck/shared'
import { api } from '@/lib/api-client'

const NONE: TermList = { terms: [], currentTermKey: null }

/**
 * The terms in the viewer's classes and the current one. `ready` turns true once the answer (or
 * a failure) is in, so a screen can wait instead of flashing every term first. When the list
 * cannot load (offline, or an older server) nothing is filtered by term.
 */
export function useTerms(): TermList & { ready: boolean } {
  const [state, setState] = useState<TermList & { ready: boolean }>({ ...NONE, ready: false })

  useEffect(() => {
    let active = true
    Promise.resolve()
      .then(() => api.getTerms())
      .then((result) => active && setState({ ...result, ready: true }))
      .catch(() => active && setState({ ...NONE, ready: true }))
    return () => {
      active = false
    }
  }, [])

  return state
}
