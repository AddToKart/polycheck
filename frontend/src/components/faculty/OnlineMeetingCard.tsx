'use client'

import { Video } from 'lucide-react'
import type { Session } from '@polycheck/shared'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

/** The meeting of an online class. It can be added or changed at any time, also before class. */
export function OnlineMeetingCard({ session, onEdit }: { session: Session; onEdit: () => void }) {
  const link = session.meetingLink
  return (
    <Card className="dark:border-golden/15 dark:bg-surface-dark">
      <CardContent className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <Video className="mt-0.5 h-5 w-5 shrink-0 text-maroon dark:text-golden" />
            <div className="min-w-0">
              <h2 className="text-base font-bold dark:text-white">Online meeting</h2>
              {link ? (
                <>
                  <p className="mt-1 text-sm dark:text-zinc-200">{session.onlinePlatform ?? 'Platform not named'}</p>
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block break-all text-sm text-maroon underline underline-offset-2 dark:text-golden"
                  >
                    {link}
                  </a>
                </>
              ) : (
                <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                  No meeting link yet. Add it so enrolled students get a Join class button and the monitoring form
                  can print it.
                </p>
              )}
            </div>
          </div>
          <Button variant={link ? 'outline' : 'default'} size="sm" className="shrink-0" onClick={onEdit}>
            {link ? 'Change meeting' : 'Add meeting link'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
