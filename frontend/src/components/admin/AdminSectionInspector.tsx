'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  FileDown,
  FileText,
  GraduationCap,
  KeyRound,
  Mail,
  MapPin,
  ShieldCheck,
  UserRound,
  Users,
} from 'lucide-react'
import { api, isNetworkFailure, requestUserLogout } from '@/lib/api-client'
import type { SectionRole, Section, Session, Student, User } from '@polycheck/shared'
import { formatSectionHeading } from '@polycheck/shared/utils'
import { campusCourseName } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { LoadingSpinner } from '@/lib/hooks'
import { PhotoReportButton } from '@/components/proofs/PhotoReportButton'
import { AttendanceReportExport } from '@/components/faculty/AttendanceReportExport'
import { deriveSessionStatus, SESSION_STATUS_LABELS } from '@/lib/session-status'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

const SESSION_BADGE_CLASSES: Record<ReturnType<typeof deriveSessionStatus>, string> = {
  active: 'bg-golden text-maroon-dark',
  scheduled: 'border border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300',
  completed: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
  rescheduled: 'bg-maroon-dark text-golden border border-golden',
}

const dayLabel = (iso: string | undefined, fallback = '—') =>
  iso ? new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : fallback

type RosterRow = Student & { attendance: { present: number; late: number; absent: number; disputed: number } }

/**
 * Administrative section inspector: everything an administrator needs to
 * understand a class — who teaches it, which course, room and schedule, the
 * join-code state, the full roster with attendance totals, and the class's
 * meetings — with document extraction only. It renders no classroom
 * controls: sections, sessions and attendance are owned by the professor,
 * and every professor action is audited server-side.
 */
export function AdminSectionInspector({ user, sectionId }: { user: User; sectionId: string }) {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const [section, setSection] = useState<Section | null>(null)
  const [subject, setSubject] = useState<{ name: string; code: string } | null>(null)
  const [roster, setRoster] = useState<RosterRow[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  const [roles, setRoles] = useState<SectionRole[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [exporting, setExporting] = useState<string | null>(null)

  const handleDownload = async (kind: 'master-list' | 'class-record', format: 'pdf' | 'docx') => {
    const key = `${kind}:${format}`
    if (!sectionId || exporting) return
    setExporting(key)
    try {
      const path =
        kind === 'master-list'
          ? `/docs/master-list/${encodeURIComponent(sectionId)}?format=${format}`
          : `/docs/class-record/${encodeURIComponent(sectionId)}?format=${format}`
      const blob = await api.downloadAssistantFile(path)
      triggerBrowserDownload(blob, `${kind}-${section?.section ?? 'section'}.${format}`)
      addNotification('success', 'Download ready', `The ${kind === 'master-list' ? 'master list' : 'class record'} has been saved.`)
    } catch (cause) {
      addNotification('error', 'Download failed', describeMutationError(cause))
    } finally {
      setExporting(null)
    }
  }

  const load = useCallback(async () => {
    if (!sectionId) return
    setLoading(true)
    setError(null)
    try {
      const [nextSection, nextRoster, nextSessions, nextRoles] = await Promise.all([
        api.getSection(sectionId),
        api.getSectionStudents(sectionId),
        api.getSectionSessions(sectionId),
        api.getSectionRoles(sectionId).catch((cause) => {
          if (isNetworkFailure(cause)) return [] as SectionRole[]
          throw cause
        }),
      ])
      setSection(nextSection)
      setRoster(nextRoster as RosterRow[])
      setSessions(nextSessions)
      setRoles(nextRoles)
      const subj = await api.getSubject(nextSection.subjectId).catch(() => null)
      setSubject(subj ? { name: subj.name, code: subj.code } : null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The section could not load.')
    } finally {
      setLoading(false)
    }
  }, [sectionId])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (loading) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-zinc-50 dark:bg-brand-black" role="status" aria-live="polite">
        <LoadingSpinner size="lg" />
        <p className="text-sm font-semibold text-maroon-dark dark:text-golden">Loading section inspector…</p>
      </div>
    )
  }
  if (error || !section) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 dark:bg-brand-black">
        <section className="w-full max-w-md border border-zinc-200 bg-white p-8 text-center dark:border-golden/15 dark:bg-surface-dark" role="alert">
          <p className="text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">Section unavailable</p>
          <h1 className="mt-2 font-heading text-2xl font-bold text-maroon-dark dark:text-white">The section inspector couldn’t load</h1>
          <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">{error}</p>
          <Button className="mt-6" onClick={() => setReloadKey((key) => key + 1)}>Retry</Button>
        </section>
      </main>
    )
  }

  const heading = formatSectionHeading(section)
  const presentTotal = roster.reduce((sum, row) => sum + row.attendance.present, 0)
  const lateTotal = roster.reduce((sum, row) => sum + row.attendance.late, 0)
  const absentTotal = roster.reduce((sum, row) => sum + row.attendance.absent, 0)
  const disputedTotal = roster.reduce((sum, row) => sum + row.attendance.disputed, 0)

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref="/faculty/subjects" backLabel="Back to Subjects" />
      <main className="flex-1 overflow-y-auto">
        <div className="p-8 max-w-6xl mx-auto">
          <div className="flex flex-wrap items-center gap-3 mb-6">
            <Link href={`/faculty/subjects/${section.subjectId}`} className="text-maroon dark:text-golden hover:underline text-sm flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Back to subject
            </Link>
            <Badge className="bg-maroon-dark text-golden border border-golden uppercase tracking-widest text-[10px]">
              <ShieldCheck className="w-3 h-3 mr-1" /> Admin inspector · read-only
            </Badge>
          </div>

          {/* Section identity */}
          <Card className="mb-6 border-t-4 border-t-maroon dark:border-t-golden">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div className="min-w-0">
                <CardTitle className="text-2xl font-heading font-bold text-maroon-dark dark:text-white">{heading}</CardTitle>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
                  {subject ? `${subject.name} (${subject.code})` : ''}
                  {section.course ? ` · ${campusCourseName(section.course)}` : ''}
                  {section.semester ? ` · ${section.semester}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" disabled={Boolean(exporting)} onClick={() => void handleDownload('master-list', 'pdf')}>
                  <FileDown className="w-3.5 h-3.5" /> Master list
                </Button>
                <Button variant="outline" size="sm" disabled={Boolean(exporting)} onClick={() => void handleDownload('class-record', 'pdf')}>
                  <FileText className="w-3.5 h-3.5" /> Class record
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/faculty/sections/${section.id}/monitoring-form`}>Monthly monitoring form</Link>
                </Button>
                <PhotoReportButton scope={{ sectionId: section.id }} label={section.section} text="Class photos" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="flex items-start gap-2">
                  <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Professor</p>
                    <p className="font-bold text-zinc-800 dark:text-zinc-100">{section.teacherName}</p>
                    {section.teacherEmail ? (
                      <p className="flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
                        <Mail className="h-3 w-3 shrink-0" />
                        <span className="truncate">{section.teacherEmail}</span>
                      </p>
                    ) : null}
                    {section.teacherDepartment ? (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">Department {section.teacherDepartment}</p>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Room</p>
                    <p className="font-bold text-zinc-800 dark:text-zinc-100">{section.room || '—'}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Join code</p>
                    <p className="font-mono font-bold text-zinc-800 dark:text-zinc-100">{section.enrollmentCode || '—'}</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {section.enrollmentCodeExpiry ? `Expires ${dayLabel(section.enrollmentCodeExpiry)}` : 'No expiry set'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2 sm:col-span-2 lg:col-span-3">
                  <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Schedule</p>
                    {section.schedule.length === 0 ? (
                      <p className="text-sm text-zinc-400">No schedule set</p>
                    ) : (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-zinc-800 dark:text-zinc-100">
                        {section.schedule.map((slot) => (
                          <span key={`${slot.day}-${slot.startTime}`} className="flex items-center gap-1">
                            <Clock className="h-3 w-3 shrink-0 text-zinc-400" />
                            {slot.day} {slot.startTime}–{slot.endTime}
                            {slot.room ? ` · ${slot.room}` : ''}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-200 pt-4 sm:grid-cols-4 dark:border-zinc-800">
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Students</p>
                  <p className="text-lg font-bold text-zinc-800 dark:text-zinc-100">{roster.length}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Present marks</p>
                  <p className="text-lg font-bold text-golden-dark">{presentTotal}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Late marks</p>
                  <p className="text-lg font-bold text-maroon dark:text-red-300">{lateTotal}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Absent / disputed</p>
                  <p className="text-lg font-bold text-zinc-800 dark:text-zinc-100">
                    {absentTotal} / {disputedTotal}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Officers */}
          {roles.length > 0 ? (
            <Card className="mb-6">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base text-zinc-800 dark:text-zinc-100">
                  <GraduationCap className="w-4 h-4 text-maroon dark:text-golden" /> Section officers
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {roles.map((role) => (
                  <Badge key={role.id} className="bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800">
                    {role.role === 'president' ? 'President' : 'QAC'} · {role.studentName}
                  </Badge>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {/* Sessions */}
          <Card className="mb-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-zinc-800 dark:text-zinc-100">
                <CalendarDays className="w-4 h-4 text-maroon dark:text-golden" /> Class meetings ({sessions.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {sessions.length === 0 ? (
                <p className="py-6 text-center text-sm text-zinc-400">No meetings have been scheduled for this section.</p>
              ) : (
                <div className="divide-y divide-zinc-200 border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                  {[...sessions]
                    .sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime))
                    .map((session) => {
                      const status = deriveSessionStatus(session)
                      return (
                        <Link
                          key={session.id}
                          href={`/faculty/sessions/${session.id}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">
                              {new Date(`${session.date}T00:00:00`).toLocaleDateString('en-PH', {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </p>
                            <p className="mt-0.5 text-xs text-zinc-500">
                              {session.startTime}–{session.endTime}
                              {session.room ? ` · ${session.room}` : ''}
                              {session.mode === 'online' ? ' · Online' : ''}
                            </p>
                          </div>
                          <Badge className={SESSION_BADGE_CLASSES[status]}>{SESSION_STATUS_LABELS[status]}</Badge>
                        </Link>
                      )
                    })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Roster */}
          <Card className="mb-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-zinc-800 dark:text-zinc-100">
                <Users className="w-4 h-4 text-maroon dark:text-golden" /> Roster ({roster.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {roster.length === 0 ? (
                <p className="py-6 text-center text-sm text-zinc-400">No students enrolled.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr className="border-b-2 border-zinc-300/60 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50 text-left">
                        <th className="px-3 py-2 font-bold text-zinc-500 dark:text-zinc-400">Student No.</th>
                        <th className="px-3 py-2 font-bold text-zinc-500 dark:text-zinc-400">Name</th>
                        <th className="px-3 py-2 font-bold text-zinc-500 dark:text-zinc-400">Program</th>
                        <th className="px-3 py-2 text-center font-bold text-zinc-500 dark:text-zinc-400">Present</th>
                        <th className="px-3 py-2 text-center font-bold text-zinc-500 dark:text-zinc-400">Late</th>
                        <th className="px-3 py-2 text-center font-bold text-zinc-500 dark:text-zinc-400">Absent</th>
                        <th className="px-3 py-2 text-center font-bold text-zinc-500 dark:text-zinc-400">Disputed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...roster]
                        .sort((a, b) => (a.studentId ?? '').localeCompare(b.studentId ?? ''))
                        .map((row) => (
                          <tr key={row.id} className="border-b border-zinc-200/80 dark:border-zinc-800">
                            <td className="px-3 py-2 font-mono text-xs text-zinc-600 dark:text-zinc-300">{row.studentId}</td>
                            <td className="px-3 py-2 font-medium text-zinc-800 dark:text-zinc-100">{row.fullName}</td>
                            <td className="px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400">{row.program || '—'}</td>
                            <td className="px-3 py-2 text-center font-bold text-golden-dark">{row.attendance.present}</td>
                            <td className="px-3 py-2 text-center font-bold text-maroon dark:text-red-300">{row.attendance.late}</td>
                            <td className="px-3 py-2 text-center font-bold text-zinc-700 dark:text-zinc-200">{row.attendance.absent}</td>
                            <td className="px-3 py-2 text-center font-bold text-zinc-500 dark:text-zinc-400">{row.attendance.disputed}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="mt-3 border border-dashed border-zinc-300 p-3 text-[11px] text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                The professor manages this roster — enrollment, removals and status overrides stay with them and are
                audited. This view never changes classroom data.
              </div>
            </CardContent>
          </Card>

          <div className="pb-4">
            <AttendanceReportExport sectionId={section.id} label={heading} />
          </div>
        </div>
      </main>
    </div>
  )
}
