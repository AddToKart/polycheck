'use client'

import { useCallback, useEffect, useState } from 'react'
import { CloudDownload, CloudOff, RefreshCw, ShieldCheck } from 'lucide-react'
import { decodeBase64Url, formatCampusDate, formatDateTime } from '@polycheck/shared/utils'
import { api } from '@/lib/api-client'
import {
  SYNC_STATE_EVENT,
  getCachedSessions,
  getEnrolledSectionIds,
  getOfflineOwner,
  getPreparedAt,
  getServerClockOffset,
} from '@/lib/offline/store'

/** Saved data older than this is offered for a refresh. */
const STALE_AFTER_MS = 24 * 3_600_000

type Readiness =
  | { kind: 'checking' }
  | { kind: 'ready'; preparedAt: string | null; classSoon: boolean }
  | { kind: 'stale'; preparedAt: string }
  | { kind: 'needs-sync' }

function tomorrowCampusDate(): string {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  return formatCampusDate(date)
}

const hasKey = (key: string | null | undefined) => Boolean(key && /^[A-Za-z0-9_-]+$/.test(key) && decodeBase64Url(key).length === 32)

/**
 * Whether this device can take a class offline: the classes, enrollment and trusted clock saved in an earlier
 * online visit. Checks only once the account's saved data is loaded after a reload (before that it would read an
 * empty store and wrongly ask to prepare again), says when it was prepared, and says so when preparing failed.
 */
export function OfflineReadinessChip() {
  const [state, setState] = useState<Readiness>({ kind: 'checking' })
  const [preparing, setPreparing] = useState(false)
  const [failed, setFailed] = useState(false)

  const evaluate = useCallback(async () => {
    // Right after a reload the store is not bound to the account yet; the store announces when it is.
    if (!getOfflineOwner()) return
    const [sessions, sectionIds, clockOffset, preparedAt] = await Promise.all([
      getCachedSessions(),
      getEnrolledSectionIds(),
      getServerClockOffset(),
      getPreparedAt(),
    ])
    const today = formatCampusDate()
    const tomorrow = tomorrowCampusDate()
    const soon = sessions.filter(
      (session) => sectionIds.includes(session.sectionId) && (session.date === today || session.date === tomorrow),
    )
    const keysReady = soon.every((session) => [session.qrIssuerPublicKey, session.teacherPublicKey, session.hostPublicKey].some(hasKey))
    if (clockOffset === null || !keysReady || (!preparedAt && soon.length === 0)) {
      setState({ kind: 'needs-sync' })
      return
    }
    if (preparedAt && Date.now() - Date.parse(preparedAt) > STALE_AFTER_MS) {
      setState({ kind: 'stale', preparedAt })
      return
    }
    setState({ kind: 'ready', preparedAt, classSoon: soon.length > 0 })
  }, [])

  useEffect(() => {
    void evaluate()
    const onState = () => void evaluate()
    window.addEventListener(SYNC_STATE_EVENT, onState)
    return () => window.removeEventListener(SYNC_STATE_EVENT, onState)
  }, [evaluate])

  const prepare = async () => {
    setPreparing(true)
    setFailed(false)
    try {
      const result = await api.preSyncOfflineData()
      if (result && !result.prepared) setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setPreparing(false)
      await evaluate()
    }
  }

  if (state.kind === 'checking') return null

  const failure = failed ? (
    <span role="alert" className="flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400" data-testid="offline-readiness-failed">
      <CloudOff size={13} aria-hidden="true" /> No connection, so nothing new was saved. Try again when you are online.
    </span>
  ) : null

  if (state.kind === 'ready') {
    return (
      <span className="inline-flex flex-col gap-1">
        <span className="inline-flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-2 border border-golden/40 bg-golden/10 px-3 py-1.5 text-xs font-bold text-maroon-dark dark:text-golden"
            data-testid="offline-readiness"
            data-state="ready"
          >
            <ShieldCheck size={14} aria-hidden="true" />
            Ready for offline class
            {state.preparedAt ? <span className="font-normal opacity-80">· saved {formatDateTime(state.preparedAt)}</span> : null}
          </span>
          <button
            type="button"
            onClick={() => void prepare()}
            disabled={preparing}
            className="inline-flex items-center gap-1 text-xs font-semibold text-maroon hover:underline disabled:opacity-60 dark:text-golden"
            aria-label="Save the offline data again"
          >
            <RefreshCw size={12} className={preparing ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
            {preparing ? 'Saving…' : 'Update'}
          </button>
        </span>
        {!state.classSoon ? (
          <span className="text-xs text-zinc-500 dark:text-zinc-400">No class today or tomorrow is saved yet. Update again the day before class.</span>
        ) : null}
        {failure}
      </span>
    )
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void prepare()}
        disabled={preparing}
        data-testid="offline-readiness"
        data-state={state.kind}
        className="inline-flex items-center gap-2 border border-zinc-300 bg-white px-3 py-1.5 text-xs font-bold text-maroon transition-colors hover:border-golden disabled:opacity-60 dark:border-golden/25 dark:bg-surface-dark dark:text-golden"
      >
        <CloudDownload size={14} className={preparing ? 'animate-pulse' : ''} aria-hidden="true" />
        {preparing
          ? 'Preparing offline data…'
          : state.kind === 'stale'
            ? `Offline data from ${formatDateTime(state.preparedAt)} · update it`
            : 'Prepare for offline class'}
      </button>
      {failure}
    </span>
  )
}
