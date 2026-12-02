'use client'

import type { RoomOverlapConflict } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'

interface RoomSharedDialogProps {
  roomCode: string
  /** The classes already listed in the room: from the availability check or the server's answer. */
  conflicts: RoomOverlapConflict[]
  /** The professor chose to share the room anyway. */
  onUseAnyway: () => void
  /** The professor will change the room or the time. */
  onClose: () => void
  /** The request is being sent. */
  busy?: boolean
}

/**
 * Rooms are monitored, not reserved, so a busy room is never refused. This shows who is already there and asks
 * once; using it anyway goes through and is written to the audit log.
 */
export function RoomSharedDialog({ roomCode, conflicts, onUseAnyway, onClose, busy = false }: RoomSharedDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] w-[92vw] max-w-md overflow-y-auto rounded-none" role="alertdialog">
        <DialogHeader>
          <DialogTitle>{roomCode} is already scheduled</DialogTitle>
          <DialogDescription>
            Another class is listed in this room at the times below. You can still use it, or pick another room or
            time. Using it anyway is recorded in the audit log.
          </DialogDescription>
        </DialogHeader>

        <ul className="mt-4 max-h-64 space-y-2 overflow-y-auto">
          {conflicts.map((conflict, index) => (
            <li
              key={`${conflict.date}-${conflict.startTime}-${conflict.sectionId}-${index}`}
              className="border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700"
            >
              <p className="font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                {formatDisplayDate(conflict.date)} · {formatTimeRange(conflict.startTime, conflict.endTime)}
                {conflict.live ? <span className="ml-1 text-maroon dark:text-golden">· Live</span> : null}
              </p>
              {conflict.subjectName || conflict.teacherName ? (
                <p className="mt-0.5 text-zinc-700 dark:text-zinc-300">
                  {conflict.subjectName ? <span className="font-semibold">{conflict.subjectName}</span> : null}
                  {conflict.sectionLabel ? ` · ${conflict.sectionLabel}` : ''}
                  {conflict.teacherName ? ` · ${conflict.teacherName}` : ''}
                </p>
              ) : (
                <p className="mt-0.5 text-zinc-500 dark:text-zinc-400">{conflict.sectionLabel || 'Another class'}</p>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" className="rounded-none" disabled={busy} onClick={onClose}>
            Pick another room or time
          </Button>
          <Button type="button" className="rounded-none" disabled={busy} onClick={onUseAnyway}>
            {busy ? 'Saving…' : 'Use it anyway'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
