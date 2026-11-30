'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { DoorClosed, Loader2 } from 'lucide-react'
import type { Room, RoomAvailabilityResult } from '@polycheck/shared'
import { formatCampusDate } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { createLatestRequestGuard, runLatest } from '@/lib/latest-request'
import { describeMutationError } from '@/lib/run-mutation'
import { formatTimeRange } from '@polycheck/shared/utils'

/**
 * Catalog room picker (W5). A `<select>` of the institution's active rooms
 * plus an "Other — specify manually" fallback that mirrors the course picker.
 * When a full date/time window is supplied it also fetches live availability
 * for the resolved room and renders the D-C status chip — a failure degrades
 * to "status unknown" and never blocks the surrounding form, because the
 * server re-checks occupancy authoritatively on save.
 */
export interface RoomValue {
  /** Catalog room link; the server writes `room` from it. */
  roomId?: string
  /** Display snapshot / free text when no catalog room is picked. */
  room?: string
}

/** Sentinel option that swaps the catalog select for a free-text room name. */
export const CUSTOM_ROOM_OPTION = '__custom__'

/** What the picker currently knows about the chosen room's occupancy. */
export interface RoomAvailabilityInfo {
  /** The catalog room the value resolves to; null for unmatched free text. */
  room: Room | null
  state: 'idle' | 'loading' | 'ready' | 'unknown'
  /** Present when state is 'ready'. */
  availability: RoomAvailabilityResult | null
}

const IDLE_AVAILABILITY: RoomAvailabilityInfo = { room: null, state: 'idle', availability: null }

const SELECT_CLASS =
  'flex h-10 w-full rounded-none border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/30 focus-visible:border-maroon disabled:cursor-not-allowed disabled:opacity-50'

const roomLabel = (room: Room) => (room.name ? `${room.code} — ${room.name}` : room.code)

/** Free text that matches an active catalog room code resolves the same way server-side. */
export function isCatalogRoomText(rooms: Room[] | null, text: string | undefined): Room | null {
  const trimmed = text?.trim().toLowerCase()
  if (!rooms || !trimmed) return null
  return rooms.find((room) => room.code.toLowerCase() === trimmed) ?? null
}

interface RoomSelectProps {
  id: string
  label: string
  value: RoomValue
  onChange: (value: RoomValue) => void
  /** When all three are present the picker fetches availability. */
  date?: string
  startTime?: string
  endTime?: string
  /** The room of the section being created/edited never conflicts with itself. */
  excludeSectionId?: string
  /** Hides "Other — specify manually". Default true. */
  allowCustom?: boolean
  required?: boolean
  disabled?: boolean
  hint?: string
  /** Reports the resolved room + live occupancy so callers can gate submit. */
  onAvailabilityChange?: (info: RoomAvailabilityInfo) => void
}

export function RoomSelect({
  id,
  label,
  value,
  onChange,
  date,
  startTime,
  endTime,
  excludeSectionId,
  allowCustom = true,
  required,
  disabled,
  hint,
  onAvailabilityChange,
}: RoomSelectProps) {
  const [rooms, setRooms] = useState<Room[] | null>(null)
  const [roomsError, setRoomsError] = useState<string | null>(null)
  const [roomsRetry, setRoomsRetry] = useState(0)
  // Sticky once opened, so clearing the text does not bounce the teacher back
  // to the select; prefilled free text (e.g. the section's room) starts manual.
  const [customOpen, setCustomOpen] = useState(() => !value.roomId && Boolean(value.room?.trim()))
  const availabilityGuardRef = useRef(createLatestRequestGuard())
  const [availability, setAvailability] = useState<RoomAvailabilityInfo>(IDLE_AVAILABILITY)
  // Kept in a ref (assigned in an effect, never during render) so the report
  // effect below can use it without an unstable identity causing a loop.
  const onAvailabilityChangeRef = useRef(onAvailabilityChange)
  useEffect(() => {
    onAvailabilityChangeRef.current = onAvailabilityChange
  }, [onAvailabilityChange])

  useEffect(() => {
    let active = true
    setRoomsError(null)
    api
      .getRooms()
      .then((list) => {
        if (active) setRooms(list)
      })
      .catch((error) => {
        if (active) setRoomsError(describeMutationError(error, 'The room catalog could not be loaded.'))
      })
    return () => {
      active = false
    }
  }, [roomsRetry])

  const selectedRoom = useMemo(
    () => rooms?.find((room) => room.id === value.roomId) ?? null,
    [rooms, value.roomId],
  )
  // Free text that matches an active catalog room code behaves exactly like a
  // catalog pick server-side, so it gets the same availability check.
  const customMatch = useMemo(
    () => (value.roomId ? null : isCatalogRoomText(rooms, value.room)),
    [rooms, value.roomId, value.room],
  )
  const resolvedRoom = selectedRoom ?? customMatch
  // A value that already carries free text (e.g. the section's default room)
  // shows the manual input so the teacher sees what is set; the catalog select
  // only appears for empty or catalog-linked values.
  const manualMode = Boolean(customOpen || roomsError || (!value.roomId && value.room?.trim()))

  useEffect(() => {
    const guard = availabilityGuardRef.current
    // Sequence guard (DD-W27): every window change invalidates the previous
    // request, so a stale response can never leave a phantom status behind.
    if (!date || !startTime || !endTime || endTime <= startTime || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !resolvedRoom) {
      guard.invalidate()
      setAvailability(IDLE_AVAILABILITY)
      return
    }
    setAvailability({ room: resolvedRoom, state: 'loading', availability: null })
    let active = true
    void runLatest(guard, () =>
      api.getRoomAvailability({ date, startTime, endTime, roomId: resolvedRoom.id, excludeSectionId }),
    ).then(({ stale, result, error }) => {
      if (!active || stale) return
      if (error) {
        // Availability is advisory only: the server re-checks on save.
        setAvailability({ room: resolvedRoom, state: 'unknown', availability: null })
        return
      }
      setAvailability({ room: resolvedRoom, state: 'ready', availability: result?.[0] ?? null })
    })
    return () => {
      active = false
    }
  }, [date, startTime, endTime, resolvedRoom, excludeSectionId])

  // Reports the resolved room even before a fetch runs (no window yet), so a
  // caller can resolve free text against the catalog without re-fetching.
  const reportedInfo = useMemo<RoomAvailabilityInfo>(() => {
    if (!resolvedRoom) return IDLE_AVAILABILITY
    if (availability.room === resolvedRoom) return availability
    return { room: resolvedRoom, state: 'idle', availability: null }
  }, [resolvedRoom, availability])

  useEffect(() => {
    onAvailabilityChangeRef.current?.(reportedInfo)
  }, [reportedInfo])

  const selectValue = value.roomId ? value.roomId : customOpen ? CUSTOM_ROOM_OPTION : ''

  const handleSelectChange = (next: string) => {
    if (next === CUSTOM_ROOM_OPTION) {
      setCustomOpen(true)
      // Keep any free text already set (e.g. the section's room) visible.
      onChange({ room: value.room?.trim() ? value.room : '' })
      return
    }
    if (!next) {
      setCustomOpen(false)
      onChange({})
      return
    }
    const room = rooms?.find((candidate) => candidate.id === next)
    setCustomOpen(false)
    onChange(room ? { roomId: room.id, room: room.code } : {})
  }

  const today = formatCampusDate()
  // Strongest evidence first: a live class outranks a future booking, then
  // chronological. Two rows are shown; the rest collapse into a +N line.
  const ordered = useMemo(() => {
    const occupants = availability.availability?.occupants ?? []
    return [...occupants].sort((left, right) =>
      left.live === right.live
        ? left.startTime < right.startTime
          ? -1
          : 1
        : left.live
          ? -1
          : 1,
    )
  }, [availability])
  // A reservation stops the booking; a class that did not reserve the room is only worth knowing about.
  const blocked = availability.state === 'ready' && Boolean(availability.availability?.blocked)
  const listed = blocked ? ordered.filter((occupant) => occupant.blocking) : ordered
  const shown = listed.slice(0, 2)
  const moreCount = Math.max(0, listed.length - shown.length)
  const isOccupied = availability.state === 'ready' && availability.availability?.status === 'occupied'

  return (
    <div className="space-y-2">
      <div className="space-y-2">
        <label htmlFor={manualMode ? `${id}-custom` : id} className="block text-sm font-medium leading-none">
          {label}
        </label>
        {manualMode ? (
          <div className="space-y-2">
            <input
              id={`${id}-custom`}
              value={value.roomId ? '' : (value.room ?? '')}
              disabled={disabled || Boolean(value.roomId)}
              maxLength={100}
              onChange={(event) => onChange({ room: event.target.value })}
              placeholder="e.g. CCIS Lab 3"
              className={SELECT_CLASS}
              required={required}
            />
            {allowCustom && rooms ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setCustomOpen(false)
                  onChange({})
                }}
                className="text-xs font-medium text-maroon underline-offset-2 hover:underline dark:text-golden"
              >
                Pick from the room catalog instead
              </button>
            ) : null}
          </div>
        ) : (
          <select
            id={id}
            value={selectValue}
            disabled={disabled}
            onChange={(event) => handleSelectChange(event.target.value)}
            className={SELECT_CLASS}
          >
            <option value="">Select a room...</option>
            {(rooms ?? []).map((room) => (
              <option key={room.id} value={room.id}>
                {roomLabel(room)}
              </option>
            ))}
            {allowCustom ? <option value={CUSTOM_ROOM_OPTION}>Other — specify manually</option> : null}
          </select>
        )}
      </div>

      {roomsError ? (
        <p role="alert" className="text-xs text-zinc-500 dark:text-zinc-400">
          {roomsError}{' '}
          <button type="button" className="font-bold underline" onClick={() => setRoomsRetry((key) => key + 1)}>
            Try again
          </button>{' '}
          — or type a room name instead.
        </p>
      ) : null}

      {hint && !manualMode ? <p className="text-xs text-zinc-500 dark:text-zinc-400">{hint}</p> : null}

      {manualMode && rooms && !customMatch && (value.room?.trim() ?? '') ? (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Not in the room catalog — no availability check (the server still verifies on save).
        </p>
      ) : null}

      {availability.state === 'loading' ? (
        <p className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400" aria-live="polite">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Checking room availability…
        </p>
      ) : null}

      {availability.state === 'unknown' ? (
        <p
          className="flex items-start gap-1.5 border border-dashed border-zinc-300 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-400"
          aria-live="polite"
        >
          <DoorClosed className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
          Availability unknown — the server will still check before saving.
        </p>
      ) : null}

      {availability.state === 'ready' ? (
        isOccupied ? (
          <div
            className={
              blocked
                ? 'bg-maroon px-3 py-2 text-xs text-white dark:bg-golden dark:text-maroon-dark'
                : 'border border-maroon/40 bg-white px-3 py-2 text-xs text-zinc-700 dark:border-golden/40 dark:bg-zinc-900 dark:text-zinc-200'
            }
            aria-live="polite"
          >
            <p className="font-bold uppercase tracking-widest">
              {blocked ? 'Reserved at this time' : 'Also used by another class, not reserved'}
            </p>
            <ul className="mt-1 space-y-0.5">
              {shown.map((occupant) => (
                <li key={`${occupant.sectionId}-${occupant.startTime}-${occupant.endTime}`}>
                  <span className="font-semibold">{occupant.subjectName}</span>
                  {' · '}
                  {occupant.sectionLabel}
                  {occupant.teacherName ? ` · ${occupant.teacherName}` : ''}
                  {' · '}
                  {formatTimeRange(occupant.startTime, occupant.endTime)}
                  {occupant.live && date === today ? (
                    <span className="ml-1 font-bold">· Live now</span>
                  ) : null}
                </li>
              ))}
              {moreCount > 0 ? <li>+{moreCount} more booking{moreCount !== 1 ? 's' : ''}</li> : null}
            </ul>
            <p className="mt-1">{blocked ? 'Pick another room or time.' : 'You can still book it.'}</p>
          </div>
        ) : (
          <p
            className="border border-golden bg-golden/10 px-3 py-2 text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden"
            aria-live="polite"
          >
            Available
          </p>
        )
      ) : null}
    </div>
  )
}
