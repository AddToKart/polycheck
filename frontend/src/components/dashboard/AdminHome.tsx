'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import {
  Activity,
  ArrowRight,
  BookOpen,
  CalendarCheck,
  CalendarX2,
  CircleCheck,
  ClipboardCheck,
  Clock,
  DoorOpen,
  Gavel,
  History,
  Inbox,
  LineChart,
  ListChecks,
  Percent,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react'
import type { AdminClassState, AdminOverview, AdminTodayClass, DashboardOverview, Room, RoomLiveStatus, RoomStatusEntry } from '@polycheck/shared'
import { getRecentCampusDateRange } from '@polycheck/shared'
import { describeAuditAction, formatDisplayDate, formatTimeRange, sectionCourseLabel } from '@polycheck/shared/utils'
import { api } from '@/lib/api-client'
import {
  activityOutcomeLabel,
  activityOutcomeTone,
  buildAccountSplits,
  formatHealthTimestamp,
  formatRelativeTime,
  summarizeAdminHealth,
} from '@/lib/admin-overview'
import { ROOM_STATUS_LABELS, ROOM_STATUS_STYLES, bookingWho } from '@/lib/room-status'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader, StatusTabs, SummaryStrip } from '@/components/list/ListParts'
import { Panel } from '@/components/layout/Panel'
import { DailyRateChart } from '@/components/charts/DailyRateChart'
import { MarkBreakdown } from '@/components/charts/MarkBreakdown'
import { EmptyState, LiveDot, Monogram, RateMeter } from '@/components/visual/visual'
import { LoadingSpinner } from '@/lib/hooks'
import { useRemembered } from '@/lib/remembered'

/** The page keeps itself current while someone is watching it. */
const REFRESH_MS = 30_000
const TREND_DAYS = 14
const CLASSES_SHOWN = 8

const OUTCOME_STYLES: Record<string, string> = {
  success: 'border-green-300 bg-green-50 text-green-700 dark:border-green-900 dark:bg-green-950/30 dark:text-green-300',
  danger: 'border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300',
  neutral: 'border-zinc-300 bg-zinc-50 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300',
}

const ROOM_ORDER: RoomLiveStatus[] = ['available', 'occupied', 'reserved', 'inactive']

/** Each mark with the color its badge uses everywhere else. */
const ATTENDANCE_MARKS = [
  { key: 'present', label: 'Present', bar: 'bg-golden' },
  { key: 'late', label: 'Late', bar: 'bg-maroon dark:bg-red-400' },
  { key: 'incomplete', label: 'Incomplete', bar: 'bg-amber-600' },
  { key: 'absent', label: 'Absent', bar: 'bg-maroon-dark dark:bg-red-700' },
  { key: 'excused', label: 'Excused', bar: 'bg-golden-dark' },
  { key: 'pending', label: 'Not yet marked', bar: 'bg-zinc-400' },
  { key: 'disputed', label: 'Disputed', bar: 'bg-orange-600' },
] as const

const STATE_LABELS: Record<AdminClassState, string> = { running: 'In progress', not_started: 'Not started', ended: 'Ended' }

const quietLink =
  'inline-flex items-center gap-1 text-xs font-semibold text-maroon underline-offset-2 hover:underline dark:text-golden'

function MoreLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className={quietLink}>
      {children}
      <ArrowRight className="h-3 w-3" aria-hidden="true" />
    </Link>
  )
}

/** What the day's classes say, in one sentence. A held class is running or has ended. */
export function classSentence(held: number, created: number, running: number, otherDay = 0) {
  const today = todaySentence(held, created, running - otherDay)
  if (otherDay <= 0) return today
  return `${today} ${otherDay} ${otherDay === 1 ? 'class dated another day is' : 'classes dated other days are'} still running.`
}

function todaySentence(held: number, created: number, running: number) {
  if (created === 0) return 'No class meetings were created for today.'
  if (held === 0) return `${created} class ${created === 1 ? 'meeting is' : 'meetings are'} set for today and none has started.`
  if (running === 0) {
    if (held < created) return `${held} of today’s ${created} classes ${held === 1 ? 'has' : 'have'} ended.`
    return created === 1 ? 'Today’s only class has ended.' : `All ${created} classes today have ended.`
  }
  return `${held} of today’s ${created} classes ${held === 1 ? 'has' : 'have'} started; ${running} ${running === 1 ? 'is' : 'are'} running now.`
}

/** "6:00" over "PM", for a start time written as 18:00. */
export function clockParts(time: string) {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  return { clock: `${hours % 12 === 0 ? 12 : hours % 12}:${String(minutes).padStart(2, '0')}`, half: hours < 12 ? 'AM' : 'PM' }
}

function ClassRow({ item, index }: { item: AdminTodayClass; index: number }) {
  const share = item.classSize > 0 ? Math.round((item.checkedIn / item.classSize) * 100) : 0
  const running = item.state === 'running'
  const start = clockParts(item.startTime)
  return (
    <li
      className="reveal lift-row grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[auto_minmax(0,1.5fr)_minmax(0,1fr)_minmax(12.5rem,1.1fr)_auto]"
      style={{ '--reveal-index': index } as CSSProperties}
    >
      <span
        aria-hidden="true"
        className={`flex w-14 flex-col items-center py-1.5 leading-tight ${
          running ? 'bg-maroon-dark text-golden' : 'border border-zinc-200 text-foreground dark:border-zinc-700'
        }`}
      >
        <span className="font-heading text-base font-bold tabular-nums">{start.clock}</span>
        <span className="text-[10px] font-bold tracking-widest opacity-70">{start.half}</span>
      </span>
      <div className="min-w-0">
        <p className="break-words text-sm font-bold text-foreground">{item.subjectName}</p>
        <p className="break-words text-xs text-zinc-600 dark:text-zinc-400">
          {[`Section ${item.sectionName}`, sectionCourseLabel(item.course), item.teacherName].filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className="col-span-2 min-w-0 text-xs text-zinc-600 md:col-span-1 dark:text-zinc-400">
        <p className="font-semibold text-foreground">{formatTimeRange(item.startTime, item.endTime)}</p>
        {item.otherDate ? <p className="font-semibold text-foreground">Dated {formatDisplayDate(item.otherDate)}</p> : null}
        <p className="break-words">{item.mode === 'online' ? 'Online' : (item.room ?? 'No room recorded')}</p>
      </div>
      <div className="col-span-2 min-w-0 md:col-span-1">
        <p className="flex items-center justify-between gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 whitespace-nowrap font-bold ${running ? 'bg-golden px-1.5 py-0.5 text-maroon-dark' : 'text-zinc-600 dark:text-zinc-400'}`}
          >
            {running ? <LiveDot className="text-maroon-dark dark:text-maroon-dark" /> : null}
            {item.state === 'ended' ? <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" /> : null}
            {item.state === 'not_started' ? <Clock className="h-3.5 w-3.5" aria-hidden="true" /> : null}
            {STATE_LABELS[item.state]}
          </span>
          <span className="whitespace-nowrap tabular-nums text-foreground">
            {item.state === 'not_started' ? '' : `${item.checkedIn} of ${item.classSize} checked in`}
          </span>
        </p>
        <RateMeter rate={item.state === 'not_started' ? 0 : share} className="mt-1.5" />
      </div>
      <Button asChild size="sm" variant="outline" className="col-span-2 justify-self-start max-md:min-h-11 md:col-span-1 md:justify-self-end">
        <Link href={`/faculty/sessions/${item.sessionId}`} aria-label={`View ${item.subjectName}, section ${item.sectionName}`}>
          View
        </Link>
      </Button>
    </li>
  )
}

/** The administrator's home watches today: classes, attendance, rooms and what is waiting. */
export function AdminHome() {
  const [overview, setOverview] = useRemembered<AdminOverview | null>('admin-home:overview', null)
  // `undefined` is still loading; `null` could not load.
  const [rooms, setRooms] = useRemembered<RoomStatusEntry[] | null | undefined>('admin-home:rooms', undefined)
  const [catalog, setCatalog] = useRemembered<Room[]>('admin-home:catalog', [])
  const [trend, setTrend] = useRemembered<DashboardOverview['trends'] | null | undefined>('admin-home:trend', undefined)
  const [classTab, setClassTab] = useState('')
  const [showAllClasses, setShowAllClasses] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const startedRef = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    // Rooms and the trend are extra: the page still works when either cannot load.
    void Promise.resolve()
      .then(() => api.getRoomStatuses())
      .then(setRooms)
      .catch(() => setRooms(null))
    void Promise.resolve()
      .then(() => api.getRooms(true))
      .then(setCatalog)
      .catch(() => undefined)
    void Promise.resolve()
      .then(() => api.getDashboardOverview(getRecentCampusDateRange(TREND_DAYS)))
      .then((result) => setTrend(result.trends))
      .catch(() => setTrend(null))
    try {
      setOverview(await api.getAdminOverview())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load the administration overview')
    } finally {
      setLoading(false)
    }
  }, [setOverview, setRooms, setCatalog, setTrend])

  useEffect(() => {
    // One request per mount even under React StrictMode's double-invoked effects.
    if (!startedRef.current) {
      startedRef.current = true
      void load()
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  if (loading && !overview) return <LoadingSpinner className="min-h-[400px]" />

  if (error && !overview) {
    return (
      <div role="alert" className="border border-red-300 bg-red-50 p-8 text-center dark:border-red-900 dark:bg-red-950/30">
        <p className="text-sm font-bold text-red-700 dark:text-red-300">The administration overview couldn’t load</p>
        <p className="mt-2 text-sm text-red-700/80 dark:text-red-300/80">{error}</p>
        <Button className="mt-5" onClick={() => void load()}>
          Try Again
        </Button>
      </div>
    )
  }

  const counts = overview?.counts
  const monitoring = overview?.monitoring
  const health = overview ? summarizeAdminHealth(overview.health) : null
  const accountSplits = counts ? buildAccountSplits(counts) : []
  const recentActivity = overview?.recentActivity ?? []
  const today = monitoring?.attendanceToday
  const attendedToday = today ? today.present + today.late : 0
  const countedToday = today ? attendedToday + today.incomplete + today.absent : 0
  const rate = countedToday > 0 ? Math.round((attendedToday / countedToday) * 100) : null
  const totalMarks = today ? Object.values(today).reduce((sum, value) => sum + value, 0) : 0
  const roomCount = (status: RoomLiveStatus) => rooms?.filter((room) => room.status === status).length ?? 0
  const roomName = (id: string) => catalog.find((room) => room.id === id)?.code ?? 'A room'
  const busyRooms = rooms?.filter((room) => room.status === 'occupied' || room.status === 'reserved') ?? []
  const waiting =
    (counts?.pendingDisputes ?? 0) +
    (monitoring?.pendingExcuses ?? 0) +
    (monitoring?.subjectsAwaitingApproval ?? 0)
  const scope = overview?.scope === 'department' ? `${overview.department ?? 'Department'} scope` : 'Institution-wide'

  // Servers before today's class list still send the running ones.
  const classes: AdminTodayClass[] =
    monitoring?.todayClasses ?? (monitoring?.liveClasses ?? []).map((item) => ({ ...item, state: 'running' }))
  const inState = (state: string) => classes.filter((item) => !state || item.state === state)
  const listed = inState(classTab)
  const visibleClasses = showAllClasses ? listed : listed.slice(0, CLASSES_SHOWN)

  return (
    <>
      <PageHeader
        title="Monitoring"
        description={`${monitoring ? `${formatDisplayDate(monitoring.date)} · ` : ''}${scope}`}
        live="Live · updates every 30 seconds"
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
              Refresh
            </Button>
            <Button asChild>
              <Link href="/faculty/reports">Attendance Reports</Link>
            </Button>
          </>
        }
      />

      {error ? (
        <p role="alert" className="mb-4 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </p>
      ) : null}

      <div className="mb-5">
        <SummaryStrip
          label="Today at a glance"
          figures={[
            {
              label: 'Attendance today',
              value: rate === null ? '—' : `${rate}%`,
              caption: countedToday > 0 ? `${attendedToday} of ${countedToday} marks attended` : 'No decided marks yet',
              icon: <Percent />,
              hero: true,
            },
            {
              label: 'Classes running now',
              value: counts?.activeSessions ?? 0,
              caption: 'Taking attendance',
              icon: <Activity />,
              href: '#todays-classes',
            },
            {
              label: 'Classes today',
              value: monitoring ? monitoring.classesToday : '—',
              caption: monitoring ? `${monitoring.classesHeldToday} started or ended` : undefined,
              icon: <CalendarCheck />,
              meter: monitoring && monitoring.classesToday > 0 ? (monitoring.classesHeldToday / monitoring.classesToday) * 100 : false,
            },
            {
              label: 'Rooms in use',
              value: rooms ? `${roomCount('occupied')}/${rooms.length - roomCount('inactive')}` : '—',
              caption: rooms ? `${roomCount('reserved')} scheduled, not started` : rooms === null ? 'Unavailable' : 'Checking…',
              icon: <DoorOpen />,
              href: '/faculty/rooms',
            },
            { label: 'Waiting for review', value: waiting, caption: 'Disputes, excuses and subjects', icon: <Inbox />, href: '#waiting-review' },
          ]}
        />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <Panel
            title="Today’s classes"
            id="todays-classes"
            icon={<CalendarCheck />}
            description={
              monitoring
                ? classSentence(
                    monitoring.classesHeldToday,
                    monitoring.classesToday,
                    inState('running').length,
                    inState('running').filter((item) => item.otherDate).length,
                  )
                : undefined
            }
            flush
          >
            <StatusTabs
              label="Class state"
              value={classTab}
              onChange={(value) => {
                setClassTab(value)
                setShowAllClasses(false)
              }}
              tabs={[
                { value: '', label: 'All', count: classes.length },
                { value: 'running', label: 'In progress', count: inState('running').length },
                { value: 'not_started', label: 'Not started', count: inState('not_started').length },
                { value: 'ended', label: 'Ended', count: inState('ended').length },
              ]}
              className="px-2"
            />
            {listed.length === 0 ? (
              <EmptyState
                icon={<CalendarX2 />}
                title={classTab === 'running' ? 'No class is running right now' : 'No classes to show here'}
                message={
                  classes.length === 0
                    ? 'Classes appear here the moment a professor creates today’s meeting.'
                    : 'Choose another tab to see the rest of today’s classes.'
                }
              >
                {classes.length === 0 ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href="/faculty/class-schedules">Open Class Schedules</Link>
                  </Button>
                ) : null}
              </EmptyState>
            ) : (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {visibleClasses.map((item, index) => (
                  <ClassRow key={item.sessionId} item={item} index={index} />
                ))}
              </ul>
            )}
            {listed.length > CLASSES_SHOWN ? (
              <button
                type="button"
                onClick={() => setShowAllClasses((value) => !value)}
                className="w-full border-t border-zinc-200 px-4 py-2.5 text-xs font-semibold text-maroon hover:bg-zinc-50 dark:border-zinc-800 dark:text-golden dark:hover:bg-zinc-800"
              >
                {showAllClasses ? 'Show fewer' : `Show all ${listed.length} classes`}
              </button>
            ) : null}
          </Panel>

          <Panel
            title="Attendance rate, last 14 days"
            id="attendance-trend"
            icon={<LineChart />}
            description="Present and late out of every decided mark, by day."
            actions={<MoreLink href="/faculty/reports">Full reports</MoreLink>}
          >
            {trend ? (
              <DailyRateChart days={trend} label="Attendance rate for each of the last 14 days" />
            ) : trend === undefined ? (
              <div role="status">
                <span className="sr-only">Loading the trend</span>
                <span aria-hidden="true" className="skeleton block h-40 w-full" />
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-zinc-500">The trend is unavailable right now.</p>
            )}
          </Panel>

          <Panel
            title="Recent administrative activity"
            id="recent-activity"
            icon={<History />}
            actions={<MoreLink href="/faculty/audit-logs">Full log</MoreLink>}
            flush
          >
            {recentActivity.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-zinc-600 dark:text-zinc-400">No administrative activity yet</p>
            ) : (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {recentActivity.slice(0, 6).map((entry) => (
                  <li key={entry.id} className="lift-row flex items-start gap-3 px-4 py-2.5">
                    <Monogram name={entry.actorName ?? 'System'} size="sm" className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground">{entry.summary ?? describeAuditAction(entry.action)}</p>
                      <p className="break-words text-xs text-zinc-600 dark:text-zinc-400">
                        {[entry.actorName, formatRelativeTime(entry.createdAt), entry.context].filter(Boolean).join(' · ')}
                      </p>
                      {entry.flag ? (
                        <p className={`mt-0.5 text-xs font-bold ${entry.severity === 'critical' ? 'text-red-700 dark:text-red-300' : 'text-golden-ink dark:text-golden-dark'}`}>
                          {entry.flag}
                        </p>
                      ) : null}
                    </div>
                    <Badge variant="outline" className={OUTCOME_STYLES[activityOutcomeTone(entry.outcome)]}>
                      {activityOutcomeLabel(entry.outcome)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-5">
          <Panel
            title="Marks today"
            id="marks-today"
            icon={<ListChecks />}
            description={totalMarks > 0 ? `${totalMarks} marks across today’s classes` : 'No marks yet today'}
          >
            <MarkBreakdown marks={ATTENDANCE_MARKS.map((mark) => ({ ...mark, value: today?.[mark.key] ?? 0 }))} />
          </Panel>

          <Panel title="Waiting for review" id="waiting-review" icon={<Inbox />} flush>
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {[
                { label: 'Disputes', note: 'Professors review these', count: counts?.pendingDisputes, icon: <Gavel />, href: undefined },
                { label: 'Excuse requests', note: 'Professors review these', count: monitoring?.pendingExcuses, icon: <ClipboardCheck />, href: undefined },
                {
                  label: 'Subjects to approve',
                  note: 'Added by professors',
                  count: monitoring?.subjectsAwaitingApproval,
                  icon: <BookOpen />,
                  href: '/faculty/subjects?view=waiting',
                },
              ].map((item) => {
                const some = (item.count ?? 0) > 0
                const body = (
                  <>
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center [&_svg]:h-4 [&_svg]:w-4 ${
                        some ? 'bg-golden text-maroon-dark' : 'bg-maroon/[0.07] text-maroon dark:bg-golden/10 dark:text-golden'
                      }`}
                    >
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{item.label}</span>
                      <span className="block text-xs text-zinc-500 dark:text-zinc-400">{item.note}</span>
                    </span>
                    <span className={`font-heading text-2xl font-bold tabular-nums ${some ? 'text-foreground' : 'text-zinc-400 dark:text-zinc-600'}`}>
                      {item.count ?? '—'}
                    </span>
                    {item.href ? <ArrowRight className="h-4 w-4 text-zinc-400" aria-hidden="true" /> : <span className="w-4" />}
                  </>
                )
                return (
                  <li key={item.label}>
                    {item.href ? (
                      <Link href={item.href} className="lift-row flex items-center gap-3 px-4 py-2.5 text-sm">
                        {body}
                      </Link>
                    ) : (
                      <div className="flex items-center gap-3 px-4 py-2.5 text-sm">{body}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          </Panel>

          <Panel title="Rooms right now" id="rooms-now" icon={<DoorOpen />} actions={<MoreLink href="/faculty/rooms">Open Rooms</MoreLink>} flush>
            {rooms ? (
              <>
                <ul className="grid grid-cols-4 gap-px border-b border-zinc-200 bg-zinc-200 dark:border-zinc-800 dark:bg-zinc-800">
                  {ROOM_ORDER.map((status) => (
                    <li key={status} className="flex flex-col items-center gap-1 bg-white py-3 dark:bg-zinc-900">
                      <span className="font-heading text-2xl font-bold tabular-nums">{roomCount(status)}</span>
                      <span className={`px-1.5 py-0.5 text-xs font-bold ${ROOM_STATUS_STYLES[status]}`}>{ROOM_STATUS_LABELS[status]}</span>
                    </li>
                  ))}
                </ul>
                {busyRooms.length === 0 ? (
                  <p className="px-4 py-4 text-center text-sm text-zinc-600 dark:text-zinc-400">No room is in use or scheduled.</p>
                ) : (
                  <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {busyRooms.slice(0, 5).map((room) => {
                      const booking = room.current ?? room.next
                      return (
                        <li key={room.roomId} className="px-4 py-2.5 text-sm">
                          <p className="flex items-center justify-between gap-2">
                            <span className="font-bold">{roomName(room.roomId)}</span>
                            <span className={`px-1.5 py-0.5 text-xs font-bold ${ROOM_STATUS_STYLES[room.status]}`}>{ROOM_STATUS_LABELS[room.status]}</span>
                          </p>
                          {booking ? (
                            <p className="text-xs text-zinc-600 dark:text-zinc-400">
                              {formatTimeRange(booking.startTime, booking.endTime)} · {bookingWho(booking)}
                            </p>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </>
            ) : (
              <p className="px-4 py-6 text-sm text-zinc-600 dark:text-zinc-400">Room status is unavailable right now.</p>
            )}
          </Panel>

          <Panel title="Accounts" id="accounts" icon={<Users />} actions={<MoreLink href="/faculty/users">Manage Users</MoreLink>} flush>
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {accountSplits.map((split) => (
                <li key={split.key} className="px-4 py-2.5 text-sm">
                  <p className="flex items-center justify-between gap-3">
                    <span className="text-zinc-700 dark:text-zinc-300">{split.label}</span>
                    <span className="tabular-nums">
                      {split.active.toLocaleString()} active · {split.inactive.toLocaleString()} disabled
                    </span>
                  </p>
                  <RateMeter
                    rate={split.active + split.inactive > 0 ? (split.active / (split.active + split.inactive)) * 100 : 0}
                    className="mt-1.5 h-1"
                  />
                </li>
              ))}
              {accountSplits.length === 0 ? <li className="px-4 py-2 text-sm text-zinc-500">Account counts are unavailable right now.</li> : null}
            </ul>
          </Panel>

          <Panel title="System Health" id="system-health" icon={<ShieldCheck />} actions={<MoreLink href="/faculty/server-status">View server status</MoreLink>}>
            {health && overview ? (
              <>
                <p role="status" className="sr-only">
                  {health.statusLine}
                </p>
                <p className="flex items-center gap-2.5 text-sm font-bold text-foreground">
                  {health.services.every((service) => service.ok) ? <LiveDot /> : <span aria-hidden="true" className="h-2 w-2 bg-red-600" />}
                  {health.label}
                </p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  {health.services.map((service) => `${service.label} ${service.ok ? 'connected' : 'unavailable'}`).join(' · ')}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Checked {formatHealthTimestamp(overview.health.timestamp)}</p>
              </>
            ) : (
              <p className="text-sm text-zinc-500">Health data is unavailable.</p>
            )}
          </Panel>
        </div>
      </div>
    </>
  )
}
