'use client'
/* eslint-disable */

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, BookOpen, CalendarDays, MapPin, User, GraduationCap, Clock, LogOut, Plus, Camera, Play, Crown } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { ErrorDisplay } from '@/lib/hooks'
import type { Student, Section, Session, SectionRole, SessionPermission } from '@polycheck/shared'
import { formatSectionHeading } from '@polycheck/shared/utils'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Sidebar } from '@/components/layout/sidebar'
import { JoinClassButton } from '@/components/student/JoinClassButton'
import { SESSION_STATUS_LABELS, deriveSessionStatus } from '@/lib/session-status'

export default function StudentSubjectDetailPage() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  const [user, setUser] = useState<Student | null>(null)
  const [section, setSection] = useState<Section | null>(null)
  const [sessions, setSessions] = useState<Session[]>([])
  const [roles, setRoles] = useState<SectionRole[]>([])
  const [permission, setPermission] = useState<SessionPermission | null>(null)
  const [subject, setSubject] = useState<{ name: string; code: string } | null>(null)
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
        const sec = await api.getSection(id)
        if (!active) return
        if (sec) {
          setSection(sec)
          const subj = await api.getSubject(sec.subjectId)
          if (active && subj) setSubject({ name: subj.name, code: subj.code })
        }
        const sess = await api.getSessions(id)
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
  }, [id, reloadKey])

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

  if (!user || !section) return null
  const studentRoles = roles.filter(r => r.sectionId === id)
  const isPresident = studentRoles.some(r => r.role === 'president')
  const isQac = studentRoles.some(r => r.role === 'qac')
  const sessionsLeft = permission ? Math.max(0, permission.sessionLimit - permission.sessionsUsed) : 0
  const permissionText = !permission
    ? 'No active session permission. Ask your teacher to grant it.'
    : sessionsLeft === 0
      ? `You have used all ${permission.sessionLimit} of your sessions. Ask your professor for another permission.`
      : `You can create ${sessionsLeft} more session${sessionsLeft === 1 ? '' : 's'} until ${new Date(permission.expiresAt).toLocaleString()}.`

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">
      <Sidebar user={{ ...user, email: user.email || '' } as any} onLogout={handleLogout} backHref="/student/dashboard" backLabel="Back to Dashboard" />

      <main className="flex-1 overflow-y-auto">
        <div className="p-8 max-w-3xl mx-auto">
          <div className="flex items-center gap-4 mb-8">
            <Button variant="ghost" asChild className="text-maroon dark:text-golden text-sm">
              <button onClick={() => router.push('/student/dashboard')}>
                <ArrowLeft className="w-4 h-4 mr-1" /> My Subjects
              </button>
            </Button>
          </div>

          <h1 className="text-3xl font-heading font-bold text-foreground mb-2">{subject?.name}</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-4">{subject?.code} &middot; {formatSectionHeading(section)}</p>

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
            <Card className="rounded-none border-zinc-300 dark:border-zinc-800 shadow-none mb-6">
              <CardContent className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Crown className="w-5 h-5 shrink-0 text-maroon dark:text-golden" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground">Section President</p>
                      <p id="president-permission" className="text-xs text-zinc-500">
                        {permissionText}
                      </p>
                    </div>
                  </div>
                  {/* Greyed out once the allowed sessions or the time run out. */}
                  <Button
                    className="min-h-11 bg-maroon hover:bg-maroon-dark text-white disabled:bg-zinc-300 disabled:text-zinc-600 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500 md:min-h-0"
                    size="sm"
                    disabled={sessionsLeft === 0}
                    aria-describedby="president-permission"
                    onClick={() => router.push(`/student/subjects/${id}/create-session`)}
                  >
                    <Plus className="w-4 h-4 mr-1" /> Create Session
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="rounded-none border-zinc-300 dark:border-zinc-800 shadow-none mb-6">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
                <BookOpen className="w-4 h-4 text-maroon dark:text-golden" /> Subject Information
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="flex items-start gap-3">
                  <User className="w-4 h-4 text-zinc-400 mt-0.5" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Instructor</p>
                    <p className="text-sm font-bold text-foreground">{section.teacherName}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-zinc-400 mt-0.5" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Room</p>
                    <p className="text-sm font-bold text-foreground">{section.room}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <GraduationCap className="w-4 h-4 text-zinc-400 mt-0.5" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Semester</p>
                    <p className="text-sm font-bold text-foreground">{section.semester}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Clock className="w-4 h-4 text-zinc-400 mt-0.5" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Schedule</p>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {section.schedule.map((sd, i) => (
                        <span key={i} className="text-xs bg-zinc-100 dark:bg-zinc-800 text-maroon dark:text-golden px-2 py-0.5 border border-zinc-200 dark:border-zinc-700">
                          {sd.day} {sd.startTime}-{sd.endTime}{sd.room ? ` (${sd.room})` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Sessions List */}
          <Card className="rounded-none border-zinc-300 dark:border-zinc-800 shadow-none mb-6">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
                <Play className="w-4 h-4 text-maroon dark:text-golden" /> Sessions
              </CardTitle>
            </CardHeader>
            <CardContent>
              {sessions.length === 0 ? (
                <p className="text-sm text-zinc-400 text-center py-4">No sessions yet.</p>
              ) : (
                <div className="space-y-2">
                  {[...sessions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).map((session) => (
                    <div key={session.id}>
                    <Link
                      href={`/student/subjects/${id}/sessions/${session.id}`}
                      className="block bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-maroon/30 dark:hover:border-golden/30 transition-colors p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                            {new Date(session.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                          </p>
                          <p className="text-xs text-zinc-500">{session.startTime} - {session.endTime}{session.room ? ` · ${session.room}` : ''}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          {session.isActive && <span className="w-2 h-2 bg-green-500 rounded-full" />}
                          {session.hostStudentId === user.id && (
                            <span className="flex items-center gap-1 text-[10px] text-maroon dark:text-golden font-bold">
                              <Crown className="w-3 h-3" /> You run this
                            </span>
                          )}
                          <span className="text-[10px] text-zinc-400">{SESSION_STATUS_LABELS[deriveSessionStatus(session)]}</span>
                          {isQac && (
                            <span className="flex items-center gap-1 text-[10px] text-maroon dark:text-golden font-medium">
                              <Camera className="w-3 h-3" /> Upload
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>
                    <JoinClassButton session={session} className="w-full sm:w-auto" />
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  )
}
