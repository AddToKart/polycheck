'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { FileDown, Loader2 } from 'lucide-react'
import { PHOTO_REPORT_SESSION_LIMIT, type PhotoSession } from '@polycheck/shared'
import { formatTimeRange } from '@polycheck/shared/utils'
import { api } from '@/lib/api-client'
import { downloadPhotoReport } from '@/lib/download'
import { describeMutationError } from '@/lib/run-mutation'
import { useNotifications } from '@/lib/notifications'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { StatusTabs } from '@/components/list/ListParts'
import { DateTile, RowsSkeleton } from '@/components/visual/visual'

type Kind = '' | 'room' | 'online'

const photosOf = (count: number) => `${count} photo${count === 1 ? '' : 's'}`
const classesOf = (count: number) => `${count} class${count === 1 ? '' : 'es'}`

/**
 * Chooses which classes go into the photo PDF, one tick per class. A face-to-face class holds its
 * class photos; an online class holds its proof of meeting.
 */
export function PhotoSessionsDialog({
  sectionId,
  label,
  onClose,
}: {
  sectionId: string
  /** Used in the file name, for example the section name. */
  label: string
  onClose: () => void
}) {
  const { addNotification } = useNotifications()
  const [sessions, setSessions] = useState<PhotoSession[] | null>(null)
  const [kind, setKind] = useState<Kind>('')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setError(null)
    api
      .getPhotoSessions(sectionId)
      .then((result) => {
        if (active) setSessions(result)
      })
      .catch((cause: unknown) => {
        if (active) setError(describeMutationError(cause, 'The classes could not be loaded.'))
      })
    return () => {
      active = false
    }
  }, [sectionId, attempt])

  const shown = useMemo(
    () => (sessions ?? []).filter((session) => !kind || session.online === (kind === 'online')),
    [sessions, kind],
  )
  const pickable = shown.filter((session) => session.photoCount > 0)
  const picked = (sessions ?? []).filter((session) => chosen.has(session.sessionId))
  const photos = picked.reduce((total, session) => total + session.photoCount, 0)
  const allShownPicked = pickable.length > 0 && pickable.every((session) => chosen.has(session.sessionId))

  const toggle = (id: string) =>
    setChosen((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const toggleAllShown = () =>
    setChosen((current) => {
      const next = new Set(current)
      for (const session of pickable) {
        if (allShownPicked) next.delete(session.sessionId)
        else next.add(session.sessionId)
      }
      return next
    })

  const download = async () => {
    if (!picked.length || busy) return
    setBusy(true)
    setError(null)
    try {
      await downloadPhotoReport({ sectionId }, label, { sessionIds: picked.map((session) => session.sessionId) })
      addNotification('success', 'Photo PDF downloaded', `${classesOf(picked.length)}, ${photosOf(photos)}.`)
      onClose()
    } catch (cause) {
      setError(describeMutationError(cause, 'The PDF could not be made.'))
    } finally {
      setBusy(false)
    }
  }

  const count = (online: boolean) => sessions?.filter((session) => session.online === online).length

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col rounded-none sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Choose classes for the photo PDF</DialogTitle>
          <DialogDescription>
            Face-to-face classes hold class photos. Online classes hold the proof of the meeting, with its platform and
            link.
          </DialogDescription>
        </DialogHeader>

        <StatusTabs
          label="Class type"
          value={kind}
          onChange={(value) => setKind(value as Kind)}
          tabs={[
            { value: '', label: 'All', count: sessions?.length },
            { value: 'room', label: 'Face to face', count: count(false) },
            { value: 'online', label: 'Online', count: count(true) },
          ]}
        />

        <div className="min-h-0 flex-1 overflow-y-auto border border-zinc-200 dark:border-zinc-800">
          {sessions === null ? (
            error ? (
              <div className="p-6 text-center">
                <Button variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>
                  Try again
                </Button>
              </div>
            ) : (
              <div role="status">
                <span className="sr-only">Loading classes</span>
                <RowsSkeleton rows={4} />
              </div>
            )
          ) : shown.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
              {sessions.length === 0 ? 'No classes have been held yet.' : 'No class of this type has been held.'}
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {shown.map((session) => {
                const empty = session.photoCount === 0
                const name = `${session.date} ${formatTimeRange(session.startTime, session.endTime)}`
                return (
                  <li key={session.sessionId} className="lift-row flex items-center gap-3 px-3 py-2.5">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-maroon"
                      aria-label={`Include ${name}`}
                      disabled={empty}
                      checked={chosen.has(session.sessionId)}
                      onChange={() => toggle(session.sessionId)}
                    />
                    <DateTile date={session.date} />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground">
                          {formatTimeRange(session.startTime, session.endTime)}
                        </p>
                        <p className="break-words text-xs text-zinc-500 dark:text-zinc-400">
                          {session.online
                            ? `Online · ${session.platform ?? 'No platform yet'}`
                            : `Face to face${session.room ? ` · ${session.room}` : ''}`}
                        </p>
                      </div>
                      {empty ? (
                        <Link
                          href={`/faculty/sessions/${session.sessionId}#proof`}
                          className="shrink-0 self-start text-xs font-semibold text-maroon underline underline-offset-2 sm:self-auto dark:text-golden"
                        >
                          {session.online ? 'Add proof' : 'Add a photo'}
                        </Link>
                      ) : (
                        <span className="shrink-0 self-start bg-maroon/[0.07] px-2 py-0.5 text-xs font-bold text-maroon sm:self-auto dark:bg-golden/10 dark:text-golden">
                          {photosOf(session.photoCount)}
                        </span>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {error ? (
          <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-300">
            {error}
          </p>
        ) : null}
        {picked.length > PHOTO_REPORT_SESSION_LIMIT ? (
          <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-300">
            One PDF holds up to {PHOTO_REPORT_SESSION_LIMIT} classes.
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" disabled={!pickable.length} onClick={toggleAllShown}>
            {allShownPicked ? 'Clear these' : 'Select all with photos'}
          </Button>
          <Button
            disabled={!picked.length || picked.length > PHOTO_REPORT_SESSION_LIMIT || busy}
            onClick={() => void download()}
          >
            {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <FileDown />}
            {picked.length ? `Download ${classesOf(picked.length)} (${photosOf(photos)})` : 'Choose at least one class'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
