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
  /** @deprecated Rooms are no longer reserved; always false. */
  reserved?: boolean
  /** Another class is already listed here, so the professor is asked to confirm before sharing the room. */
  blocking?: boolean
}

export type RoomAvailabilityStatus = 'available' | 'occupied'

export interface RoomAvailabilityResult {
  roomId: string
  code: string
  name?: string
  /** `occupied` means another class is listed in the room then. The room can still be used after confirming. */
  status: RoomAvailabilityStatus
  /** Another class is listed in part of this time, so the professor is asked to confirm. */
  blocked?: boolean
  /** Present when occupied; ordered by start time. */
  occupants?: RoomOccupant[]
}

/**
 * What a room is doing right now:
 * - `occupied`: a class that has started is using it, until its scheduled end;
 * - `reserved` (the wire name stayed; screens say "Scheduled"): a class is listed now but has not started;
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
  /** @deprecated Rooms are no longer reserved; always false. */
  reserved: boolean
  /** The class was started. */
  started: boolean
  /** Its attendance is open right now. */
  live: boolean
  /** @deprecated Rooms are no longer released; always false. */
  released: boolean
}

export interface RoomStatusEntry {
  roomId: string
  status: RoomLiveStatus
  /** The class using or holding the room now. */
  current: RoomBooking | null
  /** The next class listed in the room later today. */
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

/** One side of a room swap: a face-to-face class, the room it is in, and who teaches it. */
export interface RoomSwapSide {
  sessionId: string
  subjectName: string
  sectionLabel: string
  teacherName: string
  date: string
  startTime: string
  endTime: string
  roomId: string
  room: string
}

/** A class another professor holds in a different room at an overlapping time: a swap can be asked of them. */
export type RoomSwapCandidate = RoomSwapSide

export type RoomSwapStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'

/** A professor's request to exchange the rooms of two classes. Nothing changes until it is accepted. */
export interface RoomSwapRequest {
  id: string
  status: RoomSwapStatus
  /** `outgoing`: I asked. `incoming`: someone asked me. */
  direction: 'incoming' | 'outgoing'
  /** My own class (the one that would change room). */
  mine: RoomSwapSide
  /** The other professor's class. */
  theirs: RoomSwapSide
  /** After this the request lapses by itself. */
  expiresAt: string
  createdAt: string
  respondedAt?: string
}
