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
  /** The class reserved the room. */
  reserved?: boolean
  /** Another professor's reservation: this time cannot be booked. */
  blocking?: boolean
}

export type RoomAvailabilityStatus = 'available' | 'occupied'

export interface RoomAvailabilityResult {
  roomId: string
  code: string
  name?: string
  /** `occupied` means another class uses the room then; see `blocked` for whether it can still be booked. */
  status: RoomAvailabilityStatus
  /** Another professor reserved part of this time. */
  blocked?: boolean
  /** Present when occupied; ordered by start time. */
  occupants?: RoomOccupant[]
}

/**
 * What a room is doing right now:
 * - `occupied`: a class that has started is using it, until its scheduled end;
 * - `reserved`: it is booked for this time but the class has not started;
 * - `available`: neither;
 * - `inactive`: the administrator switched the room off.
 */
export type RoomLiveStatus = 'available' | 'reserved' | 'occupied' | 'inactive'

/** One class's use of a room on one day. */
export interface RoomBooking {
  sessionId: string
  sectionId: string
  date: string
  startTime: string
  endTime: string
  subjectName: string
  sectionLabel: string
  teacherName: string
  reserved: boolean
  /** The class was started. */
  started: boolean
  /** Its attendance is open right now. */
  live: boolean
  /** The professor released the room, or an administrator cancelled the reservation. */
  released: boolean
}

export interface RoomStatusEntry {
  roomId: string
  status: RoomLiveStatus
  /** The class using or holding the room now. */
  current: RoomBooking | null
  /** The next reservation later today. */
  next: RoomBooking | null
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
