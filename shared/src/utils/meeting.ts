/** Online class meetings. Mirrored in `polycheck_mobile/lib/src/core/utils/meeting.dart`. */

const PLATFORMS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['Microsoft Teams', ['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft']],
  ['Google Meet', ['meet.google.com']],
  ['Zoom', ['zoom.us', 'zoom.com']],
  ['Webex', ['webex.com']],
  ['Google Classroom', ['classroom.google.com']],
  ['Discord', ['discord.gg', 'discord.com']],
  ['Messenger', ['messenger.com', 'm.me']],
]

/** The platform a meeting link belongs to, or `null` when it is not one we recognise. */
export function platformFromLink(link: string): string | null {
  let host: string
  try {
    host = new URL(link.trim()).hostname.toLowerCase()
  } catch {
    return null
  }
  // A whole host or a subdomain of it, so "evilzoom.us" is not Zoom.
  const found = PLATFORMS.find(([, hosts]) => hosts.some((known) => host === known || host.endsWith(`.${known}`)))
  return found ? found[0] : null
}

const CAMPUS_OFFSET_MS = 8 * 60 * 60 * 1000

/** The campus date (`YYYY-MM-DD`) and time (`HH:mm`) of an instant. */
export function campusDateAndTime(now: Date = new Date()): { date: string; time: string } {
  const campus = new Date(now.getTime() + CAMPUS_OFFSET_MS).toISOString()
  return { date: campus.slice(0, 10), time: campus.slice(11, 16) }
}

/** Whether a class's scheduled time is still ahead of or around us. */
export function isClassTimeOver(session: { date: string; endTime: string }, now: Date = new Date()): boolean {
  const campus = campusDateAndTime(now)
  return session.date < campus.date || (session.date === campus.date && session.endTime <= campus.time)
}

/** The link a student can join with: an online class that has one and is not over. */
export function joinableMeetingLink(
  session: { mode?: string; meetingLink?: string | null; date: string; endTime: string; isActive?: boolean },
  now: Date = new Date(),
): string | null {
  const link = session.meetingLink
  if (session.mode !== 'online' || !link || !/^https?:\/\//i.test(link)) return null
  return session.isActive || !isClassTimeOver(session, now) ? link : null
}
