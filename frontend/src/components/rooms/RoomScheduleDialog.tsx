'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { formatCampusDate, isClassTimeOver, type Room, type RoomBooking } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { bookingTime, bookingWho } from '@/lib/room-status'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const bookingState = (booking: RoomBooking) => {
  if (booking.released) return 'Released'
  if (booking.live) return booking.reserved ? 'Reserved · running' : 'Not reserved · running'
  if (booking.reserved) return booking.started ? 'Reserved · started' : 'Reserved'
  return booking.started ? 'Not reserved · started' : 'Not reserved'
}

/** One room's classes on a chosen day. The administrator can cancel a wrong or unused reservation here. */
export function RoomScheduleDialog({
  room,
  onClose,
  onChanged,
}: {
  room: Room
  onClose: () => void
  /** A reservation was cancelled, so the room list's statuses are out of date. */
  onChanged: () => void
}) {
  const [date, setDate] = useState(() => formatCampusDate())
  const [bookings, setBookings] = useState<RoomBooking[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  // A slower answer for a date chosen earlier must not replace the newer one.
  const request = useRef(0)

  const load = useCallback(async () => {
    const mine = ++request.current
    setBookings(null)
    setFailure(null)
    if (!date) return
    try {
      const list = await api.getRoomSchedule(room.id, date)
      if (mine === request.current) setBookings(list)
    } catch (error) {
      if (mine === request.current) {
        setFailure(describeMutationError(error, 'This room’s schedule could not be loaded.'))
        setBookings([])
      }
    }
  }, [room.id, date])

  useEffect(() => {
    setConfirming(null)
    void load()
  }, [load])

  const cancel = async (booking: RoomBooking) => {
    if (cancelling) return
    setCancelling(true)
    setFailure(null)
    try {
      await api.setRoomReservation(booking.sessionId, false)
      setConfirming(null)
      onChanged()
      await load()
    } catch (error) {
      setFailure(describeMutationError(error, 'The reservation could not be cancelled.'))
    } finally {
      setCancelling(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !cancelling && onClose()}>
      <DialogContent className="max-h-[90dvh] w-[92vw] max-w-lg overflow-y-auto rounded-none">
        <DialogHeader>
          <DialogTitle>{room.code} schedule</DialogTitle>
          <DialogDescription>Face-to-face classes listed in this room.</DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-1">
          <Label htmlFor="room-schedule-date">Date</Label>
          <Input id="room-schedule-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </div>
        {failure ? (
          <p role="alert" className="mt-3 border-l-4 border-red-600 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {failure}
          </p>
        ) : null}
        {bookings === null ? (
          <p className="py-6 text-center text-sm text-zinc-500" role="status">
            {date ? 'Loading…' : 'Choose a date.'}
          </p>
        ) : bookings.length === 0 ? (
          failure ? null : <p className="py-6 text-center text-sm text-zinc-500">No classes are listed on this date.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {bookings.map((booking) => {
              const cancellable = booking.reserved && !isClassTimeOver(booking)
              return (
                <li key={booking.sessionId} className="border border-zinc-200 p-3 dark:border-zinc-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold text-foreground">{bookingTime(booking)}</p>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                      {bookingState(booking)}
                    </p>
                  </div>
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">{bookingWho(booking)}</p>
                  {cancellable && confirming !== booking.sessionId ? (
                    <Button variant="outline" size="sm" className="mt-2" onClick={() => setConfirming(booking.sessionId)}>
                      Cancel reservation
                    </Button>
                  ) : null}
                  {confirming === booking.sessionId ? (
                    <div role="group" aria-label="Confirm cancelling the reservation" className="mt-2 space-y-2">
                      <p className="text-xs text-zinc-600 dark:text-zinc-300">
                        The class stays on the schedule, other professors can book this time, and{' '}
                        {booking.teacherName} is told.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" disabled={cancelling} onClick={() => void cancel(booking)}>
                          {cancelling ? 'Cancelling…' : 'Yes, cancel it'}
                        </Button>
                        <Button variant="outline" size="sm" disabled={cancelling} onClick={() => setConfirming(null)}>
                          Keep it
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
        <div className="mt-4 flex justify-end">
          <Button variant="outline" onClick={onClose} disabled={cancelling}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
