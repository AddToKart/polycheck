'use client'

import {
  AlertTriangle,
  BadgeCheck,
  CalendarCheck,
  CalendarX2,
  CircleCheck,
  CircleDashed,
  CircleX,
  Clock,
  History,
  ScanLine,
  ShieldQuestion,
  TimerReset,
} from 'lucide-react'
import { formatCampusDate, type AttendanceRecord, type CalendarEvent, type Session, type Student } from '@polycheck/shared'
import { formatDateTime, formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
import { SummaryStrip } from '@/components/list/ListParts'
import { Panel } from '@/components/layout/Panel'
import { NowCard, type TodayClass } from '@/components/dashboard/NowCard'
import { Button } from '@/components/ui/button'
import { DateTile, EmptyState, LiveDot } from '@/components/visual/visual'
import { MyStandingPanel } from './MyStandingPanel'
import { ImportedLabel } from '@/components/attendance-import/ImportedLabel'
import StatusBadge from '@/components/StatusBadge'
import ExcuseStatusBadge from '@/components/ExcuseStatusBadge'
import { StudentDigitalId } from './StudentDigitalId'
import { JoinClassButton } from './JoinClassButton'

const statCards = [
  { key: 'present', label: 'Present', color: 'text-present', icon: <CircleCheck /> },
  { key: 'late', label: 'Late', color: 'text-maroon dark:text-red-300', icon: <TimerReset /> },
  { key: 'incomplete', label: 'Incomplete', color: 'text-maroon-dark dark:text-golden', icon: <CircleDashed /> },
  { key: 'absent', label: 'Absent', color: 'text-maroon-dark dark:text-red-400', icon: <CircleX /> },
  { key: 'excused', label: 'Excused', color: 'text-maroon dark:text-golden', icon: <BadgeCheck /> },
  { key: 'disputed', label: 'Disputed', color: 'text-amber-600 dark:text-amber-400', icon: <ShieldQuestion /> },
] as const

interface StudentDashboardOverviewProps {
  user: Student
  stats: Record<(typeof statCards)[number]['key'], number>
  todayEvents: CalendarEvent[]
  /** The loaded classes, for the Join class button of today's online ones. */
  sessions?: Session[]
  records: AttendanceRecord[]
  isIdOpen: boolean
  isIdFlipped: boolean
  onOpenId: () => void
  onCloseId: () => void
  onFlipId: () => void
  onOpenSchedule: () => void
  onOpenScanner: (sessionId?: string) => void
  onReportIssue: (record: AttendanceRecord) => void
  onRequestExcuse: (record: AttendanceRecord) => void
  sectionSubjectName: (sectionId: string) => string
}

const eventPresentation = (event: CalendarEvent) => {
  if (event.studentStatus === 'present') return { label: 'Present', badge: 'bg-golden text-maroon-dark' }
  if (event.studentStatus === 'late') return { label: 'Late', badge: 'bg-maroon text-white' }
  if (event.studentStatus === 'absent') return { label: 'Absent', badge: 'border border-golden bg-maroon-dark text-golden' }
  if (event.status === 'active') return { label: 'Active Now', badge: 'border border-maroon bg-golden/30 text-maroon-dark dark:text-golden' }
  return { label: 'Scheduled', badge: 'border border-maroon/30 bg-maroon/[0.05] text-maroon dark:border-golden/40 dark:text-golden' }
}

/** Today's classes in the shape the "right now" card reads. */
function spotlightOf(events: CalendarEvent[]): TodayClass[] {
  return events
    .filter((event) => event.status !== 'moved')
    .map((event) => {
      const mark = event.studentStatus
      return {
        id: event.id,
        title: event.subjectName ?? 'Class',
        detail: `Section ${event.sectionName}`,
        room: event.room,
        startTime: event.startTime,
        endTime: event.endTime,
        state: event.status === 'active' ? 'running' : event.status === 'completed' ? 'done' : 'waiting',
        href: `/student/subjects/${event.sectionId}`,
        settled:
          event.status === 'active' && mark
            ? `You are marked ${mark.charAt(0).toUpperCase()}${mark.slice(1)}`
            : undefined,
      }
    })
}

const clock = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  return { time: `${hours % 12 === 0 ? 12 : hours % 12}:${String(minutes).padStart(2, '0')}`, half: hours < 12 ? 'AM' : 'PM' }
}

export function StudentDashboardOverview(props: StudentDashboardOverviewProps) {
  const { user, stats, todayEvents, records, sectionSubjectName } = props

  const marked = statCards.reduce((sum, card) => sum + stats[card.key], 0)

  return (
    <div className="mb-8 space-y-5">
      <NowCard
        classes={spotlightOf(todayEvents)}
        runningAction="Check in now"
        nextAction="See this subject"
        rest={{ href: '/student/schedule', label: 'See my schedule' }}
        onRunningAction={(item) => {
          const event = todayEvents.find((candidate) => candidate.id === item.id)
          props.onOpenScanner(event?.type === 'session' ? event.id : undefined)
        }}
      />

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="order-1 flex min-w-0 flex-col gap-5 lg:order-2 lg:col-span-2">
          <MyStandingPanel />

          <Panel
            title="Today's Schedule"
            id="today"
            icon={<CalendarCheck />}
            flush
            actions={
              <button type="button" onClick={props.onOpenSchedule} className="text-xs font-bold text-maroon hover:underline dark:text-golden">
                Full Schedule
              </button>
            }
          >
            {todayEvents.length === 0 ? (
              <EmptyState icon={<CalendarX2 />} title="No classes scheduled for today" />
            ) : (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {todayEvents.map((event) => {
                  const presentation = eventPresentation(event)
                  const running = event.status === 'active'
                  const activeWithoutAttendance = running && !event.studentStatus
                  const session = event.type === 'session' ? props.sessions?.find((item) => item.id === event.id) : undefined
                  const start = clock(event.startTime)
                  return (
                    <li key={event.id} className={`lift-row px-4 py-3 ${running ? 'bg-golden/10' : ''}`}>
                      <div className="flex flex-wrap items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={`flex w-14 shrink-0 flex-col items-center py-1.5 leading-tight ${
                            running ? 'bg-maroon-dark text-golden' : 'border border-zinc-200 text-foreground dark:border-zinc-700'
                          }`}
                        >
                          <span className="font-heading text-base font-bold">{start.time}</span>
                          <span className="text-[10px] font-bold tracking-widest opacity-70">{start.half}</span>
                        </span>
                        <div className="min-w-0 flex-1 basis-40">
                          <h4 className="break-words text-sm font-bold leading-snug text-foreground">{event.subjectName}</h4>
                          <p className="text-xs text-zinc-600 dark:text-zinc-400">
                            Section {event.sectionName}
                            {event.room ? ` · ${event.room}` : ''}
                          </p>
                          <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">{formatTimeRange(event.startTime, event.endTime)}</p>
                        </div>
                        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-1 text-xs font-bold ${presentation.badge}`}>
                          {running ? <LiveDot /> : null}
                          {presentation.label}
                        </span>
                        {activeWithoutAttendance ? (
                          <Button size="sm" className="max-md:min-h-11" onClick={() => props.onOpenScanner(event.type === 'session' ? event.id : undefined)}>
                            <ScanLine aria-hidden="true" /> Scan Attendance
                          </Button>
                        ) : null}
                      </div>
                      {session ? <JoinClassButton session={session} className="mt-3 w-full" /> : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>

          <SummaryStrip
            label="My attendance"
            figures={statCards.map(({ key, label, color, icon }) => ({
              label,
              value: stats[key],
              tone: color,
              icon,
              meter: marked > 0 ? (stats[key] / marked) * 100 : false,
            }))}
          />

          <Panel title="Recent Scans" id="recent-scans" icon={<History />} flush>
            <div className="overflow-x-auto">
              <table className="block w-full text-sm sm:table">
                <thead className="hidden sm:table-header-group">
                  <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/30">
                    <th className="px-4 py-3 text-left text-xs font-bold text-zinc-500 dark:text-zinc-400">Subject</th>
                    <th className="px-4 py-3 text-left text-xs font-bold text-zinc-500 dark:text-zinc-400">Date/Time</th>
                    <th className="px-4 py-3 text-right text-xs font-bold text-zinc-500 dark:text-zinc-400">Result</th>
                    <th className="px-4 py-3 text-right text-xs font-bold text-zinc-500 dark:text-zinc-400">Action</th>
                  </tr>
                </thead>
                <tbody className="block sm:table-row-group">
                  {records.map((record) => (
                    <AttendanceRow
                      key={record.id}
                      record={record}
                      subjectName={sectionSubjectName(record.sectionId)}
                      onReportIssue={props.onReportIssue}
                      onRequestExcuse={props.onRequestExcuse}
                    />
                  ))}
                  {records.length === 0 ? (
                    <tr className="block sm:table-row">
                      <td colSpan={4} className="block sm:table-cell">
                        <EmptyState icon={<Clock />} title="Audit log is empty" message="Your check-ins appear here after your first class." />
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>

        <div className="order-2 min-w-0 lg:order-1">
          <StudentDigitalId
            user={user}
            isOpen={props.isIdOpen}
            isFlipped={props.isIdFlipped}
            onOpen={props.onOpenId}
            onClose={props.onCloseId}
            onFlip={props.onFlipId}
          />
        </div>
      </div>
    </div>
  )
}

/** The campus day a record belongs to, wherever the reader's device is. */
const campusDateOf = (timestamp: string) => formatCampusDate(new Date(timestamp))

export function AttendanceRow({
  record,
  subjectName,
  onReportIssue,
  onRequestExcuse,
}: {
  record: AttendanceRecord
  subjectName: string
  onReportIssue: (record: AttendanceRecord) => void
  onRequestExcuse?: (record: AttendanceRecord) => void
}) {
  const excuseEligible =
    record.status === 'absent' ||
    record.status === 'late' ||
    record.status === 'incomplete'
  const canRequestExcuse =
    Boolean(onRequestExcuse) &&
    excuseEligible &&
    !record.id.startsWith('offline:') &&
    (!record.excuseStatus || record.excuseStatus === 'rejected')

  return (
    <tr className="lift-row grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 px-4 py-3 border-b border-zinc-200/80 dark:border-zinc-800 transition-colors sm:table-row sm:p-0">
      <td className="col-start-1 row-start-1 font-bold text-foreground sm:px-4 sm:py-3">{subjectName}</td>
      <td className="col-start-1 row-start-2 text-xs font-medium text-zinc-600 dark:text-zinc-400 sm:px-4 sm:py-3">
        <span className="flex items-center gap-3">
          <DateTile date={campusDateOf(record.timestamp)} className="max-lg:hidden" />
          <span>{formatDateTime(record.timestamp)}</span>
        </span>
      </td>
      <td className="col-start-2 row-start-1 text-right sm:px-4 sm:py-3">
        <div className="flex flex-col items-end gap-1">
          <StatusBadge status={record.status} />
          <ImportedLabel importId={record.importId} />
          {record.excuseStatus ? <ExcuseStatusBadge status={record.excuseStatus} /> : null}
          {record.excuseReviewNote ? (
            <p className="max-w-[14rem] text-xs normal-case tracking-normal text-zinc-400 dark:text-zinc-500">
              Note: {record.excuseReviewNote}
            </p>
          ) : null}
        </div>
      </td>
      <td className="col-start-2 row-start-2 text-right sm:px-4 sm:py-3">
        <div className="flex flex-col items-end gap-2 sm:gap-1">
          {record.status === 'disputed' ? (
            <span className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">
              <AlertTriangle className="w-3 h-3" />Disputed
            </span>
          ) : record.status === 'pending' ? null : (
            <button
              onClick={() => onReportIssue(record)}
              className="text-xs font-bold uppercase tracking-wider text-zinc-400 hover:text-maroon dark:hover:text-golden transition-colors border border-zinc-300 dark:border-zinc-700 px-2 py-1 hover:border-maroon dark:hover:border-golden"
            >
              Report Issue
            </button>
          )}
          {canRequestExcuse ? (
            <button
              onClick={() => onRequestExcuse?.(record)}
              aria-label={`Request an excuse for ${subjectName} on ${formatDisplayDate(record.timestamp)}`}
              className="text-xs font-bold uppercase tracking-wider text-maroon hover:underline dark:text-golden"
            >
              Request excuse
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  )
}
