/**
 * Institution room catalog ("data bank" companion).
 *
 * Rooms are managed by the institution super admin; teachers pick them when
 * creating sections and sessions. `room` string columns on Section/Session
 * remain the display snapshots — `roomId` is the authoritative link used for
 * occupancy checks.
 */
export interface Room {
  id: string
  code: string
  name?: string
  building?: string
  capacity?: number
  /** Deactivated rooms disappear from pickers; history keeps the link. */
  isActive: boolean
  /** Sections using this room as their default room (admin view). */
  sectionCount?: number
  createdAt: string
  updatedAt: string
}

/** The class occupying a room for a candidate window (staff-facing, D-C). */
export interface RoomOccupant {
  startTime: string
  endTime: string
  subjectName: string
  /** Course-aware section heading (e.g. "BSIT 3-B"). */
  sectionLabel: string
  teacherName: string
  /** The occupying session is live right now. */
  live: boolean
  /** Lets the caller recognize its own section (it never conflicts with itself). */
  sectionId: string
}

export type RoomAvailabilityStatus = 'available' | 'occupied'

export interface RoomAvailabilityResult {
  roomId: string
  code: string
  name?: string
  status: RoomAvailabilityStatus
  /** Present when occupied; ordered by start time. */
  occupants?: RoomOccupant[]
}

export interface RoomAvailabilityQuery {
  /** YYYY-MM-DD. Occupancy is same-date only. */
  date: string
  startTime: string
  endTime: string
  /** Omit to check every active room. */
  roomId?: string
}

export interface RoomAvailabilityWindow {
  date: string
  startTime: string
  endTime: string
}

/** Bulk preflight result — one entry per requested window (≤40 windows). */
export interface RoomAvailabilityWindowResult {
  date: string
  startTime: string
  endTime: string
  rooms: RoomAvailabilityResult[]
}

export interface CreateRoomInput {
  code: string
  name?: string
  building?: string
  capacity?: number
}

export interface UpdateRoomInput {
  code?: string
  name?: string
  building?: string
  /** `null` clears it; an empty name or building clears those. */
  capacity?: number | null
  isActive?: boolean
}
