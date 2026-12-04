import { BadRequestException } from '@nestjs/common'
import { formatDisplayDate, isWebLink, platformFromLink } from '@polycheck/shared'

export interface Meeting {
  onlinePlatform: string | null
  meetingLink: string | null
}

const NO_MEETING: Meeting = { onlinePlatform: null, meetingLink: null }

/**
 * The meeting a new class is saved with. Only online classes have one. A recognised link fills in its
 * platform when the professor left it empty.
 */
export function meetingForNewClass(
  mode: string,
  input: { onlinePlatform?: string | null; meetingLink?: string | null },
): Meeting {
  const meetingLink = input.meetingLink?.trim() || null
  const typed = input.onlinePlatform?.trim() || null
  if (mode !== 'online') {
    if (meetingLink || typed) {
      throw new BadRequestException('A face-to-face class has no meeting link. Make the class online to add one.')
    }
    return NO_MEETING
  }
  if (meetingLink && !isWebLink(meetingLink)) {
    throw new BadRequestException('Paste the whole meeting link, starting with https://')
  }
  return { meetingLink, onlinePlatform: typed ?? (meetingLink ? platformFromLink(meetingLink) : null) }
}

interface OnlineClassForNotice {
  id: string
  sectionId: string
  subjectName: string
  date: string
  startTime: string
  endTime: string
  mode: string
  meetingLink: string | null
  onlinePlatform: string | null
  endedAt?: Date | null
}

interface StudentNotifier {
  notify(
    userId: string,
    input: { type: 'online_class_link'; title: string; body: string; link?: string },
  ): Promise<void>
}

interface EnrollmentReader {
  enrollment: {
    findMany(args: {
      where: { sectionId: string }
      select: { studentId: true }
      take: number
    }): Promise<Array<{ studentId: string }>>
  }
}

/**
 * Tells the section's students that an online class has its meeting link, so they join from PolyCheck instead
 * of looking for the link in a chat. `classes` are online classes of one section with a link; several classes
 * (a recurring schedule) send one notice instead of one per meeting. Best effort: never throws.
 */
export async function notifyOnlineClassLink(
  prisma: EnrollmentReader,
  notifications: StudentNotifier | undefined,
  classes: OnlineClassForNotice[],
  log: (message: string) => void,
): Promise<number> {
  const withLinks = classes.filter((item) => item.mode === 'online' && item.meetingLink && !item.endedAt)
  if (!notifications || withLinks.length === 0) return 0
  const first = [...withLinks].sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))[0]
  const platform = first.onlinePlatform ? ` on ${first.onlinePlatform}` : ''
  const notice =
    withLinks.length === 1
      ? {
          type: 'online_class_link' as const,
          title: 'Online class link ready',
          body: `${first.subjectName} on ${formatDisplayDate(first.date)}, ${first.startTime}–${first.endTime} is online${platform}. Tap Join class in PolyCheck when it starts.`,
          link: `/student/subjects/${first.sectionId}/sessions/${first.id}`,
        }
      : {
          type: 'online_class_link' as const,
          title: 'Online class links ready',
          body: `${withLinks.length} online ${first.subjectName} classes have their meeting link${platform}, starting ${formatDisplayDate(first.date)}. Tap Join class in PolyCheck when each starts.`,
          link: `/student/subjects/${first.sectionId}`,
        }
  try {
    const students = await prisma.enrollment.findMany({
      where: { sectionId: first.sectionId },
      select: { studentId: true },
      take: 1000,
    })
    await Promise.all(students.map((row) => notifications.notify(row.studentId, notice)))
    return students.length
  } catch (error) {
    log(
      `Could not send the online class link of section ${first.sectionId}: ${error instanceof Error ? error.message : 'unknown'}`,
    )
    return 0
  }
}
