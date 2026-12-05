'use client'

import { Copy, Send } from 'lucide-react'
import { formatDisplayDate } from '@polycheck/shared/utils'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

/**
 * The enrollment code filling the screen, for projecting in class so students can type it from their seats.
 */
export function EnrollmentCodeFullscreen({
  open,
  onOpenChange,
  code,
  subjectName,
  sectionLabel,
  expiry,
  onCopy,
  onShare,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  code: string
  subjectName?: string
  sectionLabel: string
  expiry?: string | null
  onCopy: () => void
  onShare: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col items-center justify-center gap-6 border-0 bg-maroon-dark p-6 text-center text-white max-sm:w-screen dark:bg-maroon-dark [&>button:last-child]:p-3 [&>button:last-child]:text-white [&>button:last-child>svg]:h-6 [&>button:last-child>svg]:w-6">
        <p className="text-xs font-bold uppercase tracking-[0.3em] text-golden">Enrollment code</p>
        <DialogTitle className="font-heading text-2xl font-bold text-white sm:text-4xl">
          {subjectName || 'Join this class'}
        </DialogTitle>
        <DialogDescription className="text-base text-white/80 sm:text-xl">{sectionLabel}</DialogDescription>
        <p
          className="break-all font-mono font-bold leading-none tracking-[0.15em] text-golden"
          style={{ fontSize: 'clamp(3rem, 14vw, 11rem)' }}
          aria-label={`Enrollment code ${code.split('').join(' ')}`}
        >
          {code}
        </p>
        <p className="max-w-2xl text-base text-white/90 sm:text-2xl">
          Open PolyCheck, tap <b>Enroll</b>, and type this code.
        </p>
        {expiry ? <p className="text-sm text-white/70 sm:text-lg">Works until {formatDisplayDate(expiry)}</p> : null}
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex h-11 items-center gap-2 border border-white/40 px-5 text-sm font-bold uppercase tracking-wider text-white hover:bg-white/10"
          >
            <Copy className="h-4 w-4" /> Copy
          </button>
          <button
            type="button"
            onClick={onShare}
            className="inline-flex h-11 items-center gap-2 bg-golden px-5 text-sm font-bold uppercase tracking-wider text-maroon-dark hover:bg-golden-dark"
          >
            <Send className="h-4 w-4" /> Share
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
