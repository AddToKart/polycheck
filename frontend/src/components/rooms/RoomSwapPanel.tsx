'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import type { RoomSwapRequest, RoomSwapSide } from '@polycheck/shared'
import { formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
import { api } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'

type Action = 'accept' | 'decline' | 'cancel'

const side = (value: RoomSwapSide) => `${value.subjectName} · ${value.sectionLabel} · ${value.room}`

const ANSWERED: Record<string, string> = {
  accepted: 'Swapped',
  declined: 'Declined',
  cancelled: 'Withdrawn',
  expired: 'Expired',
}

/**
 * Room swaps waiting for an answer (asked and received), and the ones answered lately. Accepting changes both
 * rooms at once, so the professor sees exactly which rooms trade places before choosing.
 */
export function RoomSwapPanel({ refreshKey = 0, onChanged }: { refreshKey?: number; onChanged?: () => void }) {
  const [requests, setRequests] = useState<RoomSwapRequest[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setRequests(await api.getRoomSwaps())
    } catch {
      // The panel is a convenience: a failed load leaves it hidden, and the page keeps working.
      setRequests((current) => current ?? [])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  const answer = async (request: RoomSwapRequest, action: Action) => {
    if (busy) return
    setBusy(request.id)
    setFailure(null)
    try {
      await api.answerRoomSwap(request.id, action)
      if (action === 'accept') onChanged?.()
    } catch (cause) {
      setFailure(describeMutationError(cause, 'That could not be done.'))
    } finally {
      setBusy(null)
      await load()
    }
  }

  const open = (requests ?? []).filter((request) => request.status === 'pending')
  const recent = (requests ?? []).filter((request) => request.status !== 'pending').slice(0, 3)
  if (open.length === 0 && recent.length === 0 && !failure) return null

  return (
    <section
      aria-label="Room swaps"
      className="mb-4 border border-maroon/30 bg-maroon/5 px-4 py-3 dark:border-golden/30 dark:bg-golden/5"
    >
      <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">
        <ArrowLeftRight className="h-4 w-4" aria-hidden="true" /> Room swaps
      </h2>
      {failure ? (
        <p role="alert" className="mt-2 border-l-4 border-red-600 bg-red-50 p-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {failure}
        </p>
      ) : null}
      <ul className="mt-2 space-y-2">
        {open.map((request) => (
          <li key={request.id} className="border border-zinc-200 bg-white p-3 text-sm dark:border-zinc-700 dark:bg-surface-dark">
            <p className="font-semibold text-foreground">
              {request.direction === 'incoming'
                ? `${request.theirs.teacherName} asks to swap rooms`
                : `You asked ${request.theirs.teacherName} to swap rooms`}
            </p>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
              {formatDisplayDate(request.mine.date)}, {formatTimeRange(request.mine.startTime, request.mine.endTime)}
            </p>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
              Your class: {side(request.mine)} <span aria-hidden="true">→</span>{' '}
              <span className="font-semibold">{request.theirs.room}</span>
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-300">
              Their class: {side(request.theirs)} <span aria-hidden="true">→</span>{' '}
              <span className="font-semibold">{request.mine.room}</span>
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {request.direction === 'incoming' ? (
                <>
                  <Button size="sm" disabled={busy === request.id} onClick={() => void answer(request, 'accept')}>
                    Accept swap
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy === request.id} onClick={() => void answer(request, 'decline')}>
                    Decline
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="outline" disabled={busy === request.id} onClick={() => void answer(request, 'cancel')}>
                  Withdraw request
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {recent.length > 0 ? (
        <ul className="mt-2 space-y-1 text-xs text-zinc-600 dark:text-zinc-300">
          {recent.map((request) => (
            <li key={request.id}>
              <span className="font-bold uppercase tracking-wider">{ANSWERED[request.status] ?? request.status}</span> ·{' '}
              {request.mine.subjectName} with {request.theirs.teacherName}, {formatDisplayDate(request.mine.date)}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
