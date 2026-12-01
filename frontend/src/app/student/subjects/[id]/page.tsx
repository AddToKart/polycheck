'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { BookOpen, CalendarDays, MapPin, User, GraduationCap, Clock, Plus, Camera, Crown } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { ErrorDisplay } from '@/lib/hooks'
import { formatCampusDate, type Student, type Section, type Session, type SectionRole, type SessionPermission } from '@polycheck/shared'
import { formatSectionHeading, formatDateTime, formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/list/ListParts'
import { Panel } from '@/components/layout/Panel'
import { DateTile, EmptyState } from '@/components/visual/visual'
import { SessionStatusPill } from '@/components/sessions/SessionStatusPill'
import { Sidebar } from '@/components/layout/sidebar'
import { JoinClassButton } from '@/components/student/JoinClassButton'
import { SESSION_STATUS_LABELS, deriveSessionStatus } from '@/lib/session-status'
import { signedInAs, isStudent } from '@/lib/signed-in'
import { useRemembered } from '@/lib/remembered'
import { PageLoading } from '@/components/layout/PageLoading'

export default function StudentSubjectDetailPage() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  const [user, setUser] = useState<Student | null>(signedInAs<Student>(isStudent))
  const [section, setSection] = useRemembered<Section | null>(`my-subject:${id}`, null)
  const [sessions, setSessions, sessionsKnown] = useRemembered<Session[]>(`my-subject:${id}:meetings`, [])
  const [roles, setRoles] = useState<SectionRole[]>([])
  const [permission, setPermission] = useState<SessionPermission | null>(null)
  const [subject, setSubject] = useRemembered<{ name: string; code: string } | null>(`my-subject:${id}:name`, null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    const fn = async () => {
      const cu = api.getCurrentUser()
      if (!cu || cu.role !== 'student') {
        router.push('/')
        return
      }
      const student = cu as Student
      setUser(student)
      try {
        const studentRoles = await api.getStudentRoles(student.id)
        if (!active) return
        setRoles(studentRoles)
        if (studentRoles.find(r => r.sectionId === id && r.role === 'president')) {
          // The server only returns this student's own running permission.
          const permissions = await api.getActiveSessionPermissions(id)
          if (active) setPermission(permissions[0] ?? null)
        }
      } catch (error) {
        if (active) {
          setLoadError(describeMutationError(error, 'Unable to load your subject details.'))
        }
      }
    }
    void fn()
    return () => {
      active = false
    }
  }, [router, id, reloadKey])

  useEffect(() => {
    if (!id) return
    let active = true
    const fn = async () => {
      try {
        const meetings = api.getSessions(id)
        // Awaited below; this only stops an early failure being reported twice.
        meetings.catch(() => undefined)
        const sec = await api.getSection(id)
        if (!active) return
        if (sec) {
          const subj = await api.getSubject(sec.subjectId)
          if (!active) return
          if (subj) setSubject({ name: subj.name, code: subj.code })
          setSection(sec)
        }
        const sess = await meetings
        if (active) setSessions(sess)
      } catch (error) {
        if (active) {
          setLoadError(describeMutationError(error, 'Unable to load this subject.'))
        }
      }
    }
    void fn()
    return () => {
      active = false
    }
  }, [id, reloadKey, setSection, setSubject, setSessions])

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-brand-black p-6">
        <Card className="w-full max-w-md">
          <CardContent className="p-8">
            <ErrorDisplay message={loadError} onRetry={() => setReloadKey((key) => key + 1)} />
          </CardContent>
        </Card>
      </div>
    )
  }

  if (!user || !section || !sessionsKnown) return <PageLoading />
  const studentRoles = roles.filter(r => r.sectionId === id)
  const isPresident = studentRoles.some(r => r.role === 'president')
  const isQac = studentRoles.some(r => r.role === 'qac')
  const sessionsLeft = permission ? Math.max(0, permission.sessionLimit - permission.sessionsUsed) : 0
  const permissionText = !permission
    ? 'No active session permission. Ask your professor to grant it.'
    : sessionsLeft === 0
      ? `You have used all ${permission.sessionLimit} of your sessions. Ask your professor for another permission.`
      : `You can create ${sessionsLeft} more session${sessionsLeft === 1 ? '' : 's'} until ${formatDateTime(permission.expiresAt)}.`

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">
      <Sidebar user={{ ...user, email: user.email || '' } as any} onLogout={handleLogout} backHref="/student/dashboard" backLabel="Back to Dashboard" />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            back={{ href: '/student/dashboard', label: 'My Subjects' }}
            title={subject?.name ?? 'Subject'}
            description={`${subject?.code ?? ''} · ${formatSectionHeading(section)}`}
          />

          {/* Role Badges */}
          {studentRoles.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-6">
              {isPresident && (
                <span className="flex items-center gap-1 text-xs font-bold px-3 py-1 bg-maroon dark:bg-golden text-white dark:text-maroon-dark">
                  <Crown className="w-3 h-3" /> President
                </span>
              )}
              {isQac && (
                <span className="flex items-center gap-1 text-xs font-bold px-3 py-1 bg-maroon-dark text-golden border border-golden">
                  <Camera className="w-3 h-3" /> QAC
                </span>
              )}
            </div>
          )}

          {/* President - Create Session Button */}
          {isPresident && (
            <section className="mb-5 flex flex-wrap items-center justify-between gap-3 border border-l-4 border-zinc-200 border-l-golden bg-white px-4 py-4 dark:border-zinc-800 dark:border-l-golden dark:bg-zinc-900">
              <div className="flex min-w-0 items-center gap-3">
                <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center bg-maroon text-golden">
                  <Crown className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-heading text-base font-bold text-foreground">Section President</p>
                  <p id="president-permission" className="text-xs text-zinc-600 dark:text-zinc-400">
                    {permissionText}
                  </p>
                </div>
              </div>
              {/* Greyed out once the allowed sessions or the time run out. */}
              <Button
                className="min-h-11 disabled:bg-zinc-300 disabled:text-zinc-600 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500 md:min-h-0"
                size="sm"
                disabled={sessionsLeft === 0}
                aria-describedby="president-permission"
                onClick={() => router.push(`/student/subjects/${id}/create-session`)}
              >
                <Plus className="w-4 h-4 mr-1" /> Create Session
              </Button>
            </section>
          )}

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <Panel title="Subject Information" id="subject-information" icon={<BookOpen />} flush>
              <dl className="grid gap-px bg-zinc-200 sm:grid-cols-2 xl:grid-cols-1 dark:bg-zinc-800">
                {[
                  { icon: <User />, label: 'Instructor', value: section.teacherName },
                  { icon: <MapPin />, label: 'Room', value: section.room },
                  { icon: <GraduationCap />, label: 'Semester', value: section.semester },
                  {
                    icon: <Clock />,
                    label: 'Schedule',
                    value: (
                      <span className="flex flex-wrap gap-1.5">
                        {section.schedule.map((sd, i) => (
                          <span key={i} className="border border-maroon/25 bg-maroon/[0.06] px-2 py-0.5 text-xs font-bold text-maroon dark:border-golden/35 dark:bg-golden/10 dark:text-golden">
                            {sd.day} {formatTimeRange(sd.startTime, sd.endTime)}{sd.room ? ` (${sd.room})` : ''}
                          </span>
                        ))}
                      </span>
                    ),
                  },
                ].map((fact) => (
                  <div key={fact.label} className="flex items-start gap-3 bg-white px-4 py-3 dark:bg-zinc-900">
                    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center bg-maroon/[0.07] text-maroon dark:bg-golden/10 dark:text-golden [&_svg]:h-4 [&_svg]:w-4">
                      {fact.icon}
                    </span>
                    <div className="min-w-0">
                      <dt className="text-xs text-zinc-500 dark:text-zinc-400">{fact.label}</dt>
                      <dd className="break-words text-sm font-bold text-foreground">{fact.value}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            </Panel>

            {/* Sessions List */}
            <Panel title="Sessions" id="sessions" icon={<CalendarDays />} flush>
              {sessions.length === 0 ? (
                <EmptyState icon={<CalendarDays />} title="No sessions yet." message="Class meetings appear here once they are created." />
              ) : (
                <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {[...sessions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).map((session) => {
                    const state = deriveSessionStatus(session)
                    return (
                      <li key={session.id}>
                        <Link href={`/student/subjects/${id}/sessions/${session.id}`} className={`lift-row flex flex-wrap items-center gap-3 px-4 py-3 ${session.isActive ? 'bg-golden/10' : ''}`}>
                          <DateTile date={session.date} today={session.date === formatCampusDate()} />
                          <span className="min-w-0 flex-1 basis-40">
                            <span className="block text-sm font-bold text-foreground">{formatDisplayDate(session.date)}</span>
                            <span className="block text-xs text-zinc-600 dark:text-zinc-400">{formatTimeRange(session.startTime, session.endTime)}{session.room ? ` · ${session.room}` : ''}</span>
                          </span>
                          <span className="flex flex-wrap items-center gap-2">
                            {session.hostStudentId === user.id && (
                              <span className="flex items-center gap-1 text-xs text-maroon dark:text-golden font-bold">
                                <Crown className="w-3 h-3" /> You run this
                              </span>
                            )}
                            <SessionStatusPill status={state} label={SESSION_STATUS_LABELS[state]} />
                            {isQac && (
                              <span className="flex items-center gap-1 text-xs text-maroon dark:text-golden font-bold">
                                <Camera className="w-3 h-3" /> Upload
                              </span>
                            )}
                          </span>
                        </Link>
                        <JoinClassButton session={session} className="w-full sm:w-auto" />
                      </li>
                    )
                  })}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      </main>
    </div>
  )
}
