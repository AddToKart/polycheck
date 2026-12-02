import type { RoomBooking, RoomLiveStatus, RoomStatusEntry } from '@polycheck/shared'
import { formatTime } from '@/lib/calendar-utils'

export const ROOM_STATUS_LABELS: Record<RoomLiveStatus, string> = {
  available: 'Available',
  reserved: 'Scheduled',
  occupied: 'Occupied',
  inactive: 'Inactive',
}

export const ROOM_STATUS_STYLES: Record<RoomLiveStatus, string> = {
  available: 'border border-maroon/30 text-maroon dark:border-golden/40 dark:text-golden',
  reserved: 'bg-golden text-maroon-dark',
  occupied: 'bg-maroon text-white dark:bg-golden/90 dark:text-maroon-dark dark:ring-1 dark:ring-golden',
  inactive: 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
}

export const bookingTime = (booking: Pick<RoomBooking, 'startTime' | 'endTime'>) =>
  `${formatTime(booking.startTime)} – ${formatTime(booking.endTime)}`

export const bookingWho = (booking: RoomBooking) =>
  `${booking.teacherName} · ${booking.subjectName} · ${booking.sectionLabel}`

/** One line saying why the room has its status. */
export function roomStatusDetail(entry: RoomStatusEntry | undefined): string {
  if (!entry) return '—'
  if (entry.status === 'inactive') return 'Switched off by the administrator'
  if (entry.status === 'occupied' && entry.current) return `In use until ${formatTime(entry.current.endTime)}`
  if (entry.status === 'reserved' && entry.current) return `Scheduled ${bookingTime(entry.current)}, not started`
  return entry.next ? `Nothing until ${formatTime(entry.next.startTime)}` : 'Nothing else scheduled today'
}
