'use client'

import { useEffect, useState } from 'react'
import { MONITORING_FORM_LIMITS, isWebLink, type ClassDetailsView } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
  const [platform, setPlatform] = useState('')
  const [link, setLink] = useState('')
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
        setPlatform(loaded.details.onlinePlatform ?? '')
        setLink(loaded.details.meetingLink ?? '')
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

  const online = view?.mode === 'online'
  const linkProblem = link.trim() && !isWebLink(link.trim()) ? 'Paste the whole link, starting with https://' : null

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!view?.canEdit || saving || linkProblem) return
    setSaving(true)
    setFailure(null)
    try {
      const saved = await api.saveClassDetails(sessionId, {
        onlinePlatform: platform,
        meetingLink: link,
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
            <div className="space-y-1">
              <Label htmlFor="class-platform">Online platform</Label>
              <Input
                id="class-platform"
                value={platform}
                maxLength={MONITORING_FORM_LIMITS.platform}
                placeholder={(online && view.sectionDefaults.onlinePlatform) || 'e.g. Microsoft Teams'}
                onChange={(event) => setPlatform(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="class-link">Meeting link</Label>
              <Input
                id="class-link"
                type="url"
                inputMode="url"
                value={link}
                maxLength={MONITORING_FORM_LIMITS.meetingLink}
                placeholder={(online && view.sectionDefaults.meetingLink) || 'https://…'}
                aria-invalid={Boolean(linkProblem)}
                onChange={(event) => setLink(event.target.value)}
              />
              {linkProblem ? <p className="text-xs text-red-600 dark:text-red-400">{linkProblem}</p> : null}
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {online
                  ? 'Leave both empty to use this section’s usual meeting.'
                  : 'This class was face to face. Fill these only if it was actually held online; empty prints as N/A.'}
              </p>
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
