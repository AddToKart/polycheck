'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CalendarOff, CheckCheck, Clock, MapPin } from 'lucide-react'
import { formatTimeRange } from '@polycheck/shared/utils'
import { Button } from '@/components/ui/button'
import { FinderMark, LiveDot } from '@/components/visual/visual'
import { cn } from '@/lib/utils'

export interface TodayClass {
  id: string
  title: string
  /** Section, course and professor, whichever matter to the reader. */
  detail: string
  room?: string
  startTime: string
  endTime: string
  /** `running` is taking attendance now; `done` has ended; `waiting` has not started. */
  state: 'running' | 'done' | 'waiting'
  href: string
  /** What is already settled for the reader, such as "You are marked Present". Replaces the button. */
  settled?: string
}

const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number)
  return (hours ?? 0) * 60 + (minutes ?? 0)
}

const campusClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export const campusMinutes = (now = new Date()) => minutesOf(campusClock.format(now))

export const spanWords = (minutes: number) => {
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`
}

export type Spotlight =
  | { kind: 'running'; item: TodayClass; progress: number; note: string }
  | { kind: 'next'; item: TodayClass; note: string }
  | { kind: 'done'; count: number }
  | { kind: 'none' }

/** The one class worth looking at right now. */
export function pickSpotlight(classes: TodayClass[], now: number): Spotlight {
  if (classes.length === 0) return { kind: 'none' }
  const ordered = [...classes].sort((left, right) => left.startTime.localeCompare(right.startTime))
  const running = ordered.find((item) => item.state === 'running')
  if (running) {
    const start = minutesOf(running.startTime)
    const length = Math.max(1, minutesOf(running.endTime) - start)
    const left = start + length - now
    return {
      kind: 'running',
      item: running,
      progress: Math.max(0, Math.min(100, ((now - start) / length) * 100)),
      note: left > 0 ? `${spanWords(left)} left of class time` : 'Class time is over and attendance is still open',
    }
  }
  // A class whose time has passed without starting is no longer "next".
  const next = ordered.find((item) => item.state === 'waiting' && minutesOf(item.endTime) > now)
  if (next) {
    const wait = minutesOf(next.startTime) - now
    return { kind: 'next', item: next, note: wait > 0 ? `Starts in ${spanWords(wait)}` : 'Class time has begun' }
  }
  return { kind: 'done', count: ordered.length }
}

function useCampusMinutes() {
  const [now, setNow] = useState(() => campusMinutes())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(campusMinutes()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

interface NowCardProps {
  classes: TodayClass[]
  /** What the button says for a running class and for the next one. */
  runningAction: string
  nextAction: string
  /** Where to go on a day with nothing left. */
  rest: { href: string; label: string }
  /** When given, the running class's button calls this instead of opening a page. */
  onRunningAction?: (item: TodayClass) => void
  className?: string
}

/** What is happening now, or what comes next, with the one button that matters. */
export function NowCard({ classes, runningAction, nextAction, rest, onRunningAction, className }: NowCardProps) {
  const now = useCampusMinutes()
  const spot = pickSpotlight(classes, now)

  if (spot.kind === 'none' || spot.kind === 'done') {
    const done = spot.kind === 'done'
    return (
      <section
        aria-label="Right now"
        className={cn(
          'relative flex flex-wrap items-center gap-4 overflow-hidden border border-l-4 border-zinc-200 border-l-golden bg-white px-4 py-4 dark:border-zinc-800 dark:border-l-golden dark:bg-zinc-900',
          className,
        )}
      >
        <FinderMark className="-right-10 -top-14 h-40 w-40 [--finder-color:#7B1113] dark:[--finder-color:#FFDF00]" />
        <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center bg-maroon text-golden">
          {done ? <CheckCheck className="h-6 w-6" /> : <CalendarOff className="h-6 w-6" />}
        </span>
        <div className="relative min-w-0 flex-1 basis-56">
          <p className="font-heading text-lg font-bold text-foreground">{done ? 'No more classes today' : 'No classes today'}</p>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {done ? `All ${spot.count === 1 ? 'of today’s class time is' : `${spot.count} of today’s class times are`} behind you.` : 'Nothing is scheduled. Enjoy the free day, or look ahead.'}
          </p>
        </div>
        <Button asChild variant="outline" className="relative max-md:min-h-11">
          <Link href={rest.href}>
            {rest.label} <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </section>
    )
  }

  const running = spot.kind === 'running'
  const { item } = spot
  return (
    <section
      aria-label="Right now"
      className={cn('masthead border-b-[3px] border-golden px-4 py-4 text-white sm:px-5', className)}
    >
      <FinderMark pulse={running} className="-right-12 -top-20 -z-10 h-56 w-56" />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-golden">
            {running ? <LiveDot className="text-golden dark:text-golden" /> : <Clock className="h-3.5 w-3.5" aria-hidden="true" />}
            {running ? 'Happening now' : 'Up next'}
          </p>
          <p className="mt-1 break-words font-heading text-xl font-bold sm:text-2xl">{item.title}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/85">
            <span>{item.detail}</span>
            <span className="font-semibold">{formatTimeRange(item.startTime, item.endTime)}</span>
            {item.room ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {item.room}
              </span>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 max-sm:w-full">
          <p className="border border-white/25 bg-black/25 px-3 py-2 text-sm font-semibold">{spot.note}</p>
          {item.settled ? (
            <p className="inline-flex items-center gap-2 bg-golden px-3 py-2 text-sm font-bold text-maroon-dark">
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
              {item.settled}
            </p>
          ) : running && onRunningAction ? (
            <Button className="max-md:min-h-11 max-sm:flex-1" onClick={() => onRunningAction(item)}>
              {runningAction} <ArrowRight aria-hidden="true" />
            </Button>
          ) : (
            <Button asChild className="max-md:min-h-11 max-sm:flex-1">
              <Link href={item.href}>
                {running ? runningAction : nextAction} <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          )}
        </div>
      </div>
      {running ? (
        <span aria-hidden="true" className="mt-4 block h-1.5 bg-white/20">
          <span className="grow-x block h-full bg-golden" style={{ width: `${spot.progress}%` }} />
        </span>
      ) : null}
    </section>
  )
}
