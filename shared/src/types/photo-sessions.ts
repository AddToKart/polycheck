/** One class a professor can include in the photo PDF. */
export interface PhotoSession {
  sessionId: string
  /** `YYYY-MM-DD`. */
  date: string
  startTime: string
  endTime: string
  /** An online class, whose photos are its proof of meeting. */
  online: boolean
  room: string | null
  /** Online classes only. */
  platform: string | null
  meetingLink: string | null
  photoCount: number
}

/** The most classes one photo PDF can be asked to hold by name. */
export const PHOTO_REPORT_SESSION_LIMIT = 100
