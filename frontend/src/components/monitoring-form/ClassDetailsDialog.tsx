'use client'

import { useEffect, useState } from 'react'
import { MONITORING_FORM_LIMITS, type ClassDetailsView } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { EMPTY_MEETING, MeetingFields, meetingLinkIssue, type MeetingValue } from '@/components/sessions/MeetingFields'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const AREA_CLASSES =
  'w-full rounded-none border border-zinc-300 bg-white p-2 text-base sm:text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100'

/** What the professor writes about one class, printed on its monitoring form. Attendance is not touched. */
export function ClassDetailsDialog({
  sessionId,
  label,
  onClose,
  onSaved,
}: {
  sessionId: string
  /** Shown under the title, for example the date and time. */
  label: string
  onClose: () => void
  onSaved?: (view: ClassDetailsView) => void
}) {
  const [view, setView] = useState<ClassDetailsView | null>(null)
  const [meeting, setMeeting] = useState<MeetingValue>(EMPTY_MEETING)
  const [heldOnline, setHeldOnline] = useState(false)
  const [activities, setActivities] = useState('')
  const [strategy, setStrategy] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    api
      .getClassDetails(sessionId)
      .then((loaded) => {
        if (!active) return
        setView(loaded)
        setMeeting({
          meetingLink: loaded.details.meetingLink ?? '',
          onlinePlatform: loaded.details.onlinePlatform ?? '',
        })
        setHeldOnline(Boolean(loaded.details.heldOnline))
        setActivities(loaded.details.activities ?? '')
        setStrategy(loaded.details.teachingStrategy ?? '')
      })
      .catch((error: unknown) => {
        if (active) setFailure(describeMutationError(error, 'The class details could not be loaded.'))
      })
    return () => {
      active = false
    }
  }, [sessionId])

  const onlineClass = view?.mode === 'online'
  // A face-to-face record may be relabelled only when no student checked in, or when it already was.
  const canMarkHeldOnline = !onlineClass && Boolean(view?.canMarkHeldOnline || view?.details.heldOnline)
  const online = onlineClass || heldOnline
  const linkProblem = online ? meetingLinkIssue(meeting.meetingLink) : null
  const usualLink = onlineClass ? view?.sectionDefaults.meetingLink : null

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!view?.canEdit || saving || linkProblem) return
    setSaving(true)
    setFailure(null)
    try {
      const saved = await api.saveClassDetails(sessionId, {
        // A face-to-face class has no meeting to send.
        ...(online ? { onlinePlatform: meeting.onlinePlatform, meetingLink: meeting.meetingLink } : {}),
        ...(canMarkHeldOnline ? { heldOnline } : {}),
        activities,
        teachingStrategy: strategy,
      })
      onSaved?.(saved)
      onClose()
    } catch (error) {
      setFailure(describeMutationError(error, 'The class details could not be saved.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto rounded-none">
        <DialogHeader>
          <DialogTitle>Class details</DialogTitle>
          <DialogDescription>{label}. Printed on this class’s monitoring form.</DialogDescription>
        </DialogHeader>
        {!view && !failure ? (
          <p className="py-6 text-center text-sm text-zinc-500" role="status">
            Loading…
          </p>
        ) : null}
        {view ? (
          <form onSubmit={save} className="mt-4 space-y-4" noValidate>
            <div className="space-y-3 border border-zinc-200 p-3 dark:border-zinc-700">
              <p className="text-xs font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                {online ? 'Online class' : 'Face to face class'}
              </p>
              {canMarkHeldOnline ? (
                <label htmlFor="class-held-online" className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                  <input
                    id="class-held-online"
                    type="checkbox"
                    checked={heldOnline}
                    disabled={!view.canEdit}
                    onChange={(event) => setHeldOnline(event.target.checked)}
                    className="accent-maroon mt-0.5 h-4 w-4 shrink-0"
                  />
                  <span>
                    <span className="font-semibold">Held online</span>
                    <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                      Turn on if this class was recorded as face to face but really met online, for example an
                      imported class.
                    </span>
                  </span>
                </label>
              ) : null}
              {online ? (
                <MeetingFields
                  idPrefix="class-meeting"
                  value={meeting}
                  onChange={setMeeting}
                  hint={
                    usualLink
                      ? `Left empty, the form uses this section’s saved link: ${usualLink}`
                      : onlineClass
                        ? 'Enrolled students get a Join class button for this link.'
                        : undefined
                  }
                />
              ) : (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Platform and meeting link print as N/A.
                </p>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="class-activities">Activities</Label>
              <textarea
                id="class-activities"
                rows={3}
                className={AREA_CLASSES}
                value={activities}
                maxLength={MONITORING_FORM_LIMITS.activities}
                placeholder={'One per line, e.g.\nDiscussion of lesson\nGroup reporting'}
                onChange={(event) => setActivities(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="class-strategy">Teaching strategy used</Label>
              <textarea
                id="class-strategy"
                rows={2}
                className={AREA_CLASSES}
                value={strategy}
                maxLength={MONITORING_FORM_LIMITS.teachingStrategy}
                placeholder="e.g. Lecture-discussion method"
                onChange={(event) => setStrategy(event.target.value)}
              />
            </div>
            {failure ? (
              <p role="alert" className="border-l-4 border-red-600 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {failure}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" className="rounded-none" disabled={saving} onClick={onClose}>
                {view.canEdit ? 'Cancel' : 'Close'}
              </Button>
              {view.canEdit ? (
                <Button type="submit" className="rounded-none" disabled={saving || Boolean(linkProblem)}>
                  {saving ? 'Saving…' : 'Save details'}
                </Button>
              ) : null}
            </div>
          </form>
        ) : failure ? (
          <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">
            {failure}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
