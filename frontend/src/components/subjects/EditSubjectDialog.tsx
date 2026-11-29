'use client'

import { useState } from 'react'
import type { Subject, UpdateSubjectInput } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface EditSubjectDialogProps {
  subject: Subject
  onClose: () => void
  onSaved: (subject: Subject) => void
}

/**
 * Catalog edit (W5): the institution super admin curates subject names,
 * codes and descriptions without touching any class data. Duplicate codes
 * surface inline (409 from the server).
 */
export function EditSubjectDialog({ subject, onClose, onSaved }: EditSubjectDialogProps) {
  const [name, setName] = useState(subject.name)
  const [code, setCode] = useState(subject.code)
  const [description, setDescription] = useState(subject.description ?? '')
  const [formError, setFormError] = useState<string | null>(null)
  const { run, isPending } = useRunMutation()
  const saving = isPending('save')

  const changed =
    name.trim() !== subject.name ||
    code.trim() !== subject.code ||
    description.trim() !== (subject.description ?? '')

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim() || !code.trim()) return
    setFormError(null)
    const payload: UpdateSubjectInput = {}
    if (name.trim() !== subject.name) payload.name = name.trim()
    if (code.trim() !== subject.code) payload.code = code.trim()
    if (description.trim() !== (subject.description ?? '')) payload.description = description.trim()
    await run(
      'save',
      () => api.updateSubject(subject.id, payload),
      {
        errorTitle: 'Could not update the subject',
        silent: true,
        onError: (cause) => {
          setFormError(describeMutationError(cause, 'Unable to update the subject. Check the details.'))
        },
        onSuccess: onSaved,
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="w-[92vw] max-w-md rounded-none">
        <DialogHeader>
          <DialogTitle>Edit subject</DialogTitle>
          <DialogDescription>
            Changes apply everywhere the subject is listed. Class sections and attendance are untouched.
          </DialogDescription>
        </DialogHeader>
        <form className="mt-4 space-y-4" onSubmit={save}>
          <div className="space-y-2">
            <Label htmlFor="edit-subject-name">Subject name</Label>
            <Input id="edit-subject-name" value={name} onChange={(event) => setName(event.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-subject-code">Code</Label>
            <Input id="edit-subject-code" value={code} onChange={(event) => setCode(event.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-subject-description">Description (optional)</Label>
            <textarea
              id="edit-subject-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="flex min-h-[80px] w-full rounded-none border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/30 focus-visible:border-maroon resize-y"
            />
          </div>
          {formError ? (
            <p role="alert" className="border-l-4 border-red-600 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {formError}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" className="rounded-none" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="rounded-none" disabled={saving || !changed || !name.trim() || !code.trim()}>
              {saving ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
