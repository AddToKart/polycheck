'use client'

import { useState } from 'react'
import { ApiHttpError, api, type RoomOverlapConflict } from '@/lib/api-client'
import { formatCampusDate, sessionTimeIssue, type Session } from '@polycheck/shared'
import { describeMutationError } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RoomSelect, type RoomAvailabilityInfo, type RoomValue } from '@/components/rooms/RoomSelect'
import { RoomOverlapConfirm } from '@/components/rooms/RoomOverlapConfirm'

interface RescheduleSessionDialogProps {
  session: Session
  /** Shown under the title, for example the subject and section. */
  label: string
  onClose: () => void
  onSaved: (session: Session) => void
}

/** Moves a class that has not started to another date, time or room. */
export function RescheduleSessionDialog({ session, label, onClose, onSaved }: RescheduleSessionDialogProps) {
  const [date, setDate] = useState(session.date)
  const [startTime, setStartTime] = useState(session.startTime)
  const [endTime, setEndTime] = useState(session.endTime)
  const [roomValue, setRoomValue] = useState<RoomValue>({ room: session.room ?? '' })
  const [roomAvailability, setRoomAvailability] = useState<RoomAvailabilityInfo>({
    room: null,
    state: 'idle',
    availability: null,
  })
  const [overlapConfirm, setOverlapConfirm] = useState<RoomOverlapConflict[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const today = formatCampusDate()

  // Online sessions carry no room at all (RA 10173 zero-GPS mode).
  const showRoom = session.mode !== 'online'
  const roomText = showRoom ? (roomValue.room?.trim() ?? '') : ''

  const moved = date !== session.date || startTime !== session.startTime || endTime !== session.endTime
  const roomChanged =
    showRoom &&
    (roomText !== (session.room ?? '').trim() || roomValue.roomId !== session.roomId)
  const changed = moved || roomChanged
  const problem = !date
    ? 'Choose a date.'
    : (sessionTimeIssue(startTime, endTime) ??
      (moved && date < today ? 'A class cannot be moved to a past date.' : null))

  const save = async (allowRoomOverlap?: boolean): Promise<boolean> => {
    if (saving || problem || !changed) return false
    setSaving(true)
    setFailure(null)
    try {
      onSaved(
        await api.rescheduleSession(session.id, {
          date,
          startTime,
          endTime,
          // The room string stays the display snapshot; the catalog link and
          // the overlap acknowledgement are additive (W5).
          ...(showRoom ? { room: roomText } : {}),
          ...(showRoom && roomValue.roomId ? { roomId: roomValue.roomId } : {}),
          ...(allowRoomOverlap ? { allowRoomOverlap: true } : {}),
        }),
      )
      return true
    } catch (cause) {
      if (cause instanceof ApiHttpError && cause.code === 'room_conflict') {
        setOverlapConfirm(cause.conflicts ?? [])
      } else {
        setFailure(describeMutationError(cause, 'The class could not be moved.'))
      }
      return false
    } finally {
      setSaving(false)
    }
  }

  // D-B gate: an occupied room must be confirmed before the request goes out.
  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving || problem || !changed) return
    const conflicts =
      roomAvailability.state === 'ready' && roomAvailability.availability?.status === 'occupied'
        ? (roomAvailability.availability.occupants ?? []).map((occupant) => ({
            roomId: roomAvailability.room?.id ?? '',
            roomCode: roomAvailability.room?.code ?? '',
            date,
            startTime: occupant.startTime,
            endTime: occupant.endTime,
            subjectName: occupant.subjectName,
            sectionLabel: occupant.sectionLabel,
            teacherName: occupant.teacherName,
            live: occupant.live,
            sectionId: occupant.sectionId,
          }))
        : []
    if (conflicts.length > 0) {
      setOverlapConfirm(conflicts)
      return
    }
    await save(false)
  }

  const confirmOverlap = async () => {
    if (saving) return
    // save() surfaces a raced 409 by refreshing the open confirmation.
    const ok = await save(true)
    if (ok) setOverlapConfirm(null)
  }

  const message = failure ?? (changed ? problem : null)
  const roomCode = roomAvailability.room?.code ?? roomText ?? 'This room'

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
        <DialogContent className="max-w-md rounded-none">
          <DialogHeader>
            <DialogTitle>Reschedule class</DialogTitle>
            <DialogDescription>
              {label}. It will be labelled Rescheduled, with the original date kept.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="mt-4 space-y-4" noValidate>
            <div className="space-y-1">
              <Label htmlFor="reschedule-date">New date</Label>
              <Input
                id="reschedule-date"
                type="date"
                min={today}
                value={date}
                onChange={(event) => {
                  setDate(event.target.value)
                  setFailure(null)
                }}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="reschedule-start">Start time</Label>
                <Input
                  id="reschedule-start"
                  type="time"
                  value={startTime}
                  onChange={(event) => {
                    setStartTime(event.target.value)
                    setFailure(null)
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="reschedule-end">End time</Label>
                <Input
                  id="reschedule-end"
                  type="time"
                  value={endTime}
                  onChange={(event) => {
                    setEndTime(event.target.value)
                    setFailure(null)
                  }}
                />
              </div>
            </div>
            {showRoom ? (
              <RoomSelect
                id="reschedule-room"
                label="Room"
                value={roomValue}
                onChange={setRoomValue}
                onAvailabilityChange={setRoomAvailability}
                date={date}
                startTime={startTime}
                endTime={endTime}
                excludeSectionId={session.sectionId}
              />
            ) : null}
            {message ? (
              <p role="alert" className="border-l-4 border-red-600 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {message}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" className="rounded-none" disabled={saving} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" className="rounded-none" disabled={saving || !changed || Boolean(problem)}>
                {saving ? 'Saving…' : 'Reschedule'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {overlapConfirm !== null ? (
        <RoomOverlapConfirm
          roomCode={roomCode}
          conflicts={overlapConfirm}
          busy={saving}
          onClose={() => setOverlapConfirm(null)}
          onConfirm={() => void confirmOverlap()}
        />
      ) : null}
    </>
  )
}
