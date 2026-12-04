'use client'

import { useState, type ReactNode } from 'react'
import { ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Monogram } from '@/components/visual/visual'

export interface ReasonRequest {
  title: string
  verb: string
  /** What will happen. */
  explain: string
  /** When to use it. */
  when?: string
  person: { name: string; detail: string }
  /** Runs with the reason; throw to show the error in the dialog. */
  run: (reason: string) => Promise<void>
  destructive?: boolean
}

const QUICK_REASONS = [
  'Phone or laptop lost or stolen',
  'Sign-ins the person does not recognise',
  'Forgot password, confirmed in person',
  'Left signed in on a shared computer',
]

/**
 * Asks why before an IT change. The reason is saved in the audit log with the change, so the dialog says that,
 * offers common reasons as a start, and keeps the error inside the dialog.
 */
export function ItReasonDialog({ request, onClose }: { request: ReasonRequest | null; onClose: () => void }) {
  return (
    <Dialog open={request !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        {request ? <ReasonForm key={request.title + request.person.name} request={request} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function ReasonForm({ request, onClose }: { request: ReasonRequest; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const length = reason.trim().length

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (length < 5) {
      setError('Say why, in at least 5 characters. It is saved in the audit log.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await request.run(reason.trim())
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That did not work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{request.title}</DialogTitle>
        <DialogDescription>{request.explain}</DialogDescription>
      </DialogHeader>
      <div className="mt-3 flex items-center gap-3 border border-zinc-200 bg-zinc-50 px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
        <Monogram name={request.person.name} size="sm" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{request.person.name}</p>
          <p className="truncate text-xs text-zinc-500">{request.person.detail}</p>
        </div>
      </div>
      {request.when ? <Hint>{request.when}</Hint> : null}
      <form className="mt-4 space-y-2" onSubmit={submit}>
        <label htmlFor="it-reason" className="block text-sm font-semibold text-foreground">
          Reason (saved in the audit log)
        </label>
        <textarea
          id="it-reason"
          value={reason}
          maxLength={300}
          rows={3}
          aria-invalid={Boolean(error)}
          aria-describedby="it-reason-count"
          onChange={(event) => setReason(event.target.value)}
          placeholder="For example: phone stolen, reported by the student in person"
          className="w-full resize-y border border-zinc-300 bg-white px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/40 sm:text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:focus-visible:ring-golden/40"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Common reasons">
            {QUICK_REASONS.map((quick) => (
              <button
                key={quick}
                type="button"
                onClick={() => setReason(quick)}
                className="border border-zinc-300 px-2 py-1 text-xs text-zinc-700 hover:border-maroon hover:text-maroon dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-golden dark:hover:text-golden"
              >
                {quick}
              </button>
            ))}
          </div>
          <span id="it-reason-count" className={`text-xs tabular-nums ${length > 0 && length < 5 ? 'text-red-600' : 'text-zinc-500'}`}>
            {reason.length}/300
          </span>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy} variant={request.destructive ? 'destructive' : 'default'}>
            {busy ? 'Working…' : request.verb}
          </Button>
        </div>
      </form>
    </>
  )
}

function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 flex items-start gap-2 border-l-[3px] border-golden bg-golden/10 px-3 py-2 text-xs text-zinc-700 dark:text-zinc-300">
      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-maroon dark:text-golden" aria-hidden="true" />
      {children}
    </p>
  )
}
