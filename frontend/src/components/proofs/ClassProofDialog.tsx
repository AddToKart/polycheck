'use client'

import { useCallback, useEffect, useState } from 'react'
import type { ProofOfClass, User } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RowsSkeleton } from '@/components/visual/visual'
import { ClassProofPanel } from './ClassProofPanel'

/** One class's photos or meeting proof, opened from a list without leaving it. */
export function ClassProofDialog({
  session,
  online,
  label,
  user,
  canEdit,
  onClose,
}: {
  session: { id: string; sectionId: string; date: string }
  online: boolean
  /** Shown under the title, for example the date and time. */
  label: string
  user: User
  canEdit: boolean
  /** `changed` is true when a photo was added or removed. */
  onClose: (changed: boolean) => void
}) {
  const [proofs, setProofs] = useState<ProofOfClass[] | null>(null)
  const [error, setError] = useState('')
  const [changed, setChanged] = useState(false)
  const { run, isPending } = useRunMutation()

  const load = useCallback(async () => {
    try {
      setProofs(await api.getProofsOfClass(session.id))
      setError('')
    } catch (cause) {
      setError(describeMutationError(cause, 'The photos could not be loaded.'))
    }
  }, [session.id])

  useEffect(() => {
    void load()
  }, [load])

  const remove = (proof: ProofOfClass) => {
    if (!window.confirm('Delete this photo? This cannot be undone.')) return
    void run(`proof:${proof.id}`, () => api.deleteProofOfClass(proof.id), {
      errorTitle: 'Could not delete the photo',
      onSuccess: () => {
        setChanged(true)
        void load()
      },
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose(changed)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-none sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{online ? 'Proof of meeting' : 'Class photos'}</DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {error}{' '}
            <button type="button" className="font-bold underline" onClick={() => void load()}>
              Try again
            </button>
          </p>
        ) : null}
        {proofs === null ? (
          error ? null : (
            <div role="status">
              <span className="sr-only">Loading photos</span>
              <RowsSkeleton rows={2} />
            </div>
          )
        ) : (
          <ClassProofPanel
            hideHeading
            session={session}
            online={online}
            proofs={proofs}
            uploader={canEdit ? user : undefined}
            onUploaded={async () => {
              setChanged(true)
              await load()
            }}
            onDelete={canEdit ? remove : undefined}
            isDeleting={(proof) => isPending(`proof:${proof.id}`)}
          />
        )}
        <div className="flex justify-end">
          <Button variant="outline" onClick={() => onClose(changed)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
