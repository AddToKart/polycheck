import type { RoomBooking, RoomLiveStatus } from '@polycheck/shared'
import type { Prisma } from '../prisma/client'

/**
 * Rooms are monitored, not reserved. A class is **scheduled** in a room for its listed time, and it
 * **occupies** the room once it has been started, until its scheduled end. Closing attendance does not
 * change this: a three-hour class keeps its room after its QR closes. Nothing is held: another class may be
 * saved in the same room after the professor confirms, and that is audited.
 */

export const BOOKING_SELECT = {
  id: true,
  roomId: true,
  room: true,
  date: true,
  startTime: true,
  endTime: true,
  isActive: true,
  autoEndAt: true,
  startQrGeneratedAt: true,
  hostStartedAt: true,
  roomReserved: true,
  roomReleasedAt: true,
  sectionId: true,
  section: {
    select: {
      section: true,
      course: true,
      teacher: { select: { fullName: true } },
      subject: { select: { name: true } },
    },
  },
} satisfies Prisma.SessionSelect

export type BookingRow = Prisma.SessionGetPayload<{ select: typeof BOOKING_SELECT }>

/** Opening attendance leaves at least one of these behind, even after it closes. */
export function hasStarted(row: {
  isActive?: boolean | null
  autoEndAt?: Date | null
  startQrGeneratedAt?: Date | null
  hostStartedAt?: Date | null
}): boolean {
  return Boolean(row.isActive || row.autoEndAt || row.startQrGeneratedAt || row.hostStartedAt)
}

export function timesOverlap(
  left: { startTime: string; endTime: string },
  right: { startTime: string; endTime: string },
): boolean {
  // Back-to-back classes (one ends as the next starts) do not overlap.
  return left.startTime < right.endTime && right.startTime < left.endTime
}

export function sectionLabelOf(section: { section: string; course: string | null }): string {
  return section.course ? `${section.course} ${section.section}` : section.section
}

export function presentBooking(row: BookingRow): RoomBooking {
  return {
    sessionId: row.id,
    sectionId: row.sectionId,
    date: row.date,
    startTime: row.startTime,
    endTime: row.endTime,
    subjectName: row.section.subject.name,
    sectionLabel: sectionLabelOf(row.section),
    teacherName: row.section.teacher.fullName,
    // Older apps still read these two; rooms are no longer reserved or released.
    reserved: false,
    started: hasStarted(row),
    live: Boolean(row.isActive),
    released: false,
  }
}

/**
 * What one room is doing at `time` today. `rows` are that room's face-to-face classes for the day.
 *
 * `occupied`: a class that has started is using it. `reserved` (the wire name stayed; screens say
 * "Scheduled"): a class is listed now but has not started. A class started early counts from the moment its
 * attendance is open; one that was only tried early and closed again does not.
 */
export function roomStatusAt(
  rows: readonly BookingRow[],
  time: string,
): { status: Exclude<RoomLiveStatus, 'inactive'>; current: RoomBooking | null; next: RoomBooking | null } {
  const open = rows
    .filter((row) => time < row.endTime)
    .sort((left, right) => left.startTime.localeCompare(right.startTime))
  const occupying = open.find((row) => hasStarted(row) && (time >= row.startTime || row.isActive))
  const holding = occupying ? undefined : open.find((row) => time >= row.startTime)
  const current = occupying ?? holding
  const next = open.find((row) => row.id !== current?.id && row.startTime > time)
  return {
    status: occupying ? 'occupied' : holding ? 'reserved' : 'available',
    current: current ? presentBooking(current) : null,
    next: next ? presentBooking(next) : null,
  }
}

/** Bookings of one room are checked and written one request at a time, until the transaction ends. */
export async function lockRoom(tx: Pick<Prisma.TransactionClient, '$executeRaw'>, roomId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`room-booking:${roomId}`})::bigint)`
}
