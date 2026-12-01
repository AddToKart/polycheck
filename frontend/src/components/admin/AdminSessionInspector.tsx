'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ClipboardList, Edit3, FileDown, FileText, Gavel, Images, Users, Video } from 'lucide-react'
import { api, isNetworkFailure, requestUserLogout } from '@/lib/api-client'
import type { AttendanceRecord, ProofOfClass, Section, Session, Student, User } from '@polycheck/shared'
import { formatSectionHeading, formatDisplayDate, formatTimeOfDay, formatTimeRange } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { PageHeader, SummaryStrip } from '@/components/list/ListParts'
import { Panel } from '@/components/layout/Panel'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { DocumentCard } from '@/components/documents/DocumentCard'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/lib/hooks'
import { ProofPhotoGrid } from '@/components/proofs/ProofPhotoGrid'
import { ClassFormButton } from '@/components/monitoring-form/ClassFormButton'
import { PhotoReportButton } from '@/components/proofs/PhotoReportButton'
import { deriveSessionStatus, SESSION_STATUS_LABELS } from '@/lib/session-status'
import { downloadSessionAttendance } from '@/lib/download'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'

const STATUS_STYLES: Record<string, string> = {
  present: 'bg-golden text-maroon-dark',
  late: 'bg-maroon text-white',
  absent: 'bg-maroon-dark text-golden border border-golden',
  excused: 'bg-maroon text-golden border border-golden',
  pending: 'bg-zinc-200 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400',
  disputed: 'bg-maroon-dark text-golden border border-golden',
  incomplete: 'bg-white text-maroon-dark border border-dashed border-maroon dark:text-golden dark:border-golden',
}

const dayLabel = (iso: string) =>
  iso
    ? formatDisplayDate(iso)
    : '—'

/**
 * Administrative session inspector: a descriptive, strictly read-only record
 * of one class meeting — when and where it ran, who teaches the section, the
 * full roster with final statuses and check-in times, and document
 * extraction. The live cockpit (QR, PIN, overrides, ending) stays with the
 * professor; nothing here changes classroom data.
 */
const STUDENTS_PER_PAGE = 20

export function AdminSessionInspector({ user, sessionId }: { user: User; sessionId: string }) {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const [page, setPage] = useState(1)
  const [session, setSession] = useState<Session | null>(null)
  const [section, setSection] = useState<Section | null>(null)
  const [students, setStudents] = useState<Student[]>([])
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [proofs, setProofs] = useState<ProofOfClass[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null)

  const load = useCallback(async () => {
    if (!sessionId) return
    setLoading(true)
    setError(null)
    try {
      const nextSession = await api.getSession(sessionId)
      const [nextSection, nextStudents, nextRecords, nextProofs] = await Promise.all([
        api.getSection(nextSession.sectionId),
        api.getSectionStudents(nextSession.sectionId),
        api.getAttendanceRecords(sessionId),
        api.getProofsOfClass(sessionId).catch((cause) => {
          if (isNetworkFailure(cause)) return [] as ProofOfClass[]
          throw cause
        }),
      ])
      setSession(nextSession)
      setSection(nextSection)
      setStudents(nextStudents)
      setRecords(nextRecords)
      setProofs(nextProofs)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The session could not load.')
    } finally {
      setLoading(false)
    }
  }, [sessionId])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  const handleExport = async (format: 'csv' | 'pdf') => {
    if (!session || exporting) return
    setExporting(format)
    try {
      await downloadSessionAttendance(sessionId, `${session.subjectName}-${session.date}`, format)
      addNotification('success', 'Attendance exported', `The ${format.toUpperCase()} file has been saved.`)
    } catch (cause) {
      addNotification('error', 'Export failed', describeMutationError(cause))
    } finally {
      setExporting(null)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[70vh] flex-1 flex-col items-center justify-center gap-4 bg-zinc-50 px-6 dark:bg-brand-black" role="status" aria-live="polite">
        <LoadingSpinner size="lg" />
        <p className="text-sm font-semibold text-maroon-dark dark:text-golden">Loading session inspector…</p>
      </div>
    )
  }
  if (error || !session || !section) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 dark:bg-brand-black">
        <section className="w-full max-w-md border border-zinc-200 bg-white p-8 text-center dark:border-golden/15 dark:bg-surface-dark" role="alert">
          <p className="text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">Session unavailable</p>
          <h1 className="mt-2 font-heading text-2xl font-bold text-maroon-dark dark:text-white">The session inspector couldn’t load</h1>
          <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">{error}</p>
          <Button className="mt-6" onClick={() => setReloadKey((key) => key + 1)}>Retry</Button>
        </section>
      </main>
    )
  }

  const status = deriveSessionStatus(session)
  const recordByStudent = new Map(records.map((record) => [record.studentId, record]))
  const count = (value: string) => records.filter((record) => record.status === value).length
  const online = session.mode === 'online'

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref="/faculty/sessions" backLabel="Back to Sessions" />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            back={{ href: `/faculty/sections/${section.id}`, label: 'Back to section' }}
            title={session.subjectName}
            description={[formatSectionHeading(section), section.semester].filter(Boolean).join(' · ')}
            facts={[
              { label: 'Status', value: SESSION_STATUS_LABELS[status] },
              { label: 'Date', value: dayLabel(session.date) },
              { label: 'Time', value: formatTimeRange(session.startTime, session.endTime) },
              { label: online ? 'Mode' : 'Room', value: online ? 'Online · no GPS' : session.room || '—' },
              { label: 'Professor', value: [section.teacherName, section.teacherEmail].filter(Boolean).join(' · ') },
              { label: 'Your access', value: 'Read-only' },
            ]}
          />

          <div className="mb-5">
            <SummaryStrip
              label="Marks for this meeting"
              figures={[
                { label: 'Recorded', value: `${records.length}/${students.length}`, caption: 'Marks for enrolled students', icon: <Users />, hero: true },
                { label: 'Present', value: count('present') },
                { label: 'Late', value: count('late') },
                { label: 'Incomplete', value: count('incomplete') },
                { label: 'Absent', value: count('absent') },
                { label: 'Excused', value: count('excused') },
                { label: 'Disputed', value: count('disputed') },
              ]}
            />
          </div>

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Panel
              title="Attendance record"
              id="attendance-record"
              description="These are the final marks. Changing them is the professor’s tool, and every change is logged."
              flush
            >
              {students.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-zinc-500">No students enrolled in this section.</p>
              ) : (
                <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {[...students]
                    .sort((a, b) => (a.studentId ?? '').localeCompare(b.studentId ?? ''))
                    .slice((page - 1) * STUDENTS_PER_PAGE, page * STUDENTS_PER_PAGE)
                    .map((student) => {
                      const record = recordByStudent.get(student.id)
                      const value = (record?.status ?? 'pending') as string
                      return (
                        <li key={student.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium dark:text-white">{student.fullName}</p>
                            <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">{student.studentId}</p>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {online && record ? (
                              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                                In {record.checkInTime ? formatTimeOfDay(record.checkInTime) : '—'}
                                {' · '}
                                Out {record.checkOutTime ? formatTimeOfDay(record.checkOutTime) : '—'}
                              </span>
                            ) : null}
                            {record?.importId ? <span className="text-xs text-zinc-500">Imported</span> : null}
                            {record?.manuallySet ? (
                              <span className="inline-flex items-center gap-1 text-xs text-zinc-500">
                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" /> Set by hand
                              </span>
                            ) : null}
                            {record?.disputeReason ? <Gavel className="h-3.5 w-3.5 text-maroon dark:text-golden" aria-label="Disputed before" /> : null}
                            <span className={`px-2 py-0.5 text-xs font-semibold uppercase ${STATUS_STYLES[value] ?? STATUS_STYLES.pending}`}>
                              {value}
                            </span>
                          </div>
                        </li>
                      )
                    })}
                </ul>
              )}
              {students.length > STUDENTS_PER_PAGE ? (
                <PaginationBar
                  page={page}
                  totalPages={Math.ceil(students.length / STUDENTS_PER_PAGE)}
                  totalItems={students.length}
                  pageSize={STUDENTS_PER_PAGE}
                  itemName="students"
                  onPageChange={setPage}
                />
              ) : null}
            </Panel>

            <div className="min-w-0 space-y-5">
              <section aria-label="Downloads for this class" className="grid gap-4">
                <DocumentCard title="Attendance sheet" description="Every student’s final status and check-in time." icon={<FileText />}>
                  <Button size="sm" disabled={Boolean(exporting)} onClick={() => void handleExport('pdf')}>
                    <FileText className="h-3.5 w-3.5" /> Export PDF
                  </Button>
                  <Button variant="outline" size="sm" disabled={Boolean(exporting)} onClick={() => void handleExport('csv')}>
                    <FileDown className="h-3.5 w-3.5" /> Export CSV
                  </Button>
                </DocumentCard>
                {status !== 'scheduled' ? (
                  <DocumentCard title="Class monitoring form" description="The class list with check-in times where signatures would be." icon={<ClipboardList />}>
                    <ClassFormButton sessionId={session.id} label={session.date} />
                  </DocumentCard>
                ) : null}
                <DocumentCard title="Class photos" description="Time-stamped proof that the class met." icon={<Images />}>
                  <PhotoReportButton scope={{ sessionId: session.id }} label={session.date} text="Class photos" />
                </DocumentCard>
              </section>

              <Panel title={`Proof of class (${proofs.length})`} id="proof">
                {proofs.length === 0 ? (
                  <p className="py-2 text-center text-sm text-zinc-500">No proof photos were uploaded for this meeting.</p>
                ) : (
                  <ProofPhotoGrid proofs={proofs} />
                )}
              </Panel>
            </div>
          </div>

          {online ? (
            <p className="mt-4 flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
              <Video className="h-3 w-3" /> Online meeting: location is never collected (RA 10173); attendance rests on
              the two checkpoint scans.
            </p>
          ) : null}
        </div>
      </main>
    </div>
  )
}
