'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, BookOpen, Clock } from 'lucide-react'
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
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageHeader, SummaryStrip } from '@/components/list/ListParts'
import StatusBadge from '@/components/StatusBadge'
import { StudentsAtRiskCard } from '@/components/faculty/StudentsAtRiskCard'
import { LoadingSpinner } from '@/lib/hooks'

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

export function ProfessorHome({ user }: { user: User }) {
  const adminManaged = useScheduleMode()
  const [sections, setSections] = useState<Section[]>([])
  const [todayEvents, setTodayEvents] = useState<CalendarEvent[]>([])
  const [allSubjects, setAllSubjects] = useState<Subject[]>([])
  const [overview, setOverview] = useState<DashboardOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState<DashboardPeriod>('30d')
  const [customFrom, setCustomFrom] = useState(() => getRecentCampusDateRange(7).startDate)
  const [customTo, setCustomTo] = useState(() => getRecentCampusDateRange(1).endDate)
  const [atRisk, setAtRisk] = useState<StudentAtRisk[]>([])
  const [riskSectionId, setRiskSectionId] = useState('')
  const [riskLoading, setRiskLoading] = useState(true)
  const [riskError, setRiskError] = useState('')
  const [riskRetryKey, setRiskRetryKey] = useState(0)

  // "This semester" is the term itself; the other choices are dates.
  const reporting = useMemo(() => {
    if (period === 'semester') return { term: 'current' }
    if (period === 'custom') return { startDate: customFrom, endDate: customTo }
    return getRecentCampusDateRange(period === '7d' ? 7 : 30)
  }, [period, customFrom, customTo])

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
        setSections(allSects.filter((section) => section.teacherId === user.id))
        setAllSubjects(subjects)
        setTodayEvents(evs.sort((a, b) => a.startTime.localeCompare(b.startTime)))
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
  }, [user.id])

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
      })
    return () => {
      cancelled = true
    }
  }, [user.id, reporting])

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
  }, [user.id, riskSectionId, riskRetryKey])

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

  const classFigures = [
    { label: 'My Subjects', value: overview?.counts.subjects ?? 0, href: '/faculty/subjects' },
    // Students are listed per section: the section list further down this page.
    { label: 'My Students', value: overview?.counts.students ?? 0, href: '#my-sections' },
    { label: 'Sessions Today', value: overview?.counts.sessionsToday ?? 0, href: '/faculty/sessions' },
    { label: 'Disputes', value: overview?.counts.pendingDisputes ?? 0, href: '/faculty/disputes' },
  ]

  const periodTotals = useMemo(() => summarizeTrends(overview?.trends), [overview?.trends])
  const trendSegments = buildTrendSegments(periodTotals)
  const stackedRecords = stackedTrendTotal(periodTotals)
  const countedRecords = periodTotals.present + periodTotals.late + periodTotals.absent
  const periodRate = countedRecords > 0 ? Math.round(((periodTotals.present + periodTotals.late) / countedRecords) * 100) : 0

  if (loading) return <LoadingSpinner className="min-h-[400px]" />

  // ── Empty state when teacher has no sections yet ──
  if (sections.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center">
        <div className="border border-dashed border-zinc-300 dark:border-zinc-700 p-16 max-w-md mx-auto">
          <div className="w-12 h-12 border-2 border-maroon dark:border-golden flex items-center justify-center mx-auto mb-6">
            <BookOpen className="w-6 h-6 text-maroon dark:text-golden" />
          </div>
          <h2 className="text-xl font-heading font-bold text-foreground mb-2">
            {adminManaged ? 'No classes assigned yet' : 'No Subjects Assigned Yet'}
          </h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-6 leading-relaxed">
            {adminManaged
              ? 'Your administrator has not assigned classes yet. They appear here once your schedule is uploaded.'
              : 'You have no sections assigned for this semester. Create a subject and add a section to get started with attendance tracking.'}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            {adminManaged ? null : (
              <Link href="/faculty/subjects/create">
                <Button className="rounded-none bg-maroon text-white hover:bg-maroon-dark font-bold uppercase tracking-wider text-xs h-9 px-6">
                  Create Subject
                </Button>
              </Link>
            )}
            <Link href="/faculty/subjects">
              <Button variant="outline" className="rounded-none font-bold uppercase tracking-wider text-xs h-9 px-6">
                View All Subjects
              </Button>
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const waiting = [
    { label: 'Disputes to review', count: overview?.counts.pendingDisputes ?? null, href: '/faculty/disputes' },
    { label: 'Excuse requests to review', count: pendingExcuses, href: '/faculty/excuses' },
  ]
  const periodLabel =
    period !== 'semester'
      ? overview?.trendRange
        ? `${formatDisplayDate(overview.trendRange.startDate)} to ${formatDisplayDate(overview.trendRange.endDate)}`
        : ''
      : overview?.appliedTerm
        ? (parseTerm(overview.appliedTerm)?.label ?? 'This semester')
        : 'This semester'

  return (
    <>
      <PageHeader title="Faculty Dashboard" description={`${user.fullName} · ${formatDisplayDate(campusDate(), { weekday: true })}`} />

      {/* Today's classes come first: this is what is monitored now. */}
      <section aria-labelledby="today-heading" className="mb-6">
        <h2 id="today-heading" className="mb-2 font-heading text-lg font-bold">
          Today&apos;s Schedule
        </h2>
        {todayEvents.length === 0 ? (
          <p className="border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
            No classes scheduled for today
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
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
                  className={`flex flex-wrap items-center justify-between gap-3 border-l-4 px-4 py-3 ${
                    isActive ? 'border-l-golden bg-golden/10' : 'border-l-transparent'
                  }`}
                >
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="break-words text-sm font-bold text-foreground">{ev.subjectName}</p>
                    <p className="text-sm text-zinc-700 dark:text-zinc-300">
                      {sectionLabel}
                      {ev.room ? ` · ${ev.room}` : ''}
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">{formatTimeRange(ev.startTime, ev.endTime)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold uppercase tracking-wide text-zinc-600 dark:text-zinc-400">
                      {isActive ? 'In progress' : isCompleted ? 'Ended' : isMoved ? 'Moved' : 'Not started'}
                    </span>
                    {isMoved ? null : (
                      <Button
                        asChild
                        size="sm"
                        variant={isCompleted ? 'outline' : 'default'}
                        className="min-w-28 rounded-none max-md:min-h-11"
                      >
                        <Link href={href}>{isActive ? 'Open class' : isCompleted ? 'View record' : 'Start class'}</Link>
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="waiting-heading" className="mb-6">
        <h2 id="waiting-heading" className="mb-2 font-heading text-lg font-bold">
          Waiting for you
        </h2>
        <ul className="grid gap-px border border-zinc-200 bg-zinc-200 sm:grid-cols-2 dark:border-zinc-800 dark:bg-zinc-800">
          {waiting.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="flex min-h-12 items-center justify-between gap-3 bg-white px-4 py-2 text-sm hover:bg-zinc-50 dark:bg-zinc-900 dark:hover:bg-zinc-800"
              >
                <span className="font-semibold text-foreground">{item.label}</span>
                <span className="flex items-center gap-2">
                  <span className="font-heading text-xl font-bold tabular-nums">{item.count ?? '—'}</span>
                  <ArrowRight className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <StudentsAtRiskCard
        students={atRisk}
        sections={sections}
        sectionId={riskSectionId}
        loading={riskLoading}
        error={riskError}
        onSectionChange={setRiskSectionId}
        onRetry={() => setRiskRetryKey((key) => key + 1)}
      />

      <section aria-labelledby="attendance-heading" className="mb-6 border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 id="attendance-heading" className="font-heading text-lg font-bold">
              Attendance
            </h2>
            <p className="text-sm font-semibold text-foreground">
              {countedRecords > 0
                ? `${periodRate}% attended across ${countedRecords} record${countedRecords === 1 ? '' : 's'}`
                : 'No counted attendance records in this period'}
            </p>
            {periodLabel ? <p className="text-xs text-zinc-600 dark:text-zinc-400">{periodLabel}</p> : null}
          </div>
          <div role="group" aria-label="Reporting period presets" className="flex flex-wrap gap-1.5">
            {DASHBOARD_PERIODS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={period === option.value}
                onClick={() => setPeriod(option.value)}
                className={`h-9 rounded-none border px-3 text-xs font-semibold transition-colors max-md:min-h-11 ${
                  period === option.value
                    ? 'border-maroon bg-maroon text-white dark:border-golden dark:bg-golden dark:text-maroon-dark'
                    : 'border-zinc-300 bg-white text-zinc-600 hover:border-maroon hover:text-maroon dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-golden dark:hover:text-golden'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        {period === 'custom' ? (
          <div className="mt-3 flex flex-wrap items-end gap-2">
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
                  className="h-9 w-40 rounded-none text-xs"
                />
              </div>
            ))}
          </div>
        ) : null}
        <div
          className="mt-3 flex h-2 w-full overflow-hidden bg-zinc-200 dark:bg-zinc-800"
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
        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {[...trendSegments, { key: 'disputed', label: 'Disputed', value: periodTotals.disputed, textClassName: 'text-amber-700 dark:text-amber-400' }].map((segment) => (
            <div key={segment.key} className="flex items-baseline gap-1.5">
              <dt className="text-xs text-zinc-600 dark:text-zinc-400">{segment.label}</dt>
              <dd className={`font-bold tabular-nums ${segment.textClassName}`}>{segment.value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">Excused and disputed records are not counted in the rate.</p>
      </section>

      <div className="mb-6">
        <SummaryStrip label="My classes" figures={classFigures} />
      </div>

      <div className="grid lg:grid-cols-2 gap-8">
        {/* My Subjects List */}
        <Card id="my-sections" className="scroll-mt-24 rounded-none border-zinc-300/80 dark:border-zinc-800 border-t-4 border-t-maroon dark:border-t-golden">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-zinc-200 dark:border-zinc-800 p-6 bg-zinc-50 dark:bg-zinc-900/50">
            <CardTitle className="text-sm font-bold uppercase tracking-widest flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-maroon dark:text-golden" />
              My Subjects
            </CardTitle>
            <Link href="/faculty/subjects">
              <Button variant="ghost" size="sm" className="gap-1 text-xs font-bold uppercase tracking-wider hover:text-maroon dark:hover:text-golden">
                View All
                <ArrowRight className="w-3 h-3" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {sections.slice(0, 5).map((sec, i) => {
              const subj = subjectMap.get(sec.subjectId)
              return (
              <Link key={sec.id} href={`/faculty/sections/${sec.id}`} className={`flex items-center justify-between p-4 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors group ${i !== 0 ? 'border-t border-zinc-200 dark:border-zinc-800' : ''}`}>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-foreground group-hover:text-maroon dark:group-hover:text-golden transition-colors truncate">{subj?.name}</p>
                  <p className="text-xs text-zinc-500 uppercase tracking-wider mt-1"><span className="text-maroon dark:text-golden font-medium">{subj?.code}</span> \ {formatSectionHeading(sec)}</p>
                </div>
                <div className="text-right ml-4">
                  <span className="block text-xl font-heading font-bold text-foreground">{sec.studentCount}</span>
                  <span className="text-xs text-zinc-400 uppercase tracking-wider">Students</span>
                </div>
              </Link>
              )
            })}
            {sections.length === 0 && <div className="p-12 text-center"><p className="text-sm font-bold text-zinc-400 uppercase tracking-widest">No subjects assigned</p></div>}
          </CardContent>
        </Card>

        {/* Recent Activity */}
        <Card className="rounded-none border-zinc-300/80 dark:border-zinc-800 border-t-4 border-t-maroon dark:border-t-golden">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-zinc-200 dark:border-zinc-800 p-6 bg-zinc-50 dark:bg-zinc-900/50">
            <CardTitle className="text-sm font-bold uppercase tracking-widest flex items-center gap-2">
              <Clock className="w-4 h-4 text-maroon dark:text-golden" />
              Recent Class Activity
            </CardTitle>
            <Link href="/faculty/attendance"><Button variant="ghost" size="sm" className="gap-1 text-xs font-bold uppercase tracking-wider hover:text-maroon dark:hover:text-golden">Full Log <ArrowRight className="w-3 h-3" /></Button></Link>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {overview?.recentAttendance.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold text-foreground">{r.studentName}</p>
                    <p className="break-words text-xs text-zinc-600 dark:text-zinc-400">{r.subjectName}</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{formatDateTime(r.timestamp)}</p>
                  </div>
                  <StatusBadge status={r.status} />
                </li>
              ))}
              {!overview?.recentAttendance.length ? (
                <li className="p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">No recent activity</li>
              ) : null}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  )
}
