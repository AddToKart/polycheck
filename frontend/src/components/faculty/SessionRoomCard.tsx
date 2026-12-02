'use client'

import { DoorClosed } from 'lucide-react'
import { isClassTimeOver, type Session } from '@polycheck/shared'
import { Card, CardContent } from '@/components/ui/card'
import { formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'

/**
 * Where the class meets. Rooms are monitored, not reserved, so there is nothing to hold or release here: the
 * card only says what the room is doing for this class.
 */
export function SessionRoomCard({ session }: { session: Session }) {
  // Online classes have no room, and one typed by hand is not in the room list.
  if (session.mode === 'online' || !session.roomId) return null

  const room = session.room ?? 'The room'
  const time = `${formatDisplayDate(session.date)}, ${formatTimeRange(session.startTime, session.endTime)}`
  const started = Boolean(session.isActive || session.autoEndAt || session.endedAt)
  const over = isClassTimeOver(session)
  const state = over ? 'Finished' : started ? 'In use' : 'Scheduled'
  const detail = over
    ? `This class met in it on ${time}.`
    : started
      ? `This class is using it until ${formatTimeRange(session.startTime, session.endTime).split('–').pop()?.trim() ?? 'the end'}. Closing attendance does not free it.`
      : `This class is listed in it on ${time}.`

  return (
    <Card className="dark:border-golden/15 dark:bg-surface-dark">
      <CardContent className="p-6">
        <div className="flex min-w-0 items-start gap-3">
          <DoorClosed className="mt-0.5 h-5 w-5 shrink-0 text-maroon dark:text-golden" />
          <div className="min-w-0">
            <h2 className="text-base font-bold dark:text-white">
              {room} · {state}
            </h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{detail}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
