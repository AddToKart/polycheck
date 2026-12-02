'use client'

import { useState } from 'react'
import type { Session } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export const CANCEL_REASON_MIN = 5
export const CANCEL_REASON_MAX = 300

interface CancelSessionDialogProps {
  session: Session
  /** Names the class, e.g. "Software Engineering, BSIT 3-1". */
  label: string
  onClose: () => void
  onCancelled: (sessionId: string) => void
}

/**
 * Cancels a class that has not started. The reason is required: it is told to the students and written to
 * the audit log the institution administrator reads.
 */
export function CancelSessionDialog({ session, label, onClose, onCancelled }: CancelSessionDialogProps) {
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const trimmed = reason.trim()
  const tooShort = trimmed.length < CANCEL_REASON_MIN

  const cancel = async () => {
    if (saving || tooShort) return
    setSaving(true)
    setFailure(null)
    try {
      await api.cancelSession(session.id, trimmed)
      onCancelled(session.id)
    } catch (cause) {
      setFailure(describeMutationError(cause, 'The class could not be cancelled.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] w-[92vw] max-w-md overflow-y-auto rounded-none" role="alertdialog">
        <DialogHeader>
          <DialogTitle>Cancel this class?</DialogTitle>
          <DialogDescription>
            {label} on {session.date}, {session.startTime}–{session.endTime}. The class is removed from the
            schedule, your students are told why, and the cancellation is recorded in the audit log where the
            administrator can see it. A class that has already started cannot be cancelled.
          </DialogDescription>
        </DialogHeader>
        <form
          className="mt-4 space-y-3"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void cancel()
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="cancel-reason">Reason</Label>
            <textarea
              id="cancel-reason"
              value={reason}
              maxLength={CANCEL_REASON_MAX}
              rows={3}
              disabled={saving}
              onChange={(event) => {
                setReason(event.target.value)
                setFailure(null)
              }}
              aria-describedby="cancel-reason-hint"
              className="w-full rounded-none border border-zinc-300 bg-transparent px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-maroon dark:border-zinc-700 dark:focus:ring-golden sm:text-sm"
            />
            <p id="cancel-reason-hint" className="flex justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>{tooShort ? `At least ${CANCEL_REASON_MIN} characters.` : 'Students will see this.'}</span>
              <span>
                {trimmed.length}/{CANCEL_REASON_MAX}
              </span>
            </p>
          </div>
          {failure ? (
            <p role="alert" className="border-l-4 border-red-600 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {failure}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" className="rounded-none" disabled={saving} onClick={onClose}>
              Keep the class
            </Button>
            <Button type="submit" className="rounded-none" disabled={saving || tooShort}>
              {saving ? 'Cancelling…' : 'Cancel class'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
