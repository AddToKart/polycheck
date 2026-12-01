'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, BookOpen, CalendarCheck, CalendarX2, ClipboardCheck, Gavel, History, Inbox, LineChart, Percent, Users } from 'lucide-react'
import type { CalendarEvent, DashboardOverview, Section, StudentAtRisk, Subject, User } from '@polycheck/shared'
import {
  formatDateTime,
  formatDisplayDate,
  formatSectionHeading,
  formatTimeRange,
  getRecentCampusDateRange,
  parseTerm,
} from '@polycheck/shared/utils'
import { api } from '@/lib/api-client'
import { buildTrendSegments, stackedTrendTotal, summarizeTrends } from '@/lib/dashboard-trends'
import { isCancellationShapedError } from '@/lib/abort-errors'
import { useScheduleMode } from '@/lib/hooks/use-schedule-mode'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageHeader, SummaryStrip } from '@/components/list/ListParts'
import { Panel } from '@/components/layout/Panel'
import { DailyRateChart } from '@/components/charts/DailyRateChart'
import { NowCard, campusMinutes, type TodayClass } from '@/components/dashboard/NowCard'
import { clockParts } from '@/components/dashboard/AdminHome'
import { CodeTile, EmptyState, LiveDot, Monogram } from '@/components/visual/visual'
import StatusBadge from '@/components/StatusBadge'
import { StudentsAtRiskCard } from '@/components/faculty/StudentsAtRiskCard'
import { LoadingSpinner } from '@/lib/hooks'
import { useRemembered } from '@/lib/remembered'

const campusDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const campusDate = (date = new Date()) => {
  const parts = new Map(campusDateFormatter.formatToParts(date).map((part) => [part.type, part.value]))
  return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`
}

type DashboardPeriod = '7d' | '30d' | 'semester' | 'custom'

const DASHBOARD_PERIODS: { value: DashboardPeriod; label: string }[] = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'semester', label: 'This semester' },
  { value: 'custom', label: 'Custom' },
]

const SECTIONS_SHOWN = 6
const quietLink =
  'inline-flex items-center gap-1 text-xs font-semibold text-maroon underline-offset-2 hover:underline dark:text-golden'

export function ProfessorHome({ user }: { user: User }) {
  const adminManaged = useScheduleMode()
  const [sections, setSections, sectionsKnown] = useRemembered<Section[]>('professor-home:sections', [])
  const [todayEvents, setTodayEvents] = useRemembered<CalendarEvent[]>(`professor-home:today:${campusDate()}`, [])
  const [allSubjects, setAllSubjects] = useRemembered<Subject[]>('professor-home:subjects', [])
  const [loading, setLoading] = useState(true)
  const [overviewFailed, setOverviewFailed] = useState(false)
  const [period, setPeriod] = useState<DashboardPeriod>('30d')
  const [customFrom, setCustomFrom] = useState(() => getRecentCampusDateRange(7).startDate)
  const [customTo, setCustomTo] = useState(() => getRecentCampusDateRange(1).endDate)
  const [riskSectionId, setRiskSectionId] = useState('')
  const [atRisk, setAtRisk, riskKnown] = useRemembered<StudentAtRisk[]>(`professor-home:at-risk:${riskSectionId}`, [])
  const [riskLoading, setRiskLoading] = useState(true)
  const [riskError, setRiskError] = useState('')
  const [riskRetryKey, setRiskRetryKey] = useState(0)

  // "This semester" is the term itself; the other choices are dates.
  const reporting = useMemo(() => {
    if (period === 'semester') return { term: 'current' }
    if (period === 'custom') return { startDate: customFrom, endDate: customTo }
    return getRecentCampusDateRange(period === '7d' ? 7 : 30)
  }, [period, customFrom, customTo])

  // The figures for another period replace these when they arrive.
  const [overview, setOverview] = useRemembered<DashboardOverview | null>(
    `professor-home:overview:${JSON.stringify(reporting)}`,
    null,
    { keepPrevious: true },
  )

  useEffect(() => {
    let cancelled = false
    const fetchData = async () => {
      const todayStr = campusDate()
      try {
        const [allSects, subjects, evs] = await Promise.all([
          api.getSections(),
          api.getSubjects(),
          api.getCalendarEvents(user.id, todayStr, todayStr),
        ])
        if (cancelled) return
        setAllSubjects(subjects)
        setTodayEvents(evs.sort((a, b) => a.startTime.localeCompare(b.startTime)))
        setSections(allSects.filter((section) => section.teacherId === user.id))
      } catch (error) {
        if (!cancelled && !isCancellationShapedError(error)) {
          console.error('Failed to load professor dashboard data', error)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    fetchData()
    return () => {
      cancelled = true
    }
  }, [user.id, setSections, setAllSubjects, setTodayEvents])

  useEffect(() => {
    let cancelled = false
    if ('startDate' in reporting) {
      if (!reporting.startDate || !reporting.endDate || reporting.endDate < reporting.startDate) return
    }
    void api
      .getDashboardOverview(reporting)
      .then((nextOverview) => {
        if (!cancelled) setOverview(nextOverview)
      })
      .catch((error) => {
        if (!cancelled && !isCancellationShapedError(error)) {
          console.error('Failed to load dashboard overview', error)
        }
        if (!cancelled) setOverviewFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [user.id, reporting, setOverview])

  // Waiting requests, whatever term they come from.
  const [pendingExcuses, setPendingExcuses] = useState<number | null>(null)
  useEffect(() => {
    let cancelled = false
    Promise.resolve()
      .then(() => api.getExcusePage({ state: 'pending', term: 'all', pageSize: 1 }))
      .then((result) => !cancelled && setPendingExcuses(result.statusCounts.pending))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [user.id])

  useEffect(() => {
    let cancelled = false
    setRiskLoading(true)
    setRiskError('')
    void api
      .getAtRiskStudents({ limit: 8, sectionId: riskSectionId || undefined })
      .then((students) => {
        if (cancelled) return
        // The endpoint returns worst-first rows, filling the limit with
        // on-track students when few are at risk. Keep the widget actionable:
        // below/at-risk students plus anyone within two absences of the line.
        setAtRisk(
          students.filter((student) => {
            if (student.status === 'below_threshold' || student.status === 'at_risk') return true
            if (student.status !== 'on_track') return false
            return (student.absencesBeforeBelowThreshold ?? Number.POSITIVE_INFINITY) <= 2
          }),
        )
      })
      .catch((error) => {
        if (!cancelled) {
          setRiskError(error instanceof Error ? error.message : 'The at-risk list could not load.')
        }
      })
      .finally(() => {
        if (!cancelled) setRiskLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [user.id, riskSectionId, riskRetryKey, setAtRisk])

  const subjectMap = useMemo(() => {
    const map = new Map<string, Subject>()
    for (const s of allSubjects) map.set(s.id, s)
    return map
  }, [allSubjects])

  const sectionMap = useMemo(() => {
    const map = new Map<string, Section>()
    for (const section of sections) map.set(section.id, section)
    return map
  }, [sections])

  const periodTotals = useMemo(() => summarizeTrends(overview?.trends), [overview?.trends])
  const trendSegments = buildTrendSegments(periodTotals)
  const stackedRecords = stackedTrendTotal(periodTotals)
  const countedRecords = periodTotals.present + periodTotals.late + periodTotals.absent + periodTotals.incomplete
  const periodRate = countedRecords > 0 ? Math.round(((periodTotals.present + periodTotals.late) / countedRecords) * 100) : 0

  // Wait for the figures too, so the page never shows zeros that are not real.
  if ((loading && !sectionsKnown) || (!overview && !overviewFailed)) {
    return <div data-tour-loading><LoadingSpinner size="lg" /></div>
  }

  // ── Empty state when teacher has no sections yet ──
  if (sections.length === 0) {
    return (
      <div className="py-10">
        <EmptyState
          icon={<BookOpen />}
          title={adminManaged ? 'No classes assigned yet' : 'No Subjects Assigned Yet'}
          message={
            adminManaged
              ? 'Your administrator has not assigned classes yet. They appear here once your schedule is uploaded.'
              : 'You have no sections assigned for this semester. Create a subject and add a section to get started with attendance tracking.'
          }
          className="mx-auto max-w-xl border border-dashed border-zinc-300 bg-white py-14 dark:border-zinc-700 dark:bg-zinc-900"
        >
          {adminManaged ? null : (
            <Button asChild>
              <Link href="/faculty/subjects/create">Create Subject</Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link href="/faculty/subjects">View All Subjects</Link>
          </Button>
        </EmptyState>
      </div>
    )
  }

  const waiting = [
    { label: 'Disputes to review', count: overview?.counts.pendingDisputes ?? null, href: '/faculty/disputes', icon: <Gavel /> },
    { label: 'Excuse requests to review', count: pendingExcuses, href: '/faculty/excuses', icon: <ClipboardCheck /> },
  ]
  const periodLabel =
    period !== 'semester'
      ? overview?.trendRange
        ? `${formatDisplayDate(overview.trendRange.startDate)} to ${formatDisplayDate(overview.trendRange.endDate)}`
        : ''
      : overview?.appliedTerm
        ? (parseTerm(overview.appliedTerm)?.label ?? 'This semester')
        : 'This semester'

  const startedToday = todayEvents.filter((event) => event.status === 'active' || event.status === 'completed').length
  const runningNow = todayEvents.find((event) => event.status === 'active' && event.type === 'session')
  const toReview = (overview?.counts.pendingDisputes ?? 0) + (pendingExcuses ?? 0)
  const spotlight: TodayClass[] = todayEvents
    .filter((event) => event.status !== 'moved')
    .map((event) => {
      const eventSection = sectionMap.get(event.sectionId)
      return {
        id: event.id,
        title: event.subjectName,
        detail: eventSection ? formatSectionHeading(eventSection) : `Section ${event.sectionName}`,
        room: event.room,
        startTime: event.startTime,
        endTime: event.endTime,
        state: event.status === 'active' ? 'running' : event.status === 'completed' ? 'done' : 'waiting',
        href: event.type === 'session' ? `/faculty/sessions/${event.id}` : `/faculty/sessions/create?sectionId=${event.sectionId}`,
      }
    })
  const hour = Math.floor(campusMinutes() / 60)
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'

  return (
    <>
      <PageHeader
        title="Faculty Dashboard"
        eyebrow={greeting}
        description={`${user.fullName} · ${formatDisplayDate(campusDate(), { weekday: true })}`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/faculty/sessions">All sessions</Link>
            </Button>
            <Button asChild>
              <Link href={runningNow ? `/faculty/sessions/${runningNow.id}` : '/faculty/sessions/create'}>
                {runningNow ? 'Open the class in progress' : 'New session'}
              </Link>
            </Button>
          </>
        }
      />

      <NowCard
        classes={spotlight}
        runningAction="Go to this class"
        nextAction="Get this class ready"
        rest={{ href: '/faculty/schedule', label: 'See my schedule' }}
        className="mb-5"
      />

      <div className="mb-5">
        <SummaryStrip
          label="My classes"
          figures={[
            {
              label: 'Attendance rate',
              value: countedRecords > 0 ? `${periodRate}%` : '—',
              caption: periodLabel || 'This period',
              icon: <Percent />,
              hero: true,
            },
            {
              label: 'Sessions Today',
              value: overview?.counts.sessionsToday ?? 0,
              caption: `${startedToday} of ${todayEvents.length} scheduled have started`,
              icon: <CalendarCheck />,
              href: '/faculty/sessions',
            },
            { label: 'My Subjects', value: overview?.counts.subjects ?? 0, icon: <BookOpen />, href: '/faculty/subjects' },
            // Students are listed per section: the section list on this page.
            { label: 'My Students', value: overview?.counts.students ?? 0, icon: <Users />, href: '#my-sections' },
            {
              label: 'Disputes',
              value: overview?.counts.pendingDisputes ?? 0,
              caption: toReview > 0 ? `${toReview} requests waiting in all` : 'Nothing waiting',
              icon: <Inbox />,
              href: '/faculty/disputes',
            },
          ]}
        />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          {/* Today's classes come first: this is what is monitored now. */}
          <Panel title="Today's Schedule" id="today" icon={<CalendarCheck />} flush>
            {todayEvents.length === 0 ? (
              <EmptyState icon={<CalendarX2 />} title="No classes scheduled for today" />
            ) : (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {todayEvents.map((ev) => {
                  const eventSection = sectionMap.get(ev.sectionId)
                  const sectionLabel = eventSection ? formatSectionHeading(eventSection) : `Section ${ev.sectionName}`
                  const isActive = ev.status === 'active'
                  const isCompleted = ev.status === 'completed'
                  const isMoved = ev.status === 'moved'
                  // A class that was already created opens its own page; a planned meeting is created first.
                  const href =
                    ev.type === 'session' ? `/faculty/sessions/${ev.id}` : `/faculty/sessions/create?sectionId=${ev.sectionId}`
                  return (
                    <li
                      key={ev.id}
                      className={`lift-row flex flex-wrap items-center justify-between gap-3 border-l-4 px-4 py-3 ${
                        isActive ? 'border-l-golden bg-golden/10' : 'border-l-transparent'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`flex w-14 shrink-0 flex-col items-center py-1.5 leading-tight ${
                          isActive ? 'bg-maroon-dark text-golden' : 'border border-zinc-200 text-foreground dark:border-zinc-700'
                        } ${isCompleted ? 'opacity-60' : ''}`}
                      >
                        <span className="font-heading text-base font-bold tabular-nums">{clockParts(ev.startTime).clock}</span>
                        <span className="text-[10px] font-bold tracking-widest opacity-70">{clockParts(ev.startTime).half}</span>
                      </span>
                      <div className="min-w-0 flex-1 basis-44">
                        <p className="break-words text-sm font-bold text-foreground">{ev.subjectName}</p>
                        <p className="text-sm text-zinc-700 dark:text-zinc-300">
                          {sectionLabel}
                          {ev.room ? ` · ${ev.room}` : ''}
                        </p>
                        <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">{formatTimeRange(ev.startTime, ev.endTime)}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-zinc-600 dark:text-zinc-400">
                          {isActive ? <LiveDot /> : null}
                          {isActive ? 'In progress' : isCompleted ? 'Ended' : isMoved ? 'Moved' : 'Not started'}
                        </span>
                        {isMoved ? null : (
                          <Button asChild size="sm" variant={isCompleted ? 'outline' : 'default'} className="min-w-28 max-md:min-h-11">
                            <Link href={href}>{isActive ? 'Open class' : isCompleted ? 'View record' : 'Start class'}</Link>
                          </Button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>

          <Panel
            title="Attendance"
            id="attendance"
            icon={<LineChart />}
            description={
              countedRecords > 0
                ? `${periodRate}% attended across ${countedRecords} record${countedRecords === 1 ? '' : 's'}${periodLabel ? ` · ${periodLabel}` : ''}`
                : `No counted attendance records in this period${periodLabel ? ` · ${periodLabel}` : ''}`
            }
            actions={
              <div role="group" aria-label="Reporting period presets" className="flex flex-wrap gap-1.5">
                {DASHBOARD_PERIODS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={period === option.value}
                    onClick={() => setPeriod(option.value)}
                    className={`h-9 border px-3 text-xs font-semibold transition-colors max-md:min-h-11 ${
                      period === option.value
                        ? 'border-maroon bg-maroon text-white dark:border-golden dark:bg-golden dark:text-maroon-dark'
                        : 'border-zinc-300 bg-white text-zinc-600 hover:border-maroon hover:text-maroon dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-golden dark:hover:text-golden'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            }
          >
            {period === 'custom' ? (
              <div className="mb-4 flex flex-wrap items-end gap-2">
                {(
                  [
                    { id: 'dashboard-from', label: 'From', value: customFrom, set: setCustomFrom, min: undefined, max: customTo },
                    { id: 'dashboard-to', label: 'To', value: customTo, set: setCustomTo, min: customFrom, max: undefined },
                  ] as const
                ).map((field) => (
                  <div key={field.id} className="space-y-1">
                    <label htmlFor={field.id} className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                      {field.label}
                    </label>
                    <Input
                      id={field.id}
                      type="date"
                      value={field.value}
                      min={field.min}
                      max={field.max}
                      onChange={(event) => field.set(event.target.value)}
                      className="h-9 w-40 text-xs"
                    />
                  </div>
                ))}
              </div>
            ) : null}
            <DailyRateChart days={overview?.trends ?? []} label="Your attendance rate by day" />
            <div
              className="mt-4 flex h-2.5 w-full overflow-hidden bg-zinc-200 dark:bg-zinc-800"
              role="img"
              aria-label={`Attendance in this period: ${periodTotals.present} present, ${periodTotals.late} late, ${periodTotals.absent} absent, ${periodTotals.excused} excused. ${periodTotals.disputed} disputed records are excluded from the stack.`}
            >
              {stackedRecords > 0
                ? trendSegments.map((segment) =>
                    segment.percent > 0 ? (
                      <div key={segment.key} className={`h-full ${segment.barClassName}`} style={{ width: `${segment.percent}%` }} />
                    ) : null,
                  )
                : null}
            </div>
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              {[...trendSegments, { key: 'disputed', label: 'Disputed', value: periodTotals.disputed, textClassName: 'text-amber-700 dark:text-amber-400' }].map((segment) => (
                <div key={segment.key} className="flex items-baseline gap-1.5">
                  <dt className="text-xs text-zinc-600 dark:text-zinc-400">{segment.label}</dt>
                  <dd className={`font-bold tabular-nums ${segment.textClassName}`}>{segment.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">Excused and disputed records are not counted in the rate.</p>
          </Panel>

          <Panel
            title="Recent Class Activity"
            id="recent-class-activity"
            icon={<History />}
            actions={
              <Link href="/faculty/attendance" className={quietLink}>
                Full Log <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            }
            flush
          >
            <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {overview?.recentAttendance.map((r) => (
                <li key={r.id} className="lift-row flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5">
                  <Monogram name={r.studentName} size="sm" />
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="break-words text-sm font-bold text-foreground">{r.studentName}</p>
                    <p className="break-words text-xs text-zinc-600 dark:text-zinc-400">{r.subjectName}</p>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">{formatDateTime(r.timestamp)}</p>
                  <StatusBadge status={r.status} />
                </li>
              ))}
              {!overview?.recentAttendance.length ? (
                <li className="p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">No recent activity</li>
              ) : null}
            </ul>
          </Panel>
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title="Waiting for you" id="waiting" icon={<Inbox />} flush>
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {waiting.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="lift-row flex min-h-14 items-center gap-3 px-4 py-2.5 text-sm"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center [&_svg]:h-4 [&_svg]:w-4 ${
                        (item.count ?? 0) > 0 ? 'bg-golden text-maroon-dark' : 'bg-maroon/[0.07] text-maroon dark:bg-golden/10 dark:text-golden'
                      }`}
                    >
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1 font-semibold text-foreground">{item.label}</span>
                    <span className="flex items-center gap-2">
                      <span className="font-heading text-2xl font-bold tabular-nums">{item.count ?? '—'}</span>
                      <ArrowRight className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>

          <StudentsAtRiskCard
            students={atRisk}
            sections={sections}
            sectionId={riskSectionId}
            loading={riskLoading && !riskKnown}
            error={riskError}
            onSectionChange={setRiskSectionId}
            onRetry={() => setRiskRetryKey((key) => key + 1)}
          />

          <Panel
            title="My Subjects"
            id="my-sections"
            icon={<BookOpen />}
            actions={
              <Link href="/faculty/subjects" className={quietLink}>
                View All <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            }
            flush
          >
            <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {sections.slice(0, SECTIONS_SHOWN).map((sec) => {
                const subj = subjectMap.get(sec.subjectId)
                return (
                  <li key={sec.id}>
                    <Link href={`/faculty/sections/${sec.id}`} className="lift-row group flex items-center gap-3 px-4 py-3">
                      <CodeTile code={subj?.code ?? '—'} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-foreground group-hover:text-maroon dark:group-hover:text-golden">{subj?.name}</span>
                        <span className="block text-xs text-zinc-600 dark:text-zinc-400">
                          {subj?.code} · {formatSectionHeading(sec)}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-heading text-xl font-bold text-foreground">{sec.studentCount}</span>
                        <span className="block text-xs text-zinc-500">students</span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
            {sections.length > SECTIONS_SHOWN ? (
              <p className="border-t border-zinc-200 px-4 py-2 text-xs text-zinc-500 dark:border-zinc-800">
                {sections.length - SECTIONS_SHOWN} more under Subjects.
              </p>
            ) : null}
          </Panel>
        </div>
      </div>
    </>
  )
}
