import { BadRequestException } from '@nestjs/common'
import { isWebLink, platformFromLink } from '@polycheck/shared'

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
