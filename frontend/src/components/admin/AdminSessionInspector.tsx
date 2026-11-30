'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileDown,
  FileText,
  Gavel,
  MapPin,
  ShieldCheck,
  Users,
  Video,
} from 'lucide-react'
import { api, isNetworkFailure, requestUserLogout } from '@/lib/api-client'
import type { AttendanceRecord, ProofOfClass, Section, Session, Student, User } from '@polycheck/shared'
import { formatSectionHeading } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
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

const SESSION_BADGE_CLASSES: Record<ReturnType<typeof deriveSessionStatus>, string> = {
  active: 'bg-green-500 text-white',
  scheduled: 'border border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300',
  completed: 'bg-zinc-800 text-zinc-100 dark:bg-zinc-200 dark:text-zinc-800',
  rescheduled: 'bg-maroon-dark text-golden border border-golden',
}

const dayLabel = (iso: string) =>
  iso
    ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    : '—'

/**
 * Administrative session inspector: a descriptive, strictly read-only record
 * of one class meeting — when and where it ran, who teaches the section, the
 * full roster with final statuses and check-in times, and document
 * extraction. The live cockpit (QR, PIN, overrides, ending) stays with the
 * professor; nothing here changes classroom data.
 */
export function AdminSessionInspector({ user, sessionId }: { user: User; sessionId: string }) {
  const router = useRouter()
  const { addNotification } = useNotifications()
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
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-zinc-50 dark:bg-brand-black" role="status" aria-live="polite">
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
      <main className="flex-1 overflow-y-auto">
        <div className="p-8 max-w-5xl mx-auto">
          <div className="flex flex-wrap items-center gap-3 mb-6">
            <Link href={`/faculty/sections/${section.id}`} className="text-maroon dark:text-golden hover:underline text-sm flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Back to section
            </Link>
            <Badge className="bg-maroon-dark text-golden border border-golden uppercase tracking-widest text-[10px]">
              <ShieldCheck className="w-3 h-3 mr-1" /> Admin inspector · read-only
            </Badge>
          </div>

          {/* Session identity */}
          <Card className="mb-6 border-t-4 border-t-maroon dark:border-t-golden">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div className="min-w-0">
                <CardTitle className="flex flex-wrap items-center gap-2 text-2xl font-heading font-bold text-maroon-dark dark:text-white">
                  {session.subjectName}
                  <Badge className={SESSION_BADGE_CLASSES[status]}>{SESSION_STATUS_LABELS[status]}</Badge>
                </CardTitle>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
                  {formatSectionHeading(section)} · {section.semester}
                  {section.course ? ` · ${section.course}` : ''}
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Professor {section.teacherName}
                  {section.teacherEmail ? ` · ${section.teacherEmail}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" disabled={Boolean(exporting)} onClick={() => void handleExport('csv')}>
                  <FileDown className="w-3.5 h-3.5" /> Export CSV
                </Button>
                <Button variant="outline" size="sm" disabled={Boolean(exporting)} onClick={() => void handleExport('pdf')}>
                  <FileText className="w-3.5 h-3.5" /> Export PDF
                </Button>
                {status !== 'scheduled' ? <ClassFormButton sessionId={session.id} label={session.date} /> : null}
                <PhotoReportButton scope={{ sessionId: session.id }} label={session.date} text="Class photos" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="flex items-start gap-2">
                  <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Date</p>
                    <p className="text-sm font-bold text-zinc-800 dark:text-zinc-100">{dayLabel(session.date)}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Time</p>
                    <p className="text-sm font-bold text-zinc-800 dark:text-zinc-100">
                      {session.startTime}–{session.endTime}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">{online ? 'Mode' : 'Room'}</p>
                    <p className="text-sm font-bold text-zinc-800 dark:text-zinc-100">
                      {online ? 'Online · no GPS' : session.room || '—'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Users className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Recorded</p>
                    <p className="text-sm font-bold text-zinc-800 dark:text-zinc-100">
                      {records.length} of {students.length} students
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 border-t border-zinc-200 pt-4 sm:grid-cols-6 dark:border-zinc-800">
                {(
                  [
                    ['Present', count('present'), 'text-golden-dark'],
                    ['Late', count('late'), 'text-maroon dark:text-red-300'],
                    ['Incomplete', count('incomplete'), 'text-maroon-dark dark:text-golden'],
                    ['Absent', count('absent'), 'text-maroon-dark dark:text-red-400'],
                    ['Excused', count('excused'), 'text-maroon dark:text-golden'],
                    ['Disputed', count('disputed'), 'text-maroon dark:text-golden'],
                  ] as const
                ).map(([label, value, tone]) => (
                  <div key={label} className="text-center">
                    <p className={`text-2xl font-bold ${tone}`}>{value}</p>
                    <p className="text-[10px] uppercase tracking-widest text-zinc-500 dark:text-zinc-400">{label}</p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Roster */}
          <Card className="mb-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-zinc-800 dark:text-zinc-100">
                <Users className="w-4 h-4 text-maroon dark:text-golden" /> Attendance record
              </CardTitle>
            </CardHeader>
            <CardContent>
              {students.length === 0 ? (
                <p className="py-6 text-center text-sm text-zinc-400">No students enrolled in this section.</p>
              ) : (
                <div className="space-y-1">
                  {[...students]
                    .sort((a, b) => (a.studentId ?? '').localeCompare(b.studentId ?? ''))
                    .map((student) => {
                      const record = recordByStudent.get(student.id)
                      const value = (record?.status ?? 'pending') as string
                      return (
                        <div
                          key={student.id}
                          className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-3 py-2.5 dark:border-zinc-800"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium dark:text-white">{student.fullName}</p>
                            <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">{student.studentId}</p>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {online && record ? (
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                                In {record.checkInTime ? new Date(record.checkInTime).toLocaleTimeString() : '—'}
                                {' · '}
                                Out {record.checkOutTime ? new Date(record.checkOutTime).toLocaleTimeString() : '—'}
                              </span>
                            ) : null}
                            {record?.importId ? (
                              <span className="text-[10px] uppercase tracking-widest text-zinc-400">Imported</span>
                            ) : null}
                            {record?.manuallySet ? <Edit3 className="h-3.5 w-3.5 text-maroon dark:text-golden" /> : null}
                            {record?.disputeReason ? <Gavel className="h-3.5 w-3.5 text-maroon dark:text-golden" /> : null}
                            <span className={`px-2 py-0.5 text-[10px] font-semibold uppercase ${STATUS_STYLES[value] ?? STATUS_STYLES.pending}`}>
                              {value}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                </div>
              )}
              <div className="mt-3 border border-dashed border-zinc-300 p-3 text-[11px] text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                Statuses are final here. Overrides, dispute resolutions and manual marks are the professor&apos;s tools
                and are audited; use the exports or the dispute timeline on a record for forensics.
              </div>
            </CardContent>
          </Card>

          {/* Proof of class */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-zinc-800 dark:text-zinc-100">
                <CheckCircle2 className="w-4 h-4 text-maroon dark:text-golden" /> Proof of class ({proofs.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {proofs.length === 0 ? (
                <p className="py-4 text-center text-sm text-zinc-400">No proof photos were uploaded for this meeting.</p>
              ) : (
                <ProofPhotoGrid proofs={proofs} />
              )}
              {proofs.length > 0 ? (
                <p className="mt-3 flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <Download className="h-3 w-3" /> Use “Class photos” above to download the timestamped PDF.
                </p>
              ) : null}
            </CardContent>
          </Card>

          {online ? (
            <p className="mt-4 flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
              <Video className="h-3 w-3" /> Online meeting: location is never collected (RA 10173); attendance rests on
              the two checkpoint scans.
            </p>
          ) : null}
        </div>
      </main>
    </div>
  )
}
