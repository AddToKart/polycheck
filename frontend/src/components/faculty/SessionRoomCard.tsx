'use client'

import { useState } from 'react'
import { DoorClosed } from 'lucide-react'
import { isClassTimeOver, type Session } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'

/** The professor's hold on the class's room. Closing attendance never changes it; these buttons do. */
export function SessionRoomCard({ session, onChanged }: { session: Session; onChanged: (session: Session) => void }) {
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  // Only a listed room can be reserved, and a time that has passed frees itself.
  if (session.mode === 'online' || !session.roomId || isClassTimeOver(session)) return null

  const room = session.room ?? 'The room'
  const time = `${formatDisplayDate(session.date)}, ${formatTimeRange(session.startTime, session.endTime)}`
  const released = Boolean(session.roomReleasedAt)
  const reserved = Boolean(session.roomReserved) && !released
  const started = Boolean(session.isActive || session.autoEndAt || session.endedAt)
  // A started class shows its room as occupied even without a reservation, so it can be released too.
  const canRelease = reserved || (started && !released)

  const change = async (reserve: boolean) => {
    if (saving) return
    setSaving(true)
    setFailure(null)
    try {
      onChanged(await api.setRoomReservation(session.id, reserve))
      setConfirming(false)
    } catch (error) {
      setFailure(describeMutationError(error, reserve ? 'The room could not be reserved.' : 'The room could not be released.'))
      setConfirming(false)
    } finally {
      setSaving(false)
    }
  }

  const title = reserved ? `${room} is reserved` : released ? `${room} is released` : `${room} is not reserved`
  const detail = reserved
    ? `No other professor can book it on ${time}. Closing attendance keeps it; release it if you finish early.`
    : released
      ? `Other professors can book it on ${time}.`
      : `Your class uses it on ${time}, but another professor can still reserve it.`

  return (
    <Card className="dark:border-golden/15 dark:bg-surface-dark">
      <CardContent className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <DoorClosed className="mt-0.5 h-5 w-5 shrink-0 text-maroon dark:text-golden" />
            <div className="min-w-0">
              <h2 className="text-base font-bold dark:text-white">{title}</h2>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{detail}</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {!reserved ? (
              <Button size="sm" disabled={saving} onClick={() => void change(true)}>
                {released ? 'Reserve again' : 'Reserve this room'}
              </Button>
            ) : null}
            {canRelease ? (
              <Button variant="outline" size="sm" disabled={saving} onClick={() => setConfirming(true)}>
                Release room
              </Button>
            ) : null}
          </div>
        </div>
        {failure ? (
          <p role="alert" className="mt-3 border-l-4 border-red-600 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {failure}
          </p>
        ) : null}
      </CardContent>
      {confirming ? (
        <Dialog open onOpenChange={(open) => !open && !saving && setConfirming(false)}>
          <DialogContent className="max-w-md rounded-none" role="alertdialog">
            <DialogHeader>
              <DialogTitle>Release {room}?</DialogTitle>
              <DialogDescription>
                Another professor will be able to book it for the rest of this time. You can reserve it again only
                if nobody else has.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" className="rounded-none" disabled={saving} onClick={() => setConfirming(false)}>
                Keep the room
              </Button>
              <Button type="button" className="rounded-none" disabled={saving} onClick={() => void change(false)}>
                {saving ? 'Releasing…' : 'Release room'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </Card>
  )
}
