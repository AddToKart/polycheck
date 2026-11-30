'use client'

import { useState } from 'react'
import { Check } from 'lucide-react'
import type { Subject } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { useNotifications } from '@/lib/notifications'
import { Button } from '@/components/ui/button'

/** Shares a professor's subject with every professor. To refuse one, the administrator archives or deletes it. */
export function ApproveSubjectButton({
  subject,
  onApproved,
  className,
}: {
  subject: Subject
  onApproved: () => void
  className?: string
}) {
  const { addNotification } = useNotifications()
  const [saving, setSaving] = useState(false)

  const approve = async () => {
    if (saving) return
    if (!window.confirm(`Approve ${subject.code} (${subject.name})? Every professor will see it in the catalog.`)) {
      return
    }
    setSaving(true)
    try {
      await api.approveSubject(subject.id)
      addNotification('success', 'Subject approved', `${subject.code} is now in the catalog for every professor.`)
      onApproved()
    } catch (error) {
      addNotification('error', 'Could not approve the subject', describeMutationError(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Button
      type="button"
      size="sm"
      className={className}
      disabled={saving}
      aria-label={`Approve ${subject.code}`}
      // Inside a card that opens the subject, only the approval should happen.
      onClick={(event) => {
        event.stopPropagation()
        void approve()
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Check className="h-3.5 w-3.5" aria-hidden="true" /> {saving ? 'Approving…' : 'Approve'}
    </Button>
  )
}
