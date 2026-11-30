'use client'

import { useState } from 'react'
import { ClipboardList, Loader2 } from 'lucide-react'
import { Button, type ButtonProps } from '@/components/ui/button'
import { downloadClassMonitoringForm } from '@/lib/download'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'

/** Downloads one class's monitoring form: the class list with check-in times where signatures would be. */
export function ClassFormButton({
  sessionId,
  label,
  text = 'Monitoring form',
  variant = 'outline',
  className,
}: {
  sessionId: string
  /** Used in the file name and the accessible name, for example the class date. */
  label: string
  text?: string
  variant?: ButtonProps['variant']
  className?: string
}) {
  const { addNotification } = useNotifications()
  const [busy, setBusy] = useState(false)

  const download = async () => {
    if (busy) return
    setBusy(true)
    try {
      await downloadClassMonitoringForm(sessionId, label)
      addNotification('success', 'Monitoring form downloaded', 'The Class Monitoring Form PDF has been saved.')
    } catch (error) {
      addNotification('error', 'Download failed', describeMutationError(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button
      variant={variant}
      size="sm"
      className={className}
      disabled={busy}
      aria-label={`${text} (${label})`}
      onClick={(event) => {
        event.stopPropagation()
        void download()
      }}
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
      ) : (
        <ClipboardList className="h-3.5 w-3.5" />
      )}
      {text}
    </Button>
  )
}
