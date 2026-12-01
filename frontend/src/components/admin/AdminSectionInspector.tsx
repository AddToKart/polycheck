'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { CalendarDays, Clock, KeyRound, MapPin, UserRound, Users } from 'lucide-react'
import { api, isNetworkFailure, requestUserLogout } from '@/lib/api-client'
import type { SectionRole, Section, Session, Student, User } from '@polycheck/shared'
import { formatSectionHeading, formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
import { campusCourseName } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { PageHeader, StatusTabs, SummaryStrip } from '@/components/list/ListParts'
import { Panel } from '@/components/layout/Panel'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { SectionDocuments } from '@/components/documents/SectionDocuments'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { LoadingSpinner } from '@/lib/hooks'
import { deriveSessionStatus, SESSION_STATUS_LABELS } from '@/lib/session-status'

const SESSION_BADGE_CLASSES: Record<ReturnType<typeof deriveSessionStatus>, string> = {
  active: 'bg-golden text-maroon-dark',
  scheduled: 'border border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300',
  completed: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
  rescheduled: 'bg-maroon-dark text-golden border border-golden',
}

const dayLabel = (iso: string | undefined, fallback = '—') =>
  iso ? formatDisplayDate(iso) : fallback

const MEETINGS_PER_PAGE = 10
const ROSTER_PER_PAGE = 15

function Detail({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span aria-hidden="true" className="mt-0.5 shrink-0 text-maroon dark:text-golden [&_svg]:h-4 [&_svg]:w-4">{icon}</span>
      <div className="min-w-0 flex-1">
        <dt className="text-xs text-zinc-500 dark:text-zinc-400">{label}</dt>
        <dd className="mt-0.5 text-sm">{children}</dd>
      </div>
    </div>
  )
}

type RosterRow = Student & { attendance: { present: number; late: number; absent: number; disputed: number } }

/**
 * Administrative section inspector: everything an administrator needs to
 * understand a class — who teaches it, which course, room and schedule, the
 * join-code state, the full roster with attendance totals, and the class's
 * meetings — with document extraction only. It renders no classroom
 * controls: sections, sessions and attendance are owned by the professor,
 * and every professor action is audited server-side.
 */
export function AdminSectionInspector({
  user,
  sectionId,
  initialTab = 'overview',
}: {
  user: User
  sectionId: string
  initialTab?: 'overview' | 'documents'
}) {
  const router = useRouter()
  const [section, setSection] = useState<Section | null>(null)
  const [subject, setSubject] = useState<{ name: string; code: string } | null>(null)
  const [roster, setRoster] = useState<RosterRow[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  const [roles, setRoles] = useState<SectionRole[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [tab, setTab] = useState<'overview' | 'documents'>(initialTab)
  const [meetingPage, setMeetingPage] = useState(1)
  const [rosterPage, setRosterPage] = useState(1)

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
      <div className="flex min-h-[70vh] flex-1 flex-col items-center justify-center gap-4 bg-zinc-50 px-6 dark:bg-brand-black" role="status" aria-live="polite">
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
  const total = (key: keyof RosterRow['attendance']) => roster.reduce((sum, row) => sum + row.attendance[key], 0)
  const meetings = [...sessions].sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime))
  const students = [...roster].sort((a, b) => (a.studentId ?? '').localeCompare(b.studentId ?? ''))
  const meetingPages = Math.max(1, Math.ceil(meetings.length / MEETINGS_PER_PAGE))
  const rosterPages = Math.max(1, Math.ceil(students.length / ROSTER_PER_PAGE))
  const head = 'px-4 py-2.5 text-xs font-bold text-zinc-600 dark:text-zinc-400'

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref="/faculty/subjects" backLabel="Back to Subjects" />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            back={{ href: `/faculty/subjects/${section.subjectId}`, label: 'Back to subject' }}
            title={heading}
            description={[
              subject ? `${subject.name} (${subject.code})` : '',
              section.course ? campusCourseName(section.course) : '',
              section.semester,
            ]
              .filter(Boolean)
              .join(' · ')}
            facts={[{ label: 'Your access', value: 'Read-only: the professor manages this class' }]}
          />

          <div className="mb-4">
            <SummaryStrip
              label="This class so far"
              figures={[
                { label: 'Students', value: roster.length, icon: <Users />, hero: true },
                { label: 'Class meetings', value: sessions.length, icon: <CalendarDays /> },
                { label: 'Present marks', value: total('present') },
                { label: 'Late marks', value: total('late') },
                { label: 'Absent marks', value: total('absent') },
                { label: 'Disputed marks', value: total('disputed') },
              ]}
            />
          </div>

          <StatusTabs
            label="Section views"
            className="mb-4"
            value={tab}
            onChange={(value) => setTab(value as 'overview' | 'documents')}
            tabs={[
              { value: 'overview', label: 'Overview' },
              { value: 'documents', label: 'Documents & reports' },
            ]}
          />

          {tab === 'documents' ? (
            <SectionDocuments section={section} subjectCode={subject?.code ?? ''} canImport={false} />
          ) : (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div className="min-w-0 space-y-5">
                <Panel title={`Class meetings (${sessions.length})`} id="meetings" flush>
                  {meetings.length === 0 ? (
                    <p className="px-4 py-8 text-center text-sm text-zinc-500">No meetings have been scheduled for this section.</p>
                  ) : (
                    <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {meetings.slice((meetingPage - 1) * MEETINGS_PER_PAGE, meetingPage * MEETINGS_PER_PAGE).map((session) => {
                        const status = deriveSessionStatus(session)
                        return (
                          <li key={session.id}>
                            <Link
                              href={`/faculty/sessions/${session.id}`}
                              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                            >
                              <span className="min-w-0">
                                <span className="block text-sm font-bold">{formatDisplayDate(session.date, { weekday: true })}</span>
                                <span className="block text-xs text-zinc-500">
                                  {formatTimeRange(session.startTime, session.endTime)}
                                  {session.room ? ` · ${session.room}` : ''}
                                  {session.mode === 'online' ? ' · Online' : ''}
                                </span>
                              </span>
                              <Badge className={SESSION_BADGE_CLASSES[status]}>{SESSION_STATUS_LABELS[status]}</Badge>
                            </Link>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                  {meetings.length > MEETINGS_PER_PAGE ? (
                    <PaginationBar page={meetingPage} totalPages={meetingPages} totalItems={meetings.length} pageSize={MEETINGS_PER_PAGE} itemName="meetings" onPageChange={setMeetingPage} />
                  ) : null}
                </Panel>

                <Panel
                  title={`Roster (${roster.length})`}
                  id="roster"
                  description="The professor manages this roster; enrollment, removals and changed marks stay with them and are logged."
                  flush
                >
                  {students.length === 0 ? (
                    <p className="px-4 py-8 text-center text-sm text-zinc-500">No students enrolled.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[640px] text-sm">
                        <thead className="border-b border-zinc-200 bg-zinc-50 text-left dark:border-zinc-800 dark:bg-zinc-950">
                          <tr>
                            <th className={head}>Student number</th>
                            <th className={head}>Name</th>
                            <th className={head}>Program</th>
                            <th className={`${head} text-right`}>Present</th>
                            <th className={`${head} text-right`}>Late</th>
                            <th className={`${head} text-right`}>Absent</th>
                            <th className={`${head} text-right`}>Disputed</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                          {students.slice((rosterPage - 1) * ROSTER_PER_PAGE, rosterPage * ROSTER_PER_PAGE).map((row) => (
                            <tr key={row.id}>
                              <td className="px-4 py-2 font-mono text-xs text-zinc-600 dark:text-zinc-300">{row.studentId}</td>
                              <td className="px-4 py-2 font-medium">{row.fullName}</td>
                              <td className="px-4 py-2 text-xs text-zinc-500 dark:text-zinc-400">{row.program || '—'}</td>
                              <td className="px-4 py-2 text-right tabular-nums">{row.attendance.present}</td>
                              <td className="px-4 py-2 text-right tabular-nums">{row.attendance.late}</td>
                              <td className="px-4 py-2 text-right tabular-nums">{row.attendance.absent}</td>
                              <td className="px-4 py-2 text-right tabular-nums">{row.attendance.disputed}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {students.length > ROSTER_PER_PAGE ? (
                    <PaginationBar page={rosterPage} totalPages={rosterPages} totalItems={students.length} pageSize={ROSTER_PER_PAGE} itemName="students" onPageChange={setRosterPage} />
                  ) : null}
                </Panel>
              </div>

              <div className="min-w-0 space-y-5">
                <Panel title="Class details" id="class-details" flush>
                  <dl className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    <Detail icon={<UserRound />} label="Professor">
                      <span className="block font-bold">{section.teacherName}</span>
                      {section.teacherEmail ? <span className="block break-all text-xs text-zinc-500 dark:text-zinc-400">{section.teacherEmail}</span> : null}
                      {section.teacherDepartment ? <span className="block text-xs text-zinc-500 dark:text-zinc-400">Department {section.teacherDepartment}</span> : null}
                    </Detail>
                    <Detail icon={<MapPin />} label="Room">
                      <span className="font-bold">{section.room || '—'}</span>
                    </Detail>
                    <Detail icon={<Clock />} label="Weekly schedule">
                      {section.schedule.length === 0
                        ? 'No schedule set'
                        : section.schedule.map((slot) => (
                            <span key={`${slot.day}-${slot.startTime}`} className="block">
                              {slot.day} {formatTimeRange(slot.startTime, slot.endTime)}
                              {slot.room ? ` · ${slot.room}` : ''}
                            </span>
                          ))}
                    </Detail>
                    <Detail icon={<KeyRound />} label="Join code">
                      <span className="block font-mono font-bold">{section.enrollmentCode || '—'}</span>
                      <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                        {section.enrollmentCodeExpiry ? `Expires ${dayLabel(section.enrollmentCodeExpiry)}` : 'No expiry set'}
                      </span>
                    </Detail>
                  </dl>
                </Panel>

                {roles.length > 0 ? (
                  <Panel title="Section officers" id="officers" flush>
                    <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {roles.map((role) => (
                        <li key={role.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                          <span className="font-semibold">{role.studentName}</span>
                          <span className="text-xs text-zinc-500">{role.role === 'president' ? 'President' : 'QAC'}</span>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
