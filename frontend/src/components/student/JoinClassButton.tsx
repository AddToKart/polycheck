'use client'

import { Video } from 'lucide-react'
import { joinableMeetingLink, type Session } from '@polycheck/shared'
import { Button } from '@/components/ui/button'

/** Opens an online class's meeting. Shown only while there is a link and the class is not over. */
export function JoinClassButton({ session, className }: { session: Session; className?: string }) {
  const link = joinableMeetingLink(session)
  if (!link) return null
  return (
    <Button asChild size="sm" className={`min-h-11 rounded-none sm:min-h-9 ${className ?? ''}`}>
      <a
        href={link}
        target="_blank"
        rel="noopener noreferrer"
        // Inside a row that opens the class page, only the meeting should open.
        onClick={(event) => event.stopPropagation()}
        aria-label={`Join class${session.onlinePlatform ? ` on ${session.onlinePlatform}` : ''} (opens in a new tab)`}
      >
        <Video className="h-3.5 w-3.5" aria-hidden="true" /> Join class
      </a>
    </Button>
  )
}
