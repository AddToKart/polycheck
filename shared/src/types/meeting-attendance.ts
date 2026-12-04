/**
 * Meeting attendance from Google Meet and Microsoft Teams: who joined an online class and when, read from the
 * platform's attendance file (uploaded by the professor) or fetched through the professor's connected account.
 *
 * It is a report beside the class, never a mark: PolyCheck attendance still comes only from the class's QR
 * checkpoints. Mirrored in `polycheck_mobile/lib/src/core/api/meeting_attendance_api.dart`.
 */

export type MeetingProvider = 'google_meet' | 'microsoft_teams'
export type MeetingReportProvider = MeetingProvider | 'other'
export type MeetingReportSource = 'upload' | 'connected'

export const MEETING_PROVIDER_LABELS: Record<MeetingReportProvider, string> = {
  google_meet: 'Google Meet',
  microsoft_teams: 'Microsoft Teams',
  other: 'Meeting file',
}

/** One join-to-leave stretch in the meeting. */
export interface MeetingInterval {
  joinedAt: string
  leftAt: string | null
}

/** One person in the meeting, matched to the class list where possible. */
export interface MeetingParticipant {
  /** As the platform showed it. */
  displayName: string
  email: string | null
  /** The enrolled student this person is, when PolyCheck could tell. */
  studentId: string | null
  studentName: string | null
  studentNumber: string | null
  /** How the match was made; `none` for guests and people PolyCheck could not place. */
  matchedBy: 'email' | 'name' | 'none'
  firstJoin: string | null
  lastLeave: string | null
  /** Time in the meeting, in whole minutes. */
  minutes: number
  /** How many times they joined (rejoins after a dropped connection count too). */
  joins: number
  intervals: MeetingInterval[]
  role?: string | null
}

export interface MeetingAttendanceReport {
  id: string
  sessionId: string
  provider: MeetingReportProvider
  source: MeetingReportSource
  fileName: string | null
  meetingTitle: string | null
  meetingStart: string | null
  meetingEnd: string | null
  participants: MeetingParticipant[]
  /** Enrolled students nobody matched in the meeting. */
  notInMeeting: Array<{ studentId: string; fullName: string; studentNumber: string | null }>
  createdAt: string
  createdByName: string | null
}

export interface MeetingUploadInput {
  fileName: string
  /** The file's text. Teams saves UTF-16; the client decodes it before sending. */
  content: string
}

export interface MeetingConnectionStatus {
  provider: MeetingProvider
  /** The server has the app keys for this platform. Without them nothing can be connected. */
  available: boolean
  connected: boolean
  accountEmail: string | null
  connectedAt: string | null
}

/** Which platform a meeting link belongs to, or null for any other link. */
export function meetingProviderOfLink(link: string | null | undefined): MeetingProvider | null {
  const value = (link ?? '').trim().toLowerCase()
  if (!value) return null
  if (/(^|\/\/|\.)meet\.google\.com\//.test(value)) return 'google_meet'
  if (/(^|\/\/|\.)teams\.(microsoft|live)\.com\//.test(value)) return 'microsoft_teams'
  return null
}

/** The Meet code in a link such as https://meet.google.com/abc-defg-hij, or null. */
export function googleMeetCodeOf(link: string | null | undefined): string | null {
  const match = /meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})\b/i.exec(link ?? '')
  return match ? match[1].toLowerCase() : null
}
