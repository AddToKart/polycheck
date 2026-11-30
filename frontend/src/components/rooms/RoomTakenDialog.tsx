'use client'

import type { RoomOverlapConflict } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'

interface RoomTakenDialogProps {
  roomCode: string
  /** The reservations in the way: from the availability check or the server's refusal. */
  conflicts: RoomOverlapConflict[]
  onClose: () => void
}

/** Shows who has the room and when. A reservation cannot be booked over, so the only way on is to change. */
export function RoomTakenDialog({ roomCode, conflicts, onClose }: RoomTakenDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md rounded-none" role="alertdialog">
        <DialogHeader>
          <DialogTitle>{roomCode} is reserved</DialogTitle>
          <DialogDescription>
            Another class has this room at the times below, so it cannot be booked. Pick another room or another
            time. If a reservation looks wrong, ask an administrator to cancel it.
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
                <p className="mt-0.5 text-zinc-500 dark:text-zinc-400">{conflict.sectionLabel || 'Unknown booking'}</p>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-5 flex justify-end">
          <Button type="button" className="rounded-none" onClick={onClose}>
            Pick another room or time
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
