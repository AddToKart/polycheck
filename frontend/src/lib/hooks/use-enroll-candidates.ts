'use client'

import { useEffect, useState } from 'react'
import type { EnrollCandidate } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'

/** How long typing must pause before the server is asked. */
export const ENROLL_SEARCH_PAUSE_MS = 300
/** The server needs at least this many characters. */
export const ENROLL_SEARCH_MIN = 2

export interface EnrollCandidates {
  students: EnrollCandidate[]
  more: boolean
  /** A search is waiting for typing to pause, or for the server. */
  searching: boolean
  error: string | null
  /** True once the server has answered for the text now in the box. */
  answered: boolean
}

const IDLE: EnrollCandidates = { students: [], more: false, searching: false, error: null, answered: false }

/**
 * Students a professor can add to a section, searched on the server as they type: one request once typing
 * pauses, an older answer never replaces a newer one, and nothing is asked below two characters. `refresh` asks
 * again for the same text (after a student was added, so they drop out of the list).
 */
export function useEnrollCandidates(sectionId: string | undefined, text: string, refresh = 0): EnrollCandidates {
  const query = text.trim()
  const ready = Boolean(sectionId) && query.length >= ENROLL_SEARCH_MIN
  const [state, setState] = useState<EnrollCandidates & { key: string }>({ ...IDLE, key: '' })
  const key = `${sectionId}|${query}|${refresh}`

  useEffect(() => {
    if (!ready || !sectionId) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      api
        .getEnrollCandidates(sectionId, query, { signal: controller.signal })
        .then((page) => {
          if (!controller.signal.aborted) {
            setState({ students: page.students, more: page.more, searching: false, error: null, answered: true, key })
          }
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          setState({ ...IDLE, error: describeMutationError(error, 'Students could not be searched.'), key })
        })
    }, ENROLL_SEARCH_PAUSE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [ready, sectionId, query, key])

  if (!ready) return IDLE
  // While the answer for this text is on its way, keep the last list on screen and say so.
  if (state.key !== key) return { ...state, searching: true, answered: false, error: null }
  return state
}
