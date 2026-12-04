'use client'

import { useEffect, useState } from 'react'
import { Video } from 'lucide-react'
import { MEETING_PROVIDER_LABELS, formatTimeOfDay, type MeetingAttendanceReport } from '@polycheck/shared'
import { api } from '@/lib/api-client'

/**
 * One line in a dispute review: what the class's latest Google Meet or Teams report says about this student.
 * Shows nothing when the class has no meeting report (face-to-face classes, or none was added).
 */
export function MeetingTimeForRecord({ sessionId, studentId }: { sessionId: string; studentId: string }) {
  const [report, setReport] = useState<MeetingAttendanceReport | null>(null)

  useEffect(() => {
    let alive = true
    setReport(null)
    Promise.resolve()
      .then(() => api.getMeetingReports(sessionId))
      .then((reports) => {
        if (alive) setReport(reports[0] ?? null)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [sessionId])

  if (!report) return null
  const person = report.participants.find((participant) => participant.studentId === studentId)
  const name = MEETING_PROVIDER_LABELS[report.provider]
  return (
    <p
      data-testid="dispute-meeting-time"
      className="mb-4 flex items-start gap-2 border border-zinc-200 px-3 py-2 text-sm dark:border-golden/15"
    >
      <Video className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" aria-hidden="true" />
      {person ? (
        <span>
          <strong>In the {name} meeting</strong>{' '}
          {person.firstJoin ? formatTimeOfDay(person.firstJoin) : '?'}–{person.lastLeave ? formatTimeOfDay(person.lastLeave) : '?'} ·{' '}
          {person.minutes} min{person.joins > 1 ? ` · joined ${person.joins} times` : ''}
        </span>
      ) : (
        <span>
          <strong>Not found in the {name} meeting report.</strong> They may have joined under another name; check the
          report on the class page.
        </span>
      )}
    </p>
  )
}
