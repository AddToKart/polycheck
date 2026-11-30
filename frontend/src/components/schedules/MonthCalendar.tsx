'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { CalendarEvent, ScheduledClass } from '@polycheck/shared'
import { formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
import { Button } from '@/components/ui/button'
import {
  MEETING_STATE_LABELS,
  WEEK_DAYS,
  meetingsOn,
  monthLabel,
  monthWeeks,
  shiftMonth,
  type CalendarMeeting,
  type MeetingState,
} from '@/lib/schedule-calendar'
import { cn } from '@/lib/utils'

const CHIPS_SHOWN = 3

/** Each state differs by fill and border, and its name is in the legend and the day list. */
export const STATE_STYLES: Record<MeetingState, string> = {
  running: 'border-golden bg-golden text-maroon-dark',
  held: 'border-maroon bg-maroon text-white',
  not_started: 'border-maroon bg-white text-maroon-dark dark:border-golden dark:bg-zinc-900 dark:text-golden',
  planned: 'border-zinc-300 bg-zinc-50 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200',
  not_recorded: 'border-dashed border-amber-600 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  moved: 'border-dashed border-zinc-400 bg-white text-zinc-500 line-through dark:bg-zinc-900',
}

const LEGEND: MeetingState[] = ['held', 'running', 'not_started', 'planned', 'not_recorded', 'moved']

function DayList({ date, meetings }: { date: string; meetings: CalendarMeeting[] }) {
  return (
    <section aria-label={`Classes on ${formatDisplayDate(date, { weekday: true })}`} className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <h3 className="border-b border-zinc-200 px-4 py-3 font-heading text-base font-bold dark:border-zinc-800">
        {formatDisplayDate(date, { weekday: true })}
      </h3>
      {meetings.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-zinc-600 dark:text-zinc-400">No classes on this day.</p>
      ) : (
        <ul className="max-h-[32rem] divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">
          {meetings.map((meeting) => (
            <li key={meeting.key} className="px-4 py-3">
              <p className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold">{formatTimeRange(meeting.startTime, meeting.endTime)}</span>
                <span className={cn('border px-1.5 py-0.5 text-xs font-bold no-underline', STATE_STYLES[meeting.state], 'line-through-none')}>
                  {MEETING_STATE_LABELS[meeting.state]}
                </span>
              </p>
              <p className="mt-1 text-sm">
                {meeting.subjectCode} · {meeting.classLabel}
              </p>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                {[meeting.subjectName, meeting.room || 'No room', meeting.extra ? 'Outside the weekly schedule' : ''].filter(Boolean).join(' · ')}
              </p>
              {meeting.sessionId ? (
                <Link href={`/faculty/sessions/${meeting.sessionId}`} className="mt-1 inline-block text-xs font-semibold text-maroon underline-offset-2 hover:underline dark:text-golden">
                  View the class record
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** A professor's whole month: the weekly classes, with what really happened on each date. */
export function MonthCalendar({
  classes,
  events,
  month,
  today,
  onMonth,
  loading,
}: {
  classes: ScheduledClass[]
  events: CalendarEvent[]
  month: string
  today: string
  onMonth: (month: string) => void
  loading?: boolean
}) {
  const weeks = useMemo(() => monthWeeks(month), [month])
  const byDate = useMemo(
    () =>
      new Map(
        weeks
          .flat()
          .flatMap((date) => (date ? [[date, meetingsOn(date, classes, events, today)] as const] : [])),
      ),
    [weeks, classes, events, today],
  )
  const [picked, setPicked] = useState('')
  // The chosen day stays while it is in the month on screen; otherwise today, or the 1st.
  const selected = byDate.has(picked) ? picked : byDate.has(today) ? today : `${month}-01`
  const totals = [...byDate.values()].flat()
  const count = (state: MeetingState) => totals.filter((meeting) => meeting.state === state).length

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <section aria-label={`Calendar for ${monthLabel(month)}`} className="min-w-0 border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 p-3 dark:border-zinc-800">
          <h3 className="font-heading text-xl font-bold" aria-live="polite">
            {monthLabel(month)}
            {loading ? <span className="ml-2 font-body text-xs font-normal text-zinc-500">Updating…</span> : null}
          </h3>
          <div className="flex items-center gap-1.5">
            <Button type="button" variant="outline" size="sm" onClick={() => onMonth(shiftMonth(month, -1))} aria-label="Previous month">
              <ChevronLeft />
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => onMonth(today.slice(0, 7))}>
              Today
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => onMonth(shiftMonth(month, 1))} aria-label="Next month">
              <ChevronRight />
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-7 border-b border-zinc-200 bg-maroon-dark text-center text-xs font-bold text-golden dark:border-zinc-800">
          {WEEK_DAYS.map((day) => (
            <span key={day.key} className="py-2">
              {day.key}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-px bg-zinc-200 dark:bg-zinc-800">
          {weeks.flat().map((date, index) => {
            if (!date) return <div key={`blank-${index}`} className="bg-zinc-50 dark:bg-zinc-950/60" />
            const meetings = byDate.get(date) ?? []
            return (
              <button
                key={date}
                type="button"
                onClick={() => setPicked(date)}
                aria-pressed={date === selected}
                aria-label={`${formatDisplayDate(date, { weekday: true })}, ${meetings.length} ${meetings.length === 1 ? 'class' : 'classes'}`}
                className={cn(
                  'flex min-h-16 min-w-0 flex-col items-stretch gap-1 bg-white p-1 text-left align-top hover:bg-zinc-50 sm:min-h-28 sm:p-1.5 dark:bg-zinc-900 dark:hover:bg-zinc-800',
                  date === selected && 'bg-golden/10 shadow-[inset_0_0_0_2px_#7B1113] dark:shadow-[inset_0_0_0_2px_#FFDF00]',
                )}
              >
                <span
                  className={cn(
                    'self-start px-1 text-xs font-bold',
                    date === today ? 'bg-maroon text-white dark:bg-golden dark:text-maroon-dark' : 'text-zinc-700 dark:text-zinc-300',
                  )}
                >
                  {Number(date.slice(8))}
                </span>
                <span className="hidden flex-col gap-0.5 sm:flex">
                  {meetings.slice(0, CHIPS_SHOWN).map((meeting) => (
                    <span key={meeting.key} className={cn('block truncate border-l-[3px] border-y border-r px-1 text-xs leading-5', STATE_STYLES[meeting.state])}>
                      <span className="font-bold tabular-nums">{meeting.startTime}</span> {meeting.subjectCode}
                    </span>
                  ))}
                  {meetings.length > CHIPS_SHOWN ? (
                    <span className="px-1 text-xs font-semibold text-maroon dark:text-golden">+{meetings.length - CHIPS_SHOWN} more</span>
                  ) : null}
                </span>
                {meetings.length > 0 ? (
                  <span className="mt-auto self-center bg-maroon px-1.5 text-xs font-bold text-white sm:hidden dark:bg-golden dark:text-maroon-dark">
                    {meetings.length}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>

        <ul aria-label="Key" className="flex flex-wrap gap-x-4 gap-y-1.5 border-t border-zinc-200 p-3 text-xs dark:border-zinc-800">
          {LEGEND.map((state) => (
            <li key={state} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn('h-3.5 w-5 border', STATE_STYLES[state])} />
              {MEETING_STATE_LABELS[state]}
              <span className="font-bold tabular-nums">{count(state)}</span>
            </li>
          ))}
        </ul>
        <p className="px-3 pb-3 text-xs text-zinc-600 dark:text-zinc-400">
          Weekly classes repeat on every week. “No class recorded” can also mean a holiday or a date outside the term.
        </p>
      </section>

      <DayList date={selected} meetings={byDate.get(selected) ?? []} />
    </div>
  )
}
