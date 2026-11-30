'use client'

import { Suspense, useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { useTerms } from '@/lib/hooks/use-terms'
import { effectiveTermKey, sectionInTerm, termOptions, type FilterDefinition } from '@/lib/list-filters'
import { formatSectionHeading, listTerms, formatDisplayDate } from '@polycheck/shared/utils'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, Plus, CalendarDays, Calendar, Clock, MapPin, User as UserIcon, CheckCircle, XCircle } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import type { User, AttendanceRecord, Section, Session, Subject } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  getMonthDays,
  getWeekDays,
  getMonthName,
  getDayName,
  formatDate,
  formatTime,
  isSameDay,
  getDateRangeForMonth,
  getHours,
  timeToPosition,
  generateCalendarEvents,
  getEventsForDate,
  type CalendarEvent,
} from '@/lib/calendar-utils'

function getEventStyle(event: CalendarEvent): string {
  if (event.status === 'moved') return 'border-l-zinc-300 dark:border-l-zinc-600 bg-zinc-50/50 dark:bg-zinc-900/10 border-dashed opacity-60'
  if (event.type === 'schedule') return 'border-l-zinc-300 dark:border-l-zinc-600 bg-transparent hover:bg-zinc-50/50 dark:hover:bg-zinc-900/30 border-dashed'
  if (event.isActive) return 'border-l-green-500 bg-green-50 dark:bg-green-950/30 hover:bg-green-100 dark:hover:bg-green-950/50'
  return 'border-l-zinc-400 dark:border-l-zinc-500 bg-zinc-50 dark:bg-zinc-800/30 hover:bg-zinc-100 dark:hover:bg-zinc-800/50'
}

function getEventTextClass(event: CalendarEvent): string {
  if (event.status === 'moved') return 'text-zinc-400 dark:text-zinc-500 line-through font-normal'
  if (event.type === 'schedule') return 'text-zinc-300 dark:text-zinc-600'
  if (event.isActive) return 'text-green-700 dark:text-green-300 font-semibold'
  return 'text-zinc-500 dark:text-zinc-400'
}

function getEventDotClass(event: CalendarEvent): string {
  if (event.status === 'moved' || event.type === 'schedule') return 'bg-zinc-300 dark:bg-zinc-600'
  if (event.isActive) return 'bg-green-500'
  return 'bg-zinc-400 dark:bg-zinc-500'
}

function WeekScrollHint() {
  return (
    <div className="mb-1.5 flex items-center justify-end gap-1 text-xs font-bold uppercase tracking-wider text-zinc-400 md:hidden">
      <ChevronRight className="h-3 w-3" aria-hidden="true" />
      Swipe to see the week
    </div>
  )
}

function EventPopoverContent({ event, attendanceRecords }: { event: CalendarEvent; attendanceRecords?: AttendanceRecord[] }) {
  const badgeLabel = event.status === 'moved' ? 'Moved' : event.type === 'schedule' ? 'Ghost' : event.isActive ? 'Active' : 'Completed'
  const badgeVariant = event.status === 'moved' ? 'outline' : event.type === 'schedule' ? 'outline' : event.isActive ? 'active' : 'inactive'

  const sessionRecords = useMemo(() => {
    if (!event.sessionId || !attendanceRecords) return null
    return attendanceRecords.filter((r) => r.sessionId === event.sessionId)
  }, [event.sessionId, attendanceRecords])

  const counts = useMemo(() => {
    if (!sessionRecords) return null
    return {
      present: sessionRecords.filter((r) => r.status === 'present').length,
      late: sessionRecords.filter((r) => r.status === 'late').length,
      absent: sessionRecords.filter((r) => r.status === 'absent').length,
      total: sessionRecords.length,
    }
  }, [sessionRecords])

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <h4 className={`font-heading font-bold text-base leading-tight ${event.status === 'moved' || event.type === 'schedule' ? 'text-zinc-400 dark:text-zinc-500' : 'text-foreground'}`}>
          {event.status === 'moved' 
            ? `${event.sectionName || 'Class'} (MOVED)`
            : event.subjectName || 'No session yet'}
        </h4>
        <Badge variant={badgeVariant as any} className={`shrink-0 text-xs uppercase tracking-wider ${event.type === 'schedule' || event.status === 'moved' ? 'opacity-55' : ''}`}>
          {badgeLabel}
        </Badge>
      </div>
      <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
        <div className="flex items-center gap-2">
          <Calendar className="w-3.5 h-3.5 text-maroon dark:text-golden shrink-0" />
          <span className="font-medium">
            {formatDisplayDate(event.date)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Clock className="w-3.5 h-3.5 text-maroon dark:text-golden shrink-0" />
          <span className="font-medium">{formatTime(event.startTime)} - {formatTime(event.endTime)}</span>
        </div>
        {event.room && (
          <div className="flex items-center gap-2">
            <MapPin className="w-3.5 h-3.5 text-maroon dark:text-golden shrink-0" />
            <span className="font-medium">{event.room}</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <UserIcon className="w-3.5 h-3.5 text-maroon dark:text-golden shrink-0" />
          <span className="font-medium">{event.sectionName}</span>
        </div>
        {event.subjectCode && (
          <div className="pt-1">
            <span className="text-xs uppercase tracking-wider text-zinc-400">{event.subjectCode}</span>
          </div>
        )}
      </div>

      {event.status === 'moved' && event.rescheduledTo && (
        <div className="p-2.5 bg-yellow-50 dark:bg-yellow-950/20 border border-yellow-200 dark:border-yellow-900 text-yellow-800 dark:text-yellow-300 text-xs rounded-none">
          <p className="font-bold uppercase tracking-wider text-xs mb-1">Class Rescheduled</p>
          <p className="text-xs">Moved to:</p>
          <p className="font-semibold text-xs mt-0.5">
            {formatDisplayDate(event.rescheduledTo.date)}
          </p>
          <p className="font-semibold text-xs">{formatTime(event.rescheduledTo.startTime)} - {formatTime(event.rescheduledTo.endTime)}</p>
          {event.rescheduledTo.room && <p className="font-semibold text-xs mt-0.5">Room: {event.rescheduledTo.room}</p>}
        </div>
      )}

      {event.isRescheduled && (
        <div className="p-2.5 bg-yellow-50 dark:bg-yellow-950/20 border border-yellow-200 dark:border-yellow-900 text-yellow-800 dark:text-yellow-300 text-xs rounded-none">
          <p className="font-bold uppercase tracking-wider text-xs mb-0.5">Rescheduled Session</p>
          <p className="text-xs">This is a rescheduled make-up class meeting.</p>
        </div>
      )}

      {event.type === 'session' && counts && (
        <div className="pt-2 border-t border-zinc-200 dark:border-zinc-700">
          <div className="grid grid-cols-3 gap-2">
            <div className="flex items-center gap-1.5 bg-green-50 dark:bg-green-950/20 px-2 py-1.5">
              <CheckCircle className="w-3 h-3 text-green-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-green-700 dark:text-green-300">{counts.present}</span>
            </div>
            <div className="flex items-center gap-1.5 bg-yellow-50 dark:bg-yellow-950/20 px-2 py-1.5">
              <Clock className="w-3 h-3 text-yellow-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-yellow-700 dark:text-yellow-300">{counts.late}</span>
            </div>
            <div className="flex items-center gap-1.5 bg-red-50 dark:bg-red-950/20 px-2 py-1.5">
              <XCircle className="w-3 h-3 text-red-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-300">{counts.absent}</span>
            </div>
          </div>
          <p className="text-xs text-zinc-400 mt-1.5 text-center uppercase tracking-wider font-bold">
            {counts.total} total students
          </p>
        </div>
      )}

      {event.type === 'session' && event.sessionId && (
        <div className="pt-2 border-t border-zinc-200 dark:border-zinc-700">
          <Button asChild variant="outline" size="sm" className="w-full text-xs font-bold uppercase tracking-wider rounded-none">
            <Link href={`/faculty/sessions/${event.sessionId}`}>View Session Details</Link>
          </Button>
        </div>
      )}
    </div>
  )
}

function MonthView({
  year, month, events, attendanceRecords,
}: {
  year: number; month: number; events: CalendarEvent[]; attendanceRecords?: AttendanceRecord[]
}) {
  const weeks = useMemo(() => getMonthDays(year, month), [year, month])
  const today = new Date()
  const [selectedDay, setSelectedDay] = useState<Date | null>(null)
  const detailRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!selectedDay) return
    if (typeof window === 'undefined' || !window.matchMedia('(max-width: 767px)').matches) return
    detailRef.current?.scrollIntoView({
      block: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [selectedDay])

  const selectedEvents = useMemo(
    () => (selectedDay ? getEventsForDate(events, selectedDay) : []),
    [events, selectedDay],
  )

  return (
    <>
      <div className="overflow-auto border border-zinc-300 dark:border-zinc-700 md:flex-1">
        <div className="grid grid-cols-7 border-b border-zinc-300 dark:border-zinc-700">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="px-2 py-3 text-xs font-bold uppercase tracking-wider text-zinc-500 text-center border-r last:border-r-0 border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900/50">
              {getDayName(i)}
            </div>
          ))}
        </div>
        <div>
          {weeks.map((week, wi) => (
            <div key={wi} className="grid grid-cols-7 border-b last:border-b-0 border-zinc-200 dark:border-zinc-700">
              {week.map((day, di) => {
                if (!day) {
                  return <div key={`e-${di}`} className="min-h-[100px] bg-zinc-50/50 dark:bg-zinc-900/20 border-r last:border-r-0 border-zinc-200 dark:border-zinc-700" />
                }
                const dayEvents = getEventsForDate(events, day)
                const isToday = isSameDay(day, today)
                const isCurrentMonth = day.getMonth() === month
                const isSelected = selectedDay ? isSameDay(selectedDay, day) : false
                const dayLabel = day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

                return (
                  <div
                    key={di}
                    className={`relative min-h-[100px] p-1.5 border-r last:border-r-0 border-zinc-200 dark:border-zinc-700 transition-colors ${
                      isCurrentMonth ? 'bg-white dark:bg-zinc-900' : 'bg-zinc-50/50 dark:bg-zinc-900/20'
                    } ${isSelected ? 'max-md:ring-2 max-md:ring-inset max-md:ring-maroon/40 max-md:dark:ring-golden/40' : ''}`}
                  >
                    <div className={`inline-flex items-center justify-center w-6 h-6 text-xs font-bold mb-1 ${
                      isToday
                        ? 'bg-maroon dark:bg-golden text-white dark:text-maroon-dark'
                        : isCurrentMonth
                          ? 'text-zinc-700 dark:text-zinc-300'
                          : 'text-zinc-400 dark:text-zinc-600'
                    }`}>
                      {day.getDate()}
                    </div>
                    <div className="flex flex-wrap gap-1 md:hidden" aria-hidden="true">
                      {dayEvents.slice(0, 3).map((ev) => (
                        <span key={ev.id} className={`h-1.5 w-1.5 rounded-full ${getEventDotClass(ev)}`} />
                      ))}
                    </div>
                    <div className="hidden space-y-0.5 md:block">
                      {dayEvents.slice(0, 3).map((ev) => (
                        <Popover key={ev.id}>
                          <PopoverTrigger asChild>
                            <button className={`w-full text-left px-1.5 py-0.5 text-xs font-medium truncate border-l-2 transition-colors ${getEventStyle(ev)}`}>
                              <span className={getEventTextClass(ev)}>
                                {formatTime(ev.startTime)}
                              </span>
                              <span className={`ml-1 font-semibold ${ev.status === 'moved' ? 'text-zinc-400 dark:text-zinc-500 line-through' : ev.type === 'schedule' ? 'text-zinc-300 dark:text-zinc-600' : 'text-zinc-700 dark:text-zinc-300'}`}>
                                {ev.status === 'moved'
                                  ? `${ev.sectionName || 'Class'} (MOVED)`
                                  : ev.type === 'schedule' ? 'No session' : ev.subjectCode || ev.subjectName}
                              </span>
                              {ev.isRescheduled && (
                                <span className="ml-1 inline-flex px-1 text-xs font-extrabold uppercase bg-yellow-500 text-black leading-tight">
                                  Moved
                                </span>
                              )}
                            </button>
                          </PopoverTrigger>
                          <PopoverContent className="w-72" align="start">
                            <EventPopoverContent event={ev} attendanceRecords={attendanceRecords} />
                          </PopoverContent>
                        </Popover>
                      ))}
                      {dayEvents.length > 3 && (
                        <p className="text-xs text-zinc-400 font-medium px-1.5">+{dayEvents.length - 3} more</p>
                      )}
                    </div>
                    <button
                      type="button"
                      className="absolute inset-0 z-10 md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-maroon dark:focus-visible:ring-golden"
                      aria-label={`${dayLabel}, ${dayEvents.length} ${dayEvents.length === 1 ? 'event' : 'events'}`}
                      aria-expanded={isSelected}
                      onClick={() => setSelectedDay(isSelected ? null : day)}
                    />
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>

      {selectedDay && (
        <div ref={detailRef} className="mt-4 border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 md:hidden">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-700 px-3 py-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              {selectedDay.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            </p>
            <button
              type="button"
              onClick={() => setSelectedDay(null)}
              className="text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden"
            >
              Close
            </button>
          </div>
          {selectedEvents.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs font-bold uppercase tracking-wider text-zinc-400">
              No classes
            </p>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-700">
              {selectedEvents.map((ev) => (
                <div key={ev.id} className="p-3">
                  <EventPopoverContent event={ev} attendanceRecords={attendanceRecords} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}

function WeekView({ date, events, attendanceRecords }: { date: Date; events: CalendarEvent[]; attendanceRecords?: AttendanceRecord[] }) {
  const weekDays = useMemo(() => getWeekDays(date), [date])
  const hours = useMemo(() => getHours(), [])
  const today = new Date()
  const startHour = 7
  const scrollRef = useRef<HTMLDivElement>(null)
  const weekKey = useMemo(() => weekDays.map((day) => formatDate(day)).join('|'), [weekDays])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (typeof window === 'undefined' || !window.matchMedia('(max-width: 767px)').matches) return
    if (el.scrollWidth <= el.clientWidth) return
    const gutter = 60
    const colWidth = (el.scrollWidth - gutter) / 7
    const todayIndex = new Date().getDay()
    const maxScroll = el.scrollWidth - el.clientWidth
    const target = gutter + todayIndex * colWidth - (el.clientWidth - colWidth) / 2
    const frame = window.requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, Math.min(target, maxScroll))
    })
    return () => window.cancelAnimationFrame(frame)
  }, [weekKey])

  const weekDayEvents = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const day of weekDays) {
      map.set(formatDate(day), getEventsForDate(events, day))
    }
    return map
  }, [weekDays, events])

  // md:contents drops the wrappers' boxes at md+ so the desktop flex sizing stays identical.
  return (
    <div className="md:contents">
      <WeekScrollHint />
      <div className="relative md:contents">
        <div ref={scrollRef} className="overflow-x-auto overflow-y-auto overscroll-x-contain border border-zinc-300 dark:border-zinc-700 md:flex-1">
          <div className="min-w-[700px]">
        <div className="grid grid-cols-[60px_repeat(7,1fr)] border-b border-zinc-300 dark:border-zinc-700 sticky top-0 z-20 bg-zinc-50 dark:bg-zinc-900">
          <div className="border-r border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900" />
          {weekDays.map((day, i) => {
            const isToday = isSameDay(day, today)
            return (
              <div key={i} className={`px-2 py-3 text-center border-r last:border-r-0 border-zinc-200 dark:border-zinc-700 ${
                isToday ? 'bg-maroon/5 dark:bg-golden/10' : 'bg-zinc-50 dark:bg-zinc-900'
              }`}>
                <p className={`text-xs font-bold uppercase tracking-wider ${isToday ? 'text-maroon dark:text-golden' : 'text-zinc-500'}`}>
                  {getDayName(i)}
                </p>
                <p className={`text-xl font-heading font-bold mt-0.5 ${isToday ? 'text-maroon dark:text-golden' : 'text-foreground'}`}>
                  {day.getDate()}
                </p>
              </div>
            )
          })}
        </div>

        <div className="relative grid grid-cols-[60px_repeat(7,1fr)]" style={{ height: `${12 * 90}px` }}>
          <div className="col-start-1 col-span-1">
            {hours.map((h, index) => (
              <div key={h} className="border-b border-zinc-200 dark:border-zinc-700 pr-2 flex items-start justify-end" style={{ height: '90px' }}>
                <span className={`text-xs font-bold text-zinc-400 ${index === 0 ? 'mt-1' : '-mt-2'}`}>{formatTime(h)}</span>
              </div>
            ))}
          </div>
          {weekDays.map((day, di) => {
            const ds = formatDate(day)
            const dayEvs = weekDayEvents.get(ds) || []

            // Sort by start time then by end time
            const sortedEvs = [...dayEvs].sort((a, b) => a.startTime.localeCompare(b.startTime))

            // Cluster events into connected components of overlapping events
            const clusters: CalendarEvent[][] = []
            let currentCluster: CalendarEvent[] = []
            let clusterMaxEnd = ''

            for (const ev of sortedEvs) {
              if (currentCluster.length === 0) {
                currentCluster.push(ev)
                clusterMaxEnd = ev.endTime
              } else if (ev.startTime < clusterMaxEnd) {
                // Overlaps with the current cluster
                currentCluster.push(ev)
                if (ev.endTime > clusterMaxEnd) {
                  clusterMaxEnd = ev.endTime
                }
              } else {
                // Does not overlap with the current cluster; start a new one
                clusters.push(currentCluster)
                currentCluster = [ev]
                clusterMaxEnd = ev.endTime
              }
            }
            if (currentCluster.length > 0) {
              clusters.push(currentCluster)
            }

            const eventLayout = new Map<string, { colIndex: number; totalCols: number }>()

            for (const cluster of clusters) {
              const columns: CalendarEvent[][] = []
              for (const ev of cluster) {
                let placed = false
                for (const col of columns) {
                  // Check if ev overlaps with any event in this column
                  const hasOverlap = col.some(
                    (other) =>
                      (ev.startTime >= other.startTime && ev.startTime < other.endTime) ||
                      (other.startTime >= ev.startTime && other.startTime < ev.endTime)
                  )
                  if (!hasOverlap) {
                    col.push(ev)
                    placed = true
                    break
                  }
                }
                if (!placed) {
                  columns.push([ev])
                }
              }

              columns.forEach((col, colIndex) => {
                for (const ev of col) {
                  eventLayout.set(ev.id, { colIndex, totalCols: columns.length })
                }
              })
            }

            return (
              <div key={di} className="relative border-r last:border-r-0 border-zinc-200 dark:border-zinc-700">
                {hours.map((h) => (
                  <div key={h} className="border-b border-zinc-200/50 dark:border-zinc-700/50" style={{ height: '90px' }} />
                ))}
                {sortedEvs.map((ev) => {
                  const top = timeToPosition(ev.startTime, startHour) * 1.5
                  const duration = timeToPosition(ev.endTime, startHour) - timeToPosition(ev.startTime, startHour)
                  const height = Math.max(duration * 1.5, 24)

                  const layout = eventLayout.get(ev.id) || { colIndex: 0, totalCols: 1 }
                  const widthPct = 100 / layout.totalCols
                  const leftPct = layout.colIndex * widthPct

                  return (
                    <Popover key={ev.id}>
                      <PopoverTrigger asChild>
                        <button
                          className={`absolute px-1.5 py-1 text-left overflow-hidden border-l-2 transition-colors ${getEventStyle(ev)}`}
                          style={{
                            top: `${top}px`,
                            height: `${height}px`,
                            left: `${leftPct}%`,
                            width: `calc(${widthPct}% - 1px)`,
                            zIndex: 10
                          }}
                        >
                          <p className={`text-xs font-bold truncate leading-tight ${getEventTextClass(ev)}`}>
                            {ev.status === 'moved'
                              ? `${ev.sectionName || 'Class'} (MOVED)`
                              : ev.type === 'schedule' ? 'No session' : ev.subjectCode || ev.subjectName}
                            {ev.isRescheduled && (
                              <span className="ml-1 inline-flex px-1 text-xs font-extrabold uppercase bg-yellow-500 text-black leading-tight">
                                Moved
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            {formatTime(ev.startTime)} - {formatTime(ev.endTime)}
                          </p>
                          {ev.room && (
                            <p className={`text-xs truncate ${(ev.type === 'schedule' || ev.status === 'moved') ? 'text-zinc-300 dark:text-zinc-600' : 'text-zinc-400 dark:text-zinc-500'}`}>{ev.room}</p>
                          )}
                        </button>
                      </PopoverTrigger>
                      <PopoverContent className="w-72" align="start">
                        <EventPopoverContent event={ev} attendanceRecords={attendanceRecords} />
                      </PopoverContent>
                    </Popover>
                  )
                })}
              </div>
            )
          })}
        </div>
          </div>
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 z-20 w-10 bg-gradient-to-l from-background to-transparent md:hidden"
        />
      </div>
    </div>
  )
}

function Legend({ className }: { className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-6 mt-6 px-1 ${className || ''}`}>
      <div className="flex items-center gap-2">
        <div className="w-3 h-3 border-l-4 border-zinc-300 dark:border-l-zinc-600 bg-transparent border-dashed" />
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">Class scheduled (no session yet)</span>
      </div>
      <div className="flex items-center gap-2">
        <div className="w-3 h-3 border-l-4 border-zinc-300 dark:border-l-zinc-600 bg-zinc-50/50 dark:bg-zinc-900/10 border-dashed opacity-60" />
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">Class slot moved</span>
      </div>
      <div className="flex items-center gap-2">
        <div className="w-3 h-3 border-l-4 border-green-500 bg-green-50 dark:bg-green-950/30" />
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-500">Active Session</span>
      </div>
      <div className="flex items-center gap-2">
        <div className="w-3 h-3 border-l-4 border-zinc-400 dark:border-l-zinc-500 bg-zinc-50 dark:bg-zinc-800/30" />
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-500">Completed Session</span>
      </div>
    </div>
  )
}

function FacultySchedulePageContent() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const [view, setView] = useState('month')
  const [currentDate, setCurrentDate] = useState(new Date())
  const [currentYear, setCurrentYear] = useState(currentDate.getFullYear())
  const [currentMonth, setCurrentMonth] = useState(currentDate.getMonth())
  const [allSections, setAllSections] = useState<Section[]>([])
  const [allSessions, setAllSessions] = useState<Session[]>([])
  const [allSubjects, setAllSubjects] = useState<Subject[]>([])

  useEffect(() => {
    const cu = api.getCurrentUser()
    // Super admins are steered away from the teacher-only Schedule surface.
    // This is the one proactive schedule surface removed for admins; other
    // classroom routes remain deep-linkable under the Option A lookup policy.
    if (!cu || cu.role !== 'teacher') {
      router.push(cu?.role === 'super_admin' ? '/faculty' : '/')
      return
    }
    setUser(cu)
  }, [router])

  const handleLogout = useCallback(() => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }, [router])

  useEffect(() => {
    if (!user) return
    const fetchData = async () => {
      const [sections, sessions, subjects] = await Promise.all([
        api.getSections(),
        api.getSessions(),
        api.getSubjects(),
      ])
      setAllSections(sections)
      setAllSessions(sessions)
      setAllSubjects(subjects)
    }
    fetchData()
  }, [user])

  const subjectMap = useMemo(() => {
    const map = new Map<string, { name: string; code: string }>()
    for (const s of allSubjects) {
      map.set(s.id, { name: s.name, code: s.code })
    }
    return map
  }, [allSubjects])

  const filters = useUrlFilters(FILTER_SCHEMA)
  const { term, sectionId, subjectId, room, mode } = filters.values
  const { terms, currentTermKey } = useTerms()
  const ownSections = useMemo(() => allSections.filter((s) => s.teacherId === user?.id), [allSections, user?.id])
  const termChoices = terms.length > 0 ? terms : listTerms(ownSections.map((section) => section.semester))
  const termKey = effectiveTermKey(term, currentTermKey, sectionId)
  const termSections = useMemo(() => ownSections.filter((s) => sectionInTerm(s.semester, termKey)), [ownSections, termKey])

  const events = useMemo(() => {
    if (!user) return []
    const sections = termSections.filter(
      (s) => (!sectionId || s.id === sectionId) && (!subjectId || s.subjectId === subjectId),
    )
    const teacherSectionIds = new Set(sections.map((s) => s.id))
    const teacherSessions = allSessions.filter(
      (s) => teacherSectionIds.has(s.sectionId) && (!mode || s.mode === mode),
    )
    const range = getDateRangeForMonth(currentYear, currentMonth)
    return generateCalendarEvents(
      sections,
      teacherSessions,
      (id) => subjectMap.get(id),
      range.start,
      range.end,
    ).filter(
      // A planned meeting has no mode yet, so a mode filter shows created classes only.
      (event) => (!room || event.room === room) && (!mode || event.type === 'session'),
    )
  }, [user, currentYear, currentMonth, termSections, allSessions, subjectMap, sectionId, subjectId, room, mode])

  const distinct = (values: Array<string | undefined>) =>
    [...new Set(values.filter((value): value is string => Boolean(value)))].sort().map((value) => ({ value, label: value }))
  const calendarFilters: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'calendar-term',
      label: 'Term',
      main: true,
      value: term,
      options: termOptions(termChoices, currentTermKey ?? termChoices[0]?.key ?? null),
      onChange: (value) => filters.setFilters({ term: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'calendar-section',
      label: 'Section',
      main: true,
      value: sectionId,
      allLabel: 'All sections',
      options: termSections.map((s) => ({
        value: s.id,
        label: `${formatSectionHeading(s)} · ${subjectMap.get(s.subjectId)?.code ?? ''}`,
      })),
      onChange: (value) => filters.setFilter('sectionId', value),
    },
    {
      kind: 'select',
      id: 'calendar-subject',
      label: 'Subject',
      value: subjectId,
      allLabel: 'All subjects',
      options: [...new Set(termSections.map((s) => s.subjectId))].map((value) => ({
        value,
        label: subjectMap.get(value)?.name ?? value,
      })),
      onChange: (value) => filters.setFilters({ subjectId: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'calendar-room',
      label: 'Room',
      value: room,
      allLabel: 'All rooms',
      options: distinct([
        ...termSections.flatMap((s) => [s.room, ...s.schedule.map((slot) => slot.room)]),
        ...allSessions.filter((s) => termSections.some((own) => own.id === s.sectionId)).map((s) => s.room),
      ]),
      onChange: (value) => filters.setFilter('room', value),
    },
    {
      kind: 'select',
      id: 'calendar-mode',
      label: 'Mode',
      value: mode,
      allLabel: 'Face to face and online',
      options: [
        { value: 'in_person', label: 'Face to face' },
        { value: 'online', label: 'Online' },
      ],
      onChange: (value) => filters.setFilter('mode', value),
    },
  ]

  const [allAttendanceRecords, setAllAttendanceRecords] = useState<AttendanceRecord[]>([])

  useEffect(() => {
    if (!user) return
    const fetchData = async () => {
      const range = getDateRangeForMonth(currentYear, currentMonth)
      const startStr = formatDate(range.start)
      const endStr = formatDate(range.end)
      const records = await api.getAttendanceRecords(undefined, startStr, endStr)
      setAllAttendanceRecords(records as AttendanceRecord[])
    }
    fetchData()
  }, [user, currentYear, currentMonth])

  const attendanceRecords = allAttendanceRecords

  const goToPrev = useCallback(() => {
    if (view === 'month') {
      if (currentMonth === 0) { setCurrentYear((y) => y - 1); setCurrentMonth(11) }
      else { setCurrentMonth((m) => m - 1) }
    } else {
      const d = new Date(currentDate)
      d.setDate(d.getDate() - 7)
      setCurrentDate(d)
    }
  }, [view, currentMonth, currentDate])

  const goToNext = useCallback(() => {
    if (view === 'month') {
      if (currentMonth === 11) { setCurrentYear((y) => y + 1); setCurrentMonth(0) }
      else { setCurrentMonth((m) => m + 1) }
    } else {
      const d = new Date(currentDate)
      d.setDate(d.getDate() + 7)
      setCurrentDate(d)
    }
  }, [view, currentMonth, currentDate])

  const goToToday = useCallback(() => {
    const now = new Date()
    setCurrentDate(now)
    setCurrentYear(now.getFullYear())
    setCurrentMonth(now.getMonth())
  }, [])

  const headerLabel = useMemo(() => {
    if (view === 'month') return `${getMonthName(currentMonth)} ${currentYear}`
    const days = getWeekDays(currentDate)
    const start = days[0]
    const end = days[6]
    if (start.getMonth() === end.getMonth()) {
      return `${getMonthName(start.getMonth())} ${start.getDate()} - ${end.getDate()}, ${start.getFullYear()}`
    }
    return `${getMonthName(start.getMonth())} ${start.getDate()} - ${getMonthName(end.getMonth())} ${end.getDate()}, ${start.getFullYear()}`
  }, [view, currentMonth, currentYear, currentDate])

  if (!user) return null

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden flex flex-col md:flex-row bg-background selection:bg-golden selection:text-maroon">
      <Sidebar user={user} onLogout={handleLogout} />
      <main className="flex-1 overflow-y-auto md:overflow-hidden flex flex-col">
        <div className="p-8 md:p-12 max-w-7xl w-full mx-auto flex-1 flex flex-col md:overflow-hidden min-h-0">
          <div className="flex flex-col md:flex-row items-start md:items-end justify-between mb-8 border-b border-zinc-200 dark:border-zinc-800 pb-6 shrink-0">
            <div>
              <p className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-3">Faculty Schedule</p>
              <h1 className="text-3xl md:text-4xl font-heading font-bold text-foreground tracking-tight">{headerLabel}</h1>
            </div>
            <div className="mt-4 md:mt-0 flex items-center gap-3 shrink-0">
              <Button asChild className="rounded-none bg-maroon text-white hover:bg-maroon-dark uppercase tracking-widest font-bold text-xs h-10 px-5">
                <Link href="/faculty/sessions/create">
                  <Plus className="w-4 h-4 mr-1.5" />
                  Create Session
                </Link>
              </Button>
            </div>
          </div>

          <FilterToolbar
            className="mb-4 shrink-0"
            label="Schedule filters"
            filters={calendarFilters}
            onClearAll={filters.clearAll}
          />

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6 shrink-0">
            <Tabs value={view} onValueChange={setView}>
              <TabsList>
                <TabsTrigger value="month">
                  <CalendarDays className="w-4 h-4 mr-2" />
                  Month
                </TabsTrigger>
                <TabsTrigger value="week">
                  <Calendar className="w-4 h-4 mr-2" />
                  Week
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={goToToday}
                className="text-xs font-bold uppercase tracking-wider rounded-none px-4"
              >
                Today
              </Button>
              <div className="flex items-center border border-zinc-300 dark:border-zinc-700">
                <Button variant="ghost" size="icon" onClick={goToPrev} className="rounded-none h-8 w-8 border-r border-zinc-300 dark:border-zinc-700">
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <Button variant="ghost" size="icon" onClick={goToNext} className="rounded-none h-8 w-8">
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col md:overflow-hidden">
            {view === 'month' ? (
              events.length === 0 ? (
                <div className="border border-dashed border-zinc-300 dark:border-zinc-700 p-16 text-center bg-zinc-50 dark:bg-zinc-900/20 shrink-0">
                  <CalendarDays className="w-12 h-12 text-zinc-300 dark:text-zinc-600 mx-auto mb-4" />
                  <p className="text-xl font-heading font-bold text-zinc-400 mb-2">NO SCHEDULED CLASSES</p>
                  <p className="text-xs uppercase tracking-widest text-zinc-500 mb-6">No classes or sessions scheduled for this month.</p>
                  <Button asChild variant="outline" className="rounded-none text-xs font-bold uppercase tracking-wider">
                    <Link href="/faculty/sessions/create"><Plus className="w-3.5 h-3.5 mr-1.5" />Create a Session</Link>
                  </Button>
                </div>
              ) : (
                <MonthView key={`${currentYear}-${currentMonth}`} year={currentYear} month={currentMonth} events={events} attendanceRecords={attendanceRecords} />
              )
            ) : (
              events.length === 0 ? (
                <div className="border border-dashed border-zinc-300 dark:border-zinc-700 p-16 text-center bg-zinc-50 dark:bg-zinc-900/20 shrink-0">
                  <Calendar className="w-12 h-12 text-zinc-300 dark:text-zinc-600 mx-auto mb-4" />
                  <p className="text-xl font-heading font-bold text-zinc-400 mb-2">NO SCHEDULED CLASSES</p>
                  <p className="text-xs uppercase tracking-widest text-zinc-500 mb-6">No classes scheduled for this week.</p>
                  <Button asChild variant="outline" className="rounded-none text-xs font-bold uppercase tracking-wider">
                    <Link href="/faculty/sessions/create"><Plus className="w-3.5 h-3.5 mr-1.5" />Create a Session</Link>
                  </Button>
                </div>
              ) : (
                <WeekView date={currentDate} events={events} attendanceRecords={attendanceRecords} />
              )
            )}
          </div>

          <Legend className="shrink-0" />
        </div>
      </main>
    </div>
  )
}

const FILTER_SCHEMA = {
  term: { defaultValue: '' },
  sectionId: { defaultValue: '' },
  subjectId: { defaultValue: '' },
  room: { defaultValue: '' },
  mode: { defaultValue: '', allowed: ['in_person', 'online'] },
} as const

export default function FacultySchedulePage() {
  return (
    <Suspense fallback={null}>
      <FacultySchedulePageContent />
    </Suspense>
  )
}
