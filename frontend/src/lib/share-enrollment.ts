/**
 * Copying or sharing a section's enrollment code (to a Messenger group chat, SMS or email). Mirrored in the app by
 * `enrollmentShareText` in `section_detail_screen.dart`.
 */
import { formatDisplayDate } from '@polycheck/shared/utils'

export function enrollmentShareText(details: {
  subjectName?: string
  sectionLabel: string
  code: string
  expiry?: string | null
}): string {
  const lines = [
    `Join ${details.subjectName?.trim() || 'our class'} (${details.sectionLabel}) in PolyCheck.`,
    `Open PolyCheck, tap Enroll, and type this code: ${details.code}`,
  ]
  if (details.expiry) lines.push(`The code works until ${formatDisplayDate(details.expiry)}.`)
  return lines.join('\n')
}

export type EnrollmentShareOutcome = 'shared' | 'cancelled' | 'copied'

/** The phone's share menu when there is one (Messenger is listed), otherwise the text is copied. */
export async function shareEnrollment(text: string): Promise<EnrollmentShareOutcome> {
  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({ title: 'PolyCheck enrollment code', text })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
    }
  }
  await navigator.clipboard.writeText(text)
  return 'copied'
}
