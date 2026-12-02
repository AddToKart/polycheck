export type SessionMode = 'in_person' | 'online'

export type CheckpointType = 'start' | 'end'

export interface GeofenceConfig {
  latitude: number
  longitude: number
  radiusMeters: number
}

export interface Session {
  id: string
  sectionId: string
  subjectName: string
  date: string
  startTime: string
  endTime: string
  room?: string
  /** Catalog room link; `room` stays the display snapshot. */
  roomId?: string
  /** @deprecated Rooms are no longer reserved. Older rows may still carry it; it changes nothing. */
  roomReserved?: boolean
  /** @deprecated Rooms are no longer released. Older rows may still carry it; it changes nothing. */
  roomReleasedAt?: string | null
  /** Online classes only (or a past class marked as held online). */
  onlinePlatform?: string | null
  meetingLink?: string | null
  /** A class recorded as face to face that was really held online; changes only what the forms print. */
  heldOnline?: boolean
  mode: SessionMode
  qrValidityMinutes: number
  gracePeriodMinutes: number
  geofence?: GeofenceConfig
  isActive: boolean
  endedAt?: string
  qrToken?: string
  qrTokenExpiresAt?: string
  qrGeneratedAt?: string
  startQrValiditySeconds?: number
  startGraceMinutes?: number
  endQrValiditySeconds?: number
  endGraceMinutes?: number
  startQrToken?: string
  startTokenExpiresAt?: string
  startQrGeneratedAt?: string
  endQrToken?: string
  endTokenExpiresAt?: string
  endQrGeneratedAt?: string
  pinRequired?: boolean
  autoEndAt?: string
  teacherId: string
  teacherPublicKey?: string
  /** Public key for QR codes authorized by the attendance API. */
  qrIssuerPublicKey?: string
  /** The section president who created this session and may run it. */
  hostStudentId?: string
  /**
   * The key that signs QR codes if the president starts this session. Sent
   * ahead of time so offline-prepared phones can check those codes.
   */
  hostPublicKey?: string
  hostStartedAt?: string
  createdAt: string
  isRescheduled?: boolean
  rescheduledFromDate?: string
  originalScheduleTime?: string
  originalRoom?: string
}

export interface QRTokenPayload {
  version: 1
  sessionId: string
  sectionId: string
  issuedAt: number
  validityMinutes: number
  gracePeriodMinutes: number
  teacherId: string
  teacherName: string
  mode: SessionMode
  checkpoint?: CheckpointType
  pinRequired: boolean
  pinHash?: string
  validitySeconds?: number
  /**
   * The professor allowed students to type or upload this class's QR code instead of scanning it live.
   * Signed into the code, so it cannot be changed after the fact. Face-to-face classes only; absent = no.
   */
  allowCodeEntry?: boolean
}

// ── F1/F2 (WF-LD3/LD4): realtime event names + session finale contracts ──

/** Broadcast when a scan is denied in person with coordinates (geofence radar). */
export const ATTENDANCE_ANOMALY_EVENT = 'attendance:anomaly'

/** Broadcast by `end()` and the auto-end cron once attendance resolves. */
export const SESSION_FINALE_EVENT = 'session:finale'

/** Projector kiosk presence handshake (session-scoped staff views). */
export const KIOSK_JOIN_EVENT = 'kiosk:join'
export const KIOSK_JOINED_EVENT = 'kiosk:joined'
export const KIOSK_LEAVE_EVENT = 'kiosk:leave'

export const FINALE_COUNT_STATUSES = [
  'present',
  'late',
  'absent',
  'excused',
  'incomplete',
  'disputed',
  'pending',
] as const

export type FinaleCountStatus = (typeof FINALE_COUNT_STATUSES)[number]

export interface SessionFinaleSummary {
  sessionId: string
  /** Server commit instant — lets clients dedupe repeated broadcasts. */
  endedAt: string
  counts: Record<FinaleCountStatus, number>
  /** Roster size of the section (enrollment count) when known. */
  capacity: number
}
