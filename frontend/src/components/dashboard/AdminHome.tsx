'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, RefreshCw } from 'lucide-react'
import type { AdminOverview, RoomLiveStatus, RoomStatusEntry } from '@polycheck/shared'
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
import { ROOM_STATUS_LABELS, ROOM_STATUS_STYLES } from '@/lib/room-status'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader, SummaryStrip } from '@/components/list/ListParts'
import { LoadingSpinner } from '@/lib/hooks'

/** The page keeps itself current while someone is watching it. */
const REFRESH_MS = 30_000

const OUTCOME_STYLES: Record<string, string> = {
  success: 'border-green-300 bg-green-50 text-green-700 dark:border-green-900 dark:bg-green-950/30 dark:text-green-300',
  danger: 'border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300',
  neutral: 'border-zinc-300 bg-zinc-50 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300',
}

const ROOM_ORDER: RoomLiveStatus[] = ['available', 'occupied', 'reserved', 'inactive']

const ATTENDANCE_LABELS = [
  ['present', 'Present'],
  ['late', 'Late'],
  ['incomplete', 'Incomplete'],
  ['absent', 'Absent'],
  ['excused', 'Excused'],
  ['pending', 'Not yet marked'],
  ['disputed', 'Disputed'],
] as const

const panel = 'border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
const quietLink =
  'inline-flex items-center gap-1 text-xs font-semibold text-maroon underline-offset-2 hover:underline dark:text-golden'

function PanelTitle({ id, children, href, link }: { id: string; children: string; href?: string; link?: string }) {
  return (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
      <h2 id={id} className="font-heading text-lg font-bold">
        {children}
      </h2>
      {href && link ? (
        <Link href={href} className={quietLink}>
          {link}
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  )
}

/** The administrator's home watches today: classes, rooms, attendance and what is waiting. */
export function AdminHome() {
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [rooms, setRooms] = useState<RoomStatusEntry[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const startedRef = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    // Room status is extra: the page still works when it cannot load.
    void Promise.resolve()
      .then(() => api.getRoomStatuses())
      .then(setRooms)
      .catch(() => setRooms(null))
    try {
      setOverview(await api.getAdminOverview())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load the administration overview')
    } finally {
      setLoading(false)
    }
  }, [])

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
  const counted = today ? today.present + today.late + today.incomplete + today.absent : 0
  const rate = today && counted > 0 ? Math.round(((today.present + today.late) / counted) * 100) : null
  const roomCount = (status: RoomLiveStatus) => rooms?.filter((room) => room.status === status).length ?? 0
  const waiting =
    (counts?.pendingDisputes ?? 0) +
    (monitoring?.pendingExcuses ?? 0) +
    (monitoring?.subjectsAwaitingApproval ?? 0)
  const scope = overview?.scope === 'department' ? `${overview.department ?? 'Department'} scope` : 'Institution-wide'

  return (
    <>
      <PageHeader
        title="Monitoring"
        description={`${monitoring ? `${formatDisplayDate(monitoring.date, { weekday: true })} · ` : ''}${scope}`}
        actions={
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      {error ? (
        <p role="alert" className="mb-4 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </p>
      ) : null}

      <div className="mb-6">
        <SummaryStrip
          label="Today at a glance"
          figures={[
            { label: 'Classes running now', value: counts?.activeSessions ?? 0 },
            { label: 'Attendance today', value: rate === null ? '—' : `${rate}%` },
            { label: 'Rooms in use', value: rooms ? `${roomCount('occupied')} of ${rooms.length - roomCount('inactive')}` : '—', href: '/faculty/rooms' },
            { label: 'Waiting for review', value: waiting },
          ]}
        />
      </div>

      <section aria-labelledby="live-heading" className="mb-6">
        <PanelTitle id="live-heading">Classes happening now</PanelTitle>
        {!monitoring || monitoring.liveClasses.length === 0 ? (
          <p className="border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
            No class is running right now.
            {monitoring
              ? ` ${monitoring.classesHeldToday} of ${monitoring.classesToday} classes created for today have started.`
              : ''}
          </p>
        ) : (
          <>
            <ul className={`divide-y divide-zinc-200 dark:divide-zinc-800 ${panel}`}>
              {monitoring.liveClasses.map((live) => (
                <li key={live.sessionId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="break-words text-sm font-bold text-foreground">{live.subjectName}</p>
                    <p className="text-sm text-zinc-700 dark:text-zinc-300">
                      {[`Section ${live.sectionName}`, sectionCourseLabel(live.course), live.teacherName].filter(Boolean).join(' · ')}
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      {formatTimeRange(live.startTime, live.endTime)} ·{' '}
                      {live.mode === 'online' ? 'Online' : (live.room ?? 'No room recorded')}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <p className="text-sm tabular-nums text-foreground">
                      <span className="font-heading text-xl font-bold">{live.checkedIn}</span> of {live.classSize} checked in
                    </p>
                    <Button asChild size="sm" variant="outline" className="rounded-none max-md:min-h-11">
                      <Link href={`/faculty/sessions/${live.sessionId}`} aria-label={`View ${live.subjectName}, section ${live.sectionName}`}>
                        View
                      </Link>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            {(counts?.activeSessions ?? 0) > monitoring.liveClasses.length ? (
              <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
                Showing {monitoring.liveClasses.length} of {counts?.activeSessions} running classes.
              </p>
            ) : null}
          </>
        )}
      </section>

      <div className="mb-8 grid gap-6 lg:grid-cols-3">
        <section aria-labelledby="today-attendance-heading">
          <PanelTitle id="today-attendance-heading" href="/faculty/reports" link="Attendance Reports">
            Attendance today
          </PanelTitle>
          <dl className={`divide-y divide-zinc-100 dark:divide-zinc-800 ${panel}`}>
            {ATTENDANCE_LABELS.map(([key, label]) => (
              <div key={key} className="flex items-center justify-between px-4 py-2 text-sm">
                <dt className="text-zinc-700 dark:text-zinc-300">{label}</dt>
                <dd className="font-bold tabular-nums">{today?.[key] ?? '—'}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="rooms-heading">
          <PanelTitle id="rooms-heading" href="/faculty/rooms" link="Open Rooms">
            Rooms right now
          </PanelTitle>
          {rooms ? (
            <ul className={`divide-y divide-zinc-100 dark:divide-zinc-800 ${panel}`}>
              {ROOM_ORDER.map((status) => (
                <li key={status} className="flex items-center justify-between px-4 py-2 text-sm">
                  <span className={`px-2 py-0.5 text-xs font-bold ${ROOM_STATUS_STYLES[status]}`}>{ROOM_STATUS_LABELS[status]}</span>
                  <span className="font-bold tabular-nums">{roomCount(status)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={`px-4 py-6 text-sm text-zinc-600 dark:text-zinc-400 ${panel}`}>Room status is unavailable right now.</p>
          )}
        </section>

        <section aria-labelledby="review-heading">
          <PanelTitle id="review-heading">Waiting for review</PanelTitle>
          <ul className={`divide-y divide-zinc-100 dark:divide-zinc-800 ${panel}`}>
            {[
              { label: 'Disputes', note: 'Professors review these', count: counts?.pendingDisputes },
              { label: 'Excuse requests', note: 'Professors review these', count: monitoring?.pendingExcuses },
            ].map((item) => (
              <li key={item.label} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                <span>
                  <span className="block text-zinc-700 dark:text-zinc-300">{item.label}</span>
                  <span className="block text-xs text-zinc-500 dark:text-zinc-400">{item.note}</span>
                </span>
                <span className="font-bold tabular-nums">{item.count ?? '—'}</span>
              </li>
            ))}
            <li>
              <Link href="/faculty/subjects?view=waiting" className="flex items-center justify-between gap-3 px-4 py-2 text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800">
                <span>
                  <span className="block text-zinc-700 dark:text-zinc-300">Subjects to approve</span>
                  <span className="block text-xs text-zinc-500 dark:text-zinc-400">Added by professors</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-bold tabular-nums">{monitoring?.subjectsAwaitingApproval ?? '—'}</span>
                  <ArrowRight className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                </span>
              </Link>
            </li>
          </ul>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <section aria-labelledby="activity-heading" className="lg:col-span-3">
          <PanelTitle id="activity-heading" href="/faculty/audit-logs" link="Full log">
            Recent administrative activity
          </PanelTitle>
          {recentActivity.length === 0 ? (
            <p className={`px-4 py-8 text-center text-sm text-zinc-600 dark:text-zinc-400 ${panel}`}>No administrative activity yet</p>
          ) : (
            <ul className={`divide-y divide-zinc-100 dark:divide-zinc-800 ${panel}`}>
              {recentActivity.slice(0, 5).map((entry) => (
                <li key={entry.id} className="flex items-start justify-between gap-3 px-4 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{describeAuditAction(entry.action)}</p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      {entry.actorName} · {formatRelativeTime(entry.createdAt)}
                    </p>
                  </div>
                  <Badge variant="outline" className={OUTCOME_STYLES[activityOutcomeTone(entry.outcome)]}>
                    {activityOutcomeLabel(entry.outcome)}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-6 lg:col-span-2">
          <section aria-labelledby="accounts-heading">
            <PanelTitle id="accounts-heading" href="/faculty/users" link="Manage Users">
              Accounts
            </PanelTitle>
            <ul className={`divide-y divide-zinc-100 dark:divide-zinc-800 ${panel}`}>
              {accountSplits.map((split) => (
                <li key={split.key} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                  <span className="text-zinc-700 dark:text-zinc-300">{split.label}</span>
                  <span className="tabular-nums">
                    {split.active.toLocaleString()} active · {split.inactive.toLocaleString()} disabled
                  </span>
                </li>
              ))}
              {accountSplits.length === 0 ? <li className="px-4 py-2 text-sm text-zinc-500">Account counts are unavailable right now.</li> : null}
            </ul>
          </section>

          <section aria-labelledby="health-heading">
            <PanelTitle id="health-heading" href="/faculty/server-status" link="View server status">
              System Health
            </PanelTitle>
            {health && overview ? (
              <div className={`px-4 py-3 ${panel}`}>
                <p role="status" className="sr-only">
                  {health.statusLine}
                </p>
                <p className="text-sm font-bold text-foreground">{health.label}</p>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  {health.services.map((service) => `${service.label} ${service.ok ? 'connected' : 'unavailable'}`).join(' · ')}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Checked {formatHealthTimestamp(overview.health.timestamp)}</p>
              </div>
            ) : (
              <p className={`px-4 py-3 text-sm text-zinc-500 ${panel}`}>Health data is unavailable.</p>
            )}
          </section>
        </div>
      </div>

      <nav aria-label="Administrative Controls" className="mt-8 border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <h2 className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">Administrative Controls</h2>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
          {[
            ['Class Schedules', '/faculty/class-schedules'],
            ['Manage Users', '/faculty/users'],
            ['Reports', '/faculty/reports'],
            ['Audit Log', '/faculty/audit-logs'],
            ['Settings', '/faculty/settings'],
          ].map(([label, href]) => (
            <li key={href}>
              <Link href={href} className={quietLink}>
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  )
}
