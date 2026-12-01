import { CalendarClock, CircleCheck, Clock } from 'lucide-react'
import { LiveDot } from '@/components/visual/visual'
import type { SessionListStatus } from '@/lib/session-status'
import { cn } from '@/lib/utils'

const STYLES: Record<SessionListStatus, string> = {
  active: 'bg-golden text-maroon-dark',
  scheduled: 'border border-maroon/30 bg-maroon/[0.05] text-maroon dark:border-golden/40 dark:bg-golden/10 dark:text-golden',
  completed: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
  rescheduled: 'border border-golden bg-maroon-dark text-golden',
}

/** One look for a class meeting's state everywhere: an icon and a word, with a pulse while it runs. */
export function SessionStatusPill({ status, label, className }: { status: SessionListStatus; label: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-1 text-xs font-bold', STYLES[status], className)}>
      {status === 'active' ? <LiveDot className="text-maroon-dark dark:text-maroon-dark" /> : null}
      {status === 'completed' ? <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" /> : null}
      {status === 'scheduled' ? <Clock className="h-3.5 w-3.5" aria-hidden="true" /> : null}
      {status === 'rescheduled' ? <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" /> : null}
      {label}
    </span>
  )
}
