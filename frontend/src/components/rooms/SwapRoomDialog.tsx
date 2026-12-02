'use client'

import { useEffect, useState } from 'react'
import type { RoomSwapCandidate, Session } from '@polycheck/shared'
import { formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
import { api } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface SwapRoomDialogProps {
  session: Session
  /** Names the class, e.g. "Software Engineering, BSIT 3-1". */
  label: string
  onClose: () => void
  /** The request was sent; nothing changes until the other professor answers. */
  onRequested: () => void
}

/**
 * Asks another professor to exchange rooms. It lists their classes held at an overlapping time in a different
 * room; the request is only a question, and both rooms change together when they accept.
 */
export function SwapRoomDialog({ session, label, onClose, onRequested }: SwapRoomDialogProps) {
  const [candidates, setCandidates] = useState<RoomSwapCandidate[] | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    api
      .getRoomSwapCandidates(session.id)
      .then((list) => active && setCandidates(list))
      .catch((cause: unknown) => {
        if (!active) return
        setFailure(describeMutationError(cause, 'The classes you could swap with could not be loaded.'))
        setCandidates([])
      })
    return () => {
      active = false
    }
  }, [session.id])

  const send = async () => {
    if (!chosen || saving) return
    setSaving(true)
    setFailure(null)
    try {
      await api.requestRoomSwap(session.id, chosen)
      onRequested()
    } catch (cause) {
      setFailure(describeMutationError(cause, 'The request could not be sent.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] w-[92vw] max-w-lg overflow-y-auto rounded-none">
        <DialogHeader>
          <DialogTitle>Swap rooms</DialogTitle>
          <DialogDescription>
            {label} is in {session.room} on {formatDisplayDate(session.date)}, {formatTimeRange(session.startTime, session.endTime)}.
            Pick the class you would swap rooms with. The other professor is asked first; nothing changes until
            they accept, and then both rooms change together.
          </DialogDescription>
        </DialogHeader>

        {candidates === null ? (
          <p className="py-6 text-center text-sm text-zinc-500" role="status">
            Loading…
          </p>
        ) : candidates.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">
            {failure ? null : 'No other professor has a class in a different room at an overlapping time.'}
          </p>
        ) : (
          <fieldset className="mt-4 space-y-2">
            <legend className="sr-only">Classes you could swap with</legend>
            {candidates.map((candidate) => (
              <label
                key={candidate.sessionId}
                className={`flex cursor-pointer items-start gap-3 border p-3 text-sm ${
                  chosen === candidate.sessionId
                    ? 'border-maroon bg-maroon/5 dark:border-golden dark:bg-golden/10'
                    : 'border-zinc-200 dark:border-zinc-700'
                }`}
              >
                <input
                  type="radio"
                  name="swap-candidate"
                  className="mt-1"
                  checked={chosen === candidate.sessionId}
                  onChange={() => setChosen(candidate.sessionId)}
                />
                <span className="min-w-0">
                  <span className="block font-semibold text-foreground">
                    {candidate.subjectName} · {candidate.sectionLabel}
                  </span>
                  <span className="block text-xs text-zinc-600 dark:text-zinc-300">
                    {candidate.teacherName} · {formatTimeRange(candidate.startTime, candidate.endTime)}
                  </span>
                  <span className="block text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
                    In {candidate.room}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {failure ? (
          <p role="alert" className="mt-3 border-l-4 border-red-600 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {failure}
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" className="rounded-none" disabled={saving} onClick={onClose}>
            Close
          </Button>
          <Button type="button" className="rounded-none" disabled={!chosen || saving} onClick={() => void send()}>
            {saving ? 'Sending…' : 'Ask to swap'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
