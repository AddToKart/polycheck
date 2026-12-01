'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { recall, remember } from '@/lib/remembered'

const SEARCH_DELAY_MS = 300

/** The value once it has stopped changing, so typing does not send a request per letter. */
export function useSettled<T>(value: T, delayMs = SEARCH_DELAY_MS): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs)
    return () => window.clearTimeout(timer)
  }, [value, delayMs])
  return settled
}

/**
 * Loads one server-filtered page. The current rows stay while the next answer is on its way, and
 * a late answer to an older search is ignored. Pass `query` as null while the screen is not ready.
 * With a `name`, a search this tab has already run shows at once and refreshes behind it.
 */
export function usePagedList<Query extends object, Page>(
  query: Query | null,
  load: (query: Query) => Promise<Page>,
  failureMessage = 'This list could not load.',
  name?: string,
) {
  const key = query ? JSON.stringify(query) : null
  const slot = name && key !== null ? `list:${name}:${key}` : null
  const [data, setData] = useState<Page | null>(() => (slot ? (recall<Page>(slot)?.value ?? null) : null))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const sequence = useRef(0)
  const loader = useRef(load)
  useEffect(() => {
    loader.current = load
  })

  useEffect(() => {
    if (key === null) return
    const ticket = ++sequence.current
    setBusy(true)
    const known = slot ? recall<Page>(slot) : null
    if (known) setData(known.value)
    Promise.resolve()
      .then(() => loader.current(JSON.parse(key) as Query))
      .then((result) => {
        if (ticket !== sequence.current) return
        if (slot) remember(slot, result)
        setData(result)
        setError('')
      })
      .catch((cause: unknown) => {
        if (ticket !== sequence.current) return
        setError(cause instanceof Error ? cause.message : failureMessage)
      })
      .finally(() => {
        if (ticket === sequence.current) setBusy(false)
      })
  }, [key, slot, attempt, failureMessage])

  const reload = useCallback(() => setAttempt((value) => value + 1), [])

  return { data, error, busy, reload, loading: busy && data === null }
}
