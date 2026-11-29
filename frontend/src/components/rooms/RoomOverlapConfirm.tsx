'use client'

import type { RoomOverlapConflict } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface RoomOverlapConfirmProps {
  roomCode: string
  /** Occupied occurrences from the preflight chip, the bulk check, or a 409 body. */
  conflicts: RoomOverlapConflict[]
  /** Submitting in progress while the acknowledged request re-runs. */
  busy?: boolean
  /** Close without overlapping — "Pick another room". */
  onClose: () => void
  /** Resubmit with `allowRoomOverlap: true`. */
  onConfirm: () => void
}

/**
 * D-B gate: an occupied room is never silently overlapped. The teacher sees
 * exactly which class occupies the room (subject · section · teacher · time)
 * and must press "Use anyway", which is audited server-side.
 */
export function RoomOverlapConfirm({ roomCode, conflicts, busy, onClose, onConfirm }: RoomOverlapConfirmProps) {
  const booked = conflicts.filter((conflict) => conflict.subjectName || conflict.teacherName)

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-md rounded-none" role="alertdialog">
        <DialogHeader>
          <DialogTitle>{roomCode} is already booked</DialogTitle>
          <DialogDescription>
            {booked.length > 0
              ? 'Another class occupies this room at the times below. You can pick a different room, or teach here anyway — the overlap is recorded under your name.'
              : 'This room looks occupied for the chosen times, but the details are unavailable. You can pick a different room, or teach here anyway — the overlap is recorded under your name.'}
          </DialogDescription>
        </DialogHeader>

        <ul className="mt-4 space-y-2">
          {conflicts.map((conflict, index) => (
            <li
              key={`${conflict.date}-${conflict.startTime}-${conflict.sectionId}-${index}`}
              className="border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700"
            >
              <p className="font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                {conflict.date} · {conflict.startTime}–{conflict.endTime}
                {conflict.live ? <span className="ml-1 text-maroon dark:text-golden">· Live</span> : null}
              </p>
              {conflict.subjectName || conflict.teacherName ? (
                <p className="mt-0.5 text-zinc-700 dark:text-zinc-300">
                  {conflict.subjectName ? <span className="font-semibold">{conflict.subjectName}</span> : null}
                  {conflict.sectionLabel ? ` · ${conflict.sectionLabel}` : ''}
                  {conflict.teacherName ? ` · ${conflict.teacherName}` : ''}
                </p>
              ) : (
                <p className="mt-0.5 text-zinc-500 dark:text-zinc-400">{conflict.sectionLabel || 'Unknown booking'}</p>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" className="rounded-none" disabled={busy} onClick={onClose}>
            Pick another room
          </Button>
          <Button type="button" className="rounded-none" disabled={busy} onClick={onConfirm}>
            {busy ? 'Saving…' : 'Use anyway'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
