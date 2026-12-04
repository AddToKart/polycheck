'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CloudDownload, FileDown, FileUp, FlaskConical, Trash2, Users, Video } from 'lucide-react'
import {
  MEETING_PROVIDER_LABELS,
  formatDateTime,
  formatTimeOfDay,
  meetingProviderOfLink,
  type MeetingAttendanceReport,
  type MeetingConnectionStatus,
  type MeetingParticipant,
  type Session,
} from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { Panel } from '@/components/layout/Panel'
import { Button } from '@/components/ui/button'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'
import { MeetingFileReadError, readMeetingFile, sampleTeamsReport } from '@/lib/meeting-file'
import { downloadCsv } from '@/lib/import/csv-download'

interface MeetingAttendancePanelProps {
  session: Session
  /** The class list, for the sample file. */
  students: Array<{ fullName: string; email?: string | null }>
}

const time = (iso: string | null) => (iso ? formatTimeOfDay(iso) : '—')

/**
 * Who was in the Google Meet or Teams meeting of an online class, and when. Read from the platform's attendance
 * file or the professor's connected account. A report only: attendance marks still come from the QR checkpoints.
 */
export function MeetingAttendancePanel({ session, students }: MeetingAttendancePanelProps) {
  const { addNotification } = useNotifications()
  const [reports, setReports] = useState<MeetingAttendanceReport[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [connections, setConnections] = useState<MeetingConnectionStatus[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const linkProvider = meetingProviderOfLink(session.meetingLink)
  const connection = connections.find((item) => item.provider === linkProvider)

  const load = useCallback(async () => {
    try {
      const [list, accounts] = await Promise.all([
        api.getMeetingReports(session.id),
        api.getMeetingConnections().catch(() => [] as MeetingConnectionStatus[]),
      ])
      setReports(list)
      setConnections(accounts)
      setError('')
    } catch (cause) {
      setReports((current) => current ?? [])
      setError(describeMutationError(cause, 'Meeting reports could not load.'))
    }
  }, [session.id])

  useEffect(() => {
    void load()
  }, [load])

  const added = (report: MeetingAttendanceReport, what: string) => {
    setReports((current) => [report, ...(current ?? [])])
    setSelected(report.id)
    const students = report.participants.filter((person) => person.studentId).length
    addNotification('success', what, `${students} student${students === 1 ? '' : 's'} found in the meeting.`)
  }

  const run = async (key: string, work: () => Promise<void>) => {
    if (busy) return
    setBusy(key)
    setError('')
    try {
      await work()
    } catch (cause) {
      setError(cause instanceof MeetingFileReadError ? cause.message : describeMutationError(cause, 'That did not work.'))
    } finally {
      setBusy(null)
    }
  }

  const upload = (file: File) =>
    run('upload', async () => {
      const content = await readMeetingFile(file)
      added(await api.uploadMeetingReport(session.id, { fileName: file.name, content }), 'Meeting file read')
    })

  const trySample = () =>
    run('sample', async () => {
      const content = sampleTeamsReport({
        title: session.subjectName,
        date: session.date,
        startTime: session.startTime,
        endTime: session.endTime,
        students,
      })
      added(await api.uploadMeetingReport(session.id, { fileName: 'sample-teams-attendance.csv', content }), 'Sample report made')
    })

  const fetchConnected = () =>
    run('fetch', async () => {
      added(await api.fetchMeetingReport(session.id), `Read from ${linkProvider ? MEETING_PROVIDER_LABELS[linkProvider] : 'the meeting'}`)
    })

  const connect = () =>
    run('connect', async () => {
      if (!linkProvider) return
      const { authorizeUrl } = await api.connectMeetingAccount(linkProvider, `/faculty/sessions/${session.id}`)
      window.location.assign(authorizeUrl)
    })

  const remove = (report: MeetingAttendanceReport) =>
    run(`delete:${report.id}`, async () => {
      await api.deleteMeetingReport(report.id)
      setReports((current) => (current ?? []).filter((item) => item.id !== report.id))
      setSelected(null)
    })

  const report = reports?.find((item) => item.id === selected) ?? reports?.[0] ?? null

  return (
    <Panel
      title="Meeting attendance"
      icon={<Video />}
      description="Who was in the Google Meet or Teams meeting, and when. A report only: it never changes anyone’s attendance mark."
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          className="sr-only"
          aria-label="Meeting attendance file"
          data-testid="meeting-file-input"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void upload(file)
          }}
        />
        <Button size="sm" onClick={() => fileInput.current?.click()} disabled={busy !== null}>
          <FileUp aria-hidden="true" /> {busy === 'upload' ? 'Reading…' : 'Upload attendance file'}
        </Button>
        {linkProvider && connection?.available ? (
          connection.connected ? (
            <Button size="sm" variant="outline" onClick={() => void fetchConnected()} disabled={busy !== null}>
              <CloudDownload aria-hidden="true" />
              {busy === 'fetch' ? 'Reading the meeting…' : `Get from ${MEETING_PROVIDER_LABELS[linkProvider]}`}
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => void connect()} disabled={busy !== null}>
              <CloudDownload aria-hidden="true" /> Connect {linkProvider === 'google_meet' ? 'Google' : 'Microsoft'} account
            </Button>
          )
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => void trySample()} disabled={busy !== null || students.length === 0}>
          <FlaskConical aria-hidden="true" /> {busy === 'sample' ? 'Making…' : 'Try with a sample file'}
        </Button>
      </div>
      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
        Teams: open the meeting chat → Attendance → Download (CSV). Google Meet: open the attendance sheet in Drive →
        File → Download → CSV.
        {linkProvider && connection && !connection.available
          ? ` Reading ${MEETING_PROVIDER_LABELS[linkProvider]} directly is not set up on this server yet.`
          : ''}
        {!linkProvider ? ' Add the meeting link in Class details to read it directly from Google Meet or Teams.' : ''}
      </p>

      {error ? (
        <p role="alert" className="mt-3 border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
          {/connect your/i.test(error) ? (
            <>
              {' '}
              <Link href="/profile?tab=meetings" className="font-semibold underline">
                Open Meeting accounts
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      {reports === null ? (
        <p className="mt-4 text-sm text-zinc-500" role="status">
          Loading meeting reports…
        </p>
      ) : report ? (
        <ReportView
          report={report}
          others={reports}
          onSelect={setSelected}
          onRemove={() => void remove(report)}
          removing={busy === `delete:${report.id}`}
          session={session}
        />
      ) : (
        <p className="mt-4 text-sm text-zinc-500 dark:text-zinc-400">No meeting report yet for this class.</p>
      )}
    </Panel>
  )
}

function ReportView({
  report,
  others,
  onSelect,
  onRemove,
  removing,
  session,
}: {
  report: MeetingAttendanceReport
  others: MeetingAttendanceReport[]
  onSelect: (id: string) => void
  onRemove: () => void
  removing: boolean
  session: Session
}) {
  const students = report.participants.filter((person) => person.studentId)
  const guests = report.participants.filter((person) => !person.studentId)
  const figures = [
    { label: 'Students in the meeting', value: `${students.length} of ${students.length + report.notInMeeting.length}` },
    { label: 'Not in the meeting', value: String(report.notInMeeting.length) },
    { label: 'Others (guests, you, unmatched)', value: String(guests.length) },
    {
      label: 'Meeting time',
      value: report.meetingStart ? `${time(report.meetingStart)} – ${time(report.meetingEnd)}` : 'Not in the file',
    },
  ]

  return (
    <div className="mt-4 space-y-4" data-testid="meeting-report">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
        <span>
          <strong className="text-foreground">{MEETING_PROVIDER_LABELS[report.provider]}</strong> ·{' '}
          {report.source === 'upload' ? `file ${report.fileName ?? ''}` : 'read from the connected account'} · added{' '}
          {formatDateTime(report.createdAt)}
          {report.createdByName ? ` by ${report.createdByName}` : ''}
          {report.meetingTitle ? ` · “${report.meetingTitle}”` : ''}
        </span>
        <span className="flex items-center gap-2">
          {others.length > 1 ? (
            <select
              aria-label="Choose a meeting report"
              value={report.id}
              onChange={(event) => onSelect(event.target.value)}
              className="h-8 border border-zinc-300 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            >
              {others.map((item) => (
                <option key={item.id} value={item.id}>
                  {MEETING_PROVIDER_LABELS[item.provider]} · {formatDateTime(item.createdAt)}
                </option>
              ))}
            </select>
          ) : null}
          <Button size="sm" variant="outline" className="h-8" onClick={() => downloadReportCsv(report, session)}>
            <FileDown aria-hidden="true" /> CSV
          </Button>
          <Button size="sm" variant="ghost" className="h-8 text-red-700 dark:text-red-400" onClick={onRemove} disabled={removing}>
            <Trash2 aria-hidden="true" /> Remove
          </Button>
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {figures.map((figure) => (
          <div key={figure.label} className="border border-zinc-200 border-t-[3px] border-t-maroon px-3 py-2 dark:border-zinc-800 dark:border-t-golden">
            <dt className="text-[11px] font-semibold text-zinc-500">{figure.label}</dt>
            <dd className="font-heading text-lg font-bold text-foreground">{figure.value}</dd>
          </div>
        ))}
      </dl>

      <PeopleTable title="Students" people={students} />
      {guests.length > 0 ? <PeopleTable title="Others in the meeting" people={guests} /> : null}

      {report.notInMeeting.length > 0 ? (
        <section aria-label="Enrolled students not found in the meeting">
          <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">
            <Users className="h-3.5 w-3.5" aria-hidden="true" /> Not found in the meeting ({report.notInMeeting.length})
          </h3>
          <p className="text-sm text-zinc-700 dark:text-zinc-300">
            {report.notInMeeting.map((student) => student.fullName).join(' · ')}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            They may have joined under another name or account. Check the “Others” list before drawing conclusions.
          </p>
        </section>
      ) : null}
    </div>
  )
}

function PeopleTable({ title, people }: { title: string; people: MeetingParticipant[] }) {
  if (people.length === 0) return null
  return (
    <section aria-label={title}>
      <h3 className="mb-1.5 text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">
        {title} ({people.length})
      </h3>
      <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-xs text-zinc-500 dark:bg-zinc-800/50">
            <tr>
              <th className="px-3 py-2 font-semibold">Name</th>
              <th className="px-3 py-2 font-semibold">First joined</th>
              <th className="px-3 py-2 font-semibold">Last left</th>
              <th className="px-3 py-2 font-semibold">Minutes</th>
              <th className="px-3 py-2 font-semibold">Joins</th>
            </tr>
          </thead>
          <tbody>
            {people.map((person, index) => (
              <tr key={`${person.displayName}-${index}`} className="border-t border-zinc-100 dark:border-zinc-800" data-testid="meeting-person">
                <td className="px-3 py-1.5">
                  <span className="font-semibold text-foreground">{person.studentName ?? person.displayName}</span>
                  {person.studentName && person.studentName !== person.displayName ? (
                    <span className="block text-xs text-zinc-500">as “{person.displayName}”</span>
                  ) : null}
                  {!person.studentId && person.role ? <span className="block text-xs text-zinc-500">{person.role}</span> : null}
                </td>
                <td className="whitespace-nowrap px-3 py-1.5">{time(person.firstJoin)}</td>
                <td className="whitespace-nowrap px-3 py-1.5">{time(person.lastLeave)}</td>
                <td className="px-3 py-1.5 tabular-nums">{person.minutes}</td>
                <td className={`px-3 py-1.5 tabular-nums ${person.joins > 1 ? 'font-semibold text-maroon dark:text-golden' : ''}`}>
                  {person.joins}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function downloadReportCsv(report: MeetingAttendanceReport, session: Session) {
  const rows: Array<Array<string | number>> = [
    ['Class', session.subjectName],
    ['Date', session.date],
    ['Source', `${MEETING_PROVIDER_LABELS[report.provider]} (${report.source === 'upload' ? 'uploaded file' : 'connected account'})`],
    [],
    ['Name', 'Shown in meeting as', 'Student number', 'Email', 'First joined', 'Last left', 'Minutes', 'Joins', 'Matched by'],
    ...report.participants.map((person) => [
      person.studentName ?? person.displayName,
      person.displayName,
      person.studentNumber ?? '',
      person.email ?? '',
      time(person.firstJoin),
      time(person.lastLeave),
      person.minutes,
      person.joins,
      person.matchedBy === 'none' ? 'Not on the class list' : person.matchedBy,
    ]),
    [],
    ['Not found in the meeting'],
    ...report.notInMeeting.map((student) => [student.fullName, '', student.studentNumber ?? '']),
  ]
  downloadCsv(`meeting-attendance-${session.subjectName.replace(/[^A-Za-z0-9]+/g, '-')}-${session.date}.csv`, rows)
}
