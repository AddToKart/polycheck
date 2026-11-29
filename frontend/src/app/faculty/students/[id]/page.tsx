'use client'

import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, UserX, RefreshCw, School } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import type { User, Student, Session, AttendanceRecord, AttendanceStatus, EditableAttendanceStatus } from '@polycheck/shared'
import { Card, CardContent } from '@/components/ui/card'
import { ImportedLabel } from '@/components/attendance-import/ImportedLabel'
import { Button } from '@/components/ui/button'
import { ErrorDisplay, LoadingSpinner } from '@/lib/hooks'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'
import { Sidebar } from '@/components/layout/sidebar'
import { StudentGovernanceActions } from '@/components/faculty/StudentGovernanceActions'
import { HologramOverlay } from '@/components/student/HologramOverlay'
import { InstitutionHeaderLines } from '@/components/branding/InstitutionHeaderLines'
import { StatusChangeDialog } from '@/components/faculty/StatusChangeDialog'
import { useNotifications } from '@/lib/notifications'
import { reviewQueueFor } from '@/lib/manual-status'

const statusConfig: Record<AttendanceStatus, { label: string; bg: string; text: string }> = {
  present: { label: 'Present', bg: 'bg-amber-50 dark:bg-amber-950', text: 'text-amber-600' },
  late: { label: 'Late', bg: 'bg-red-50 dark:bg-red-950', text: 'text-red-700' },
  absent: { label: 'Absent', bg: 'bg-zinc-100 dark:bg-zinc-800', text: 'text-zinc-600' },
  excused: { label: 'Excused', bg: 'bg-maroon text-golden border border-golden', text: '' },
  pending: { label: 'Pending', bg: 'bg-white dark:bg-zinc-900', text: 'text-maroon' },
  disputed: { label: 'Disputed', bg: 'bg-zinc-900 dark:bg-black', text: 'text-amber-400' },
  incomplete: {
    label: 'Incomplete',
    bg: 'bg-white dark:bg-transparent border border-dashed border-maroon dark:border-golden',
    text: 'text-maroon-dark dark:text-golden',
  },
}

const SESSION_PAGE_SIZE = 5

export default function StudentDetailPage() {
  const params = useParams()
  const searchParams = useSearchParams()
  const router = useRouter()
  const studentId = params.id as string
  const sectionId = searchParams.get('sectionId') || ''
  const [user, setUser] = useState<User | null>(null)
  const [student, setStudent] = useState<Student | null>(null)
  const [sessions, setSessions] = useState<Session[]>([])
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [sessionPage, setSessionPage] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const { run, isPending } = useRunMutation()
  const { addNotification } = useNotifications()
  // The meeting whose status is being changed; nothing is saved until it is confirmed.
  const [editing, setEditing] = useState<{ session: Session; record?: AttendanceRecord } | null>(null)

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(cu)
  }, [router])

  useEffect(() => {
    let active = true
    const init = async () => {
      if (!studentId) {
        setLoadError('No student was selected.')
        return
      }
      setLoadError(null)
      try {
        let secId = sectionId
        if (!secId) {
          const enrollments = await api.getEnrollments()
          const enr = enrollments.find((e) => e.studentId === studentId)
          if (enr) secId = enr.sectionId
        }
        if (!secId) {
          if (active) {
            setLoadError(
              'This student is not enrolled in a section yet. Open the student from a section roster to see their attendance.',
            )
          }
          return
        }
        const s = await api.getStudent(studentId)
        if (!s) { router.push('/faculty/subjects'); return }
        const [nextSessions, nextRecords] = await Promise.all([
          api.getSectionSessions(secId),
          api.getStudentAttendanceForSection(studentId, secId),
        ])
        if (!active) return
        setStudent(s)
        setSessions(nextSessions)
        setRecords(nextRecords)
        setReady(true)
      } catch (error) {
        if (active) {
          setLoadError(describeMutationError(error, 'Unable to load this student.'))
        }
      }
    }
    void init()
    return () => {
      active = false
    }
  }, [studentId, sectionId, router, reloadKey])

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  const handleRemove = async () => {
    if (!sectionId || !studentId) return
    if (!window.confirm(`Remove ${student?.fullName} from this subject? This cannot be undone.`)) return
    await run(
      'remove',
      async () => {
        await api.removeStudentFromSection(sectionId, studentId)
        router.push(`/faculty/sections/${sectionId}`)
      },
      { errorTitle: 'Could not remove the student' },
    )
  }

  const refreshStudent = async () => {
    await run(
      'refresh',
      async () => {
        const refreshed = await api.getStudent(studentId)
        setStudent(refreshed)
      },
      { errorTitle: 'Could not refresh the student' },
    )
  }

  const changeStatus = async (record: AttendanceRecord, nextStatus: EditableAttendanceStatus) => {
    await run(
      `status:${record.id}`,
      async () => {
        await api.updateAttendanceStatus(record.id, nextStatus)
        setRecords((prev) =>
          prev.map((r) => (r.id === record.id ? { ...r, status: nextStatus } : r))
        )
      },
      { errorTitle: 'Could not update the attendance status' },
    )
  }

  const addRecord = async (session: Session, status: EditableAttendanceStatus) => {
    const existing = records.find((r) => r.sessionId === session.id)
    if (existing) return
    await run(
      `add:${session.id}`,
      async () => {
        const newRecord: Omit<AttendanceRecord, 'status'> & { status: EditableAttendanceStatus } = {
          id: crypto.randomUUID(),
          sessionId: session.id,
          sectionId,
          studentId,
          studentName: student?.fullName ?? '',
          studentProgram: student?.program,
          timestamp: new Date().toISOString(),
          status,
          coordinates: { latitude: null, longitude: null },
          isSynced: false,
          notes: 'Manually marked by teacher',
        }
        await api.addAttendanceRecord(newRecord)
        setRecords((prev) => [...prev, newRecord])
      },
      { errorTitle: 'Could not add the attendance record' },
    )
  }

  const askToChange = (session: Session, record: AttendanceRecord | undefined) => {
    const queue = record ? reviewQueueFor(record.status) : null
    if (queue) {
      addNotification(
        'info',
        'Resolve it in its queue',
        `This record is ${record!.status}. Change it from the ${queue} page.`,
      )
      return
    }
    setEditing({ session, record })
  }

  const getRecordForSession = (sessionId: string) =>
    records.find((r) => r.sessionId === sessionId)

  const sortedSessions = useMemo(
    () => [...sessions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [sessions],
  )

  const sessionPageCount = Math.max(1, Math.ceil(sortedSessions.length / SESSION_PAGE_SIZE))
  const pagedSessions = sortedSessions.slice(sessionPage * SESSION_PAGE_SIZE, (sessionPage + 1) * SESSION_PAGE_SIZE)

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
  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-brand-black">
        <LoadingSpinner size="lg" />
      </div>
    )
  }
  if (!user || !student) return null
  const isTeacher = user.role === 'teacher'

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar
        user={user}
        onLogout={handleLogout}
        backHref={`/faculty/sections/${sectionId}`}
        backLabel="Back to Subject"
      />

      <main className="flex-1 overflow-y-auto">
        <div className="p-8 max-w-4xl mx-auto">
          <div className="flex flex-wrap items-center gap-4 mb-8">
            <Link href={`/faculty/sections/${sectionId}`} className="text-maroon dark:text-golden hover:underline text-sm flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Subject
            </Link>
            <h1 className="min-w-0 break-words text-2xl font-heading font-bold text-maroon-dark dark:text-white">{student.fullName}</h1>
          </div>

          {/* Flippable Virtual ID Card */}
          <div className="mb-8 flex flex-col items-center">
            {/* Flip Card Container */}
            <div
              className="relative h-[18rem] w-full max-w-xl cursor-pointer group perspective-[2000px] sm:h-auto sm:aspect-[1.586/1]"
              onClick={() => setFlipped(!flipped)}
            >
              <div className={`w-full h-full relative transition-transform duration-700 [transform-style:preserve-3d] ${flipped ? '[transform:rotateY(180deg)]' : ''}`}>
                
                {/* Front Face */}
                <div className="absolute inset-0 w-full h-full [backface-visibility:hidden] bg-white dark:bg-id-paper-dark border-2 border-maroon dark:border-golden shadow-xl overflow-hidden flex flex-col rounded-none">
                  {/* Institution header */}
                  <div className="bg-maroon px-3 py-3 sm:px-5 flex items-center justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800">
                    <InstitutionHeaderLines
                      nameClassName="text-xs font-bold text-golden tracking-wider"
                      campusClassName="text-[10px] font-medium text-white/80 tracking-[3px] mt-0.5"
                    />
                    <div className="w-9 h-9 bg-white/15 rounded-full flex items-center justify-center">
                      <School className="w-5 h-5 text-white" />
                    </div>
                  </div>

                  {/* Body */}
                  <div className="flex-1 flex p-3 sm:p-5 items-center gap-3 sm:gap-6 relative bg-id-paper dark:bg-id-paper-dark">
                    <div className="absolute inset-0 opacity-[0.03] dark:opacity-[0.05]" style={{ backgroundImage: 'url(/brand-mark.png)', backgroundPosition: 'center', backgroundSize: 'contain', backgroundRepeat: 'no-repeat' }}></div>
                    <div className="w-16 h-20 sm:w-24 sm:h-32 bg-maroon dark:bg-golden flex items-center justify-center shrink-0 border-2 border-zinc-300 dark:border-zinc-800 shadow-md">
                      <span className="text-2xl font-heading font-bold text-white dark:text-maroon-dark">
                        {student.fullName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col justify-center">
                      <h2 className="break-words text-sm sm:text-lg font-heading font-bold text-zinc-900 dark:text-white leading-tight uppercase">{student.fullName}</h2>
                      <p className="text-xs sm:text-sm font-mono font-bold text-maroon dark:text-golden mt-1">{student.studentId}</p>
                      <hr className="my-2 sm:my-3 border-zinc-200 dark:border-zinc-700" />
                      <div className="grid grid-cols-2 gap-2 sm:gap-4">
                        <div>
                          <p className="text-[8px] uppercase tracking-widest text-zinc-500 font-bold mb-1">Program</p>
                          <p className="text-xs font-bold text-zinc-900 dark:text-white">{student.program}</p>
                        </div>
                        <div>
                          <p className="text-[8px] uppercase tracking-widest text-zinc-500 font-bold mb-1">Year Level</p>
                          <p className="text-xs font-bold text-zinc-900 dark:text-white">Year {student.yearLevel}</p>
                        </div>
                        <div>
                          <p className="text-[8px] uppercase tracking-widest text-zinc-500 font-bold mb-1">Validity</p>
                          <p className="text-xs font-bold text-zinc-900 dark:text-white">2026-2027</p>
                        </div>
                      </div>
                    </div>
                  </div>
                  <HologramOverlay deviceId={student.boundDeviceId} tone="light" />
                </div>

                {/* Back Face */}
                <div className="absolute inset-0 w-full h-full [backface-visibility:hidden] [transform:rotateY(180deg)] bg-id-paper dark:bg-id-paper-dark border-2 border-maroon dark:border-golden shadow-xl overflow-hidden flex flex-col rounded-none">
                  {/* Magnetic Stripe */}
                  <div className="bg-zinc-950 h-10 w-full mt-5"></div>
                  
                  {/* Content */}
                  <div className="flex-1 p-5 flex text-zinc-950 dark:text-zinc-50 gap-4 bg-id-paper dark:bg-id-paper-dark">
                    <div className="w-2/3 flex flex-col justify-between">
                      <div>
                        <p className="text-[10px] font-bold text-maroon dark:text-golden uppercase tracking-wider mb-1">Conditions of Use</p>
                        <p className="text-[8px] text-zinc-600 dark:text-zinc-400 leading-relaxed text-justify">
                          This ID card is non-transferable and must be presented upon entry to the university premises. The finder of this lost card is requested to surrender it to the Office of Student Affairs.
                        </p>
                      </div>
                      <div className="mt-auto">
                        <p className="text-[8px] uppercase tracking-widest text-zinc-500 font-bold mb-1">In case of emergency, contact:</p>
                        <div className="border-b border-zinc-300 dark:border-zinc-700 h-5 mt-0.5"></div>
                        <div className="border-b border-zinc-300 dark:border-zinc-700 h-5 mt-1"></div>
                      </div>
                    </div>

                    <div className="w-1/3 flex flex-col items-center justify-center border-l-2 border-dashed border-zinc-300 dark:border-zinc-700 pl-4">
                      <div className="w-full aspect-square bg-white border border-zinc-300 dark:border-zinc-700 flex items-center justify-center p-1.5 shadow-sm">
                        <div className="grid grid-cols-5 grid-rows-5 w-full h-full gap-[1px]" aria-hidden="true">
                          {Array.from({ length: 25 }).map((_, i) => (
                            <div key={i} className={`bg-zinc-950 ${(i * 17 + 5) % 3 === 0 ? 'opacity-100' : 'opacity-0'}`}></div>
                          ))}
                        </div>
                      </div>
                      <p className="text-[7px] font-mono mt-2 text-zinc-400 dark:text-zinc-500 text-center tracking-widest uppercase">SCAN TO VERIFY</p>
                    </div>
                  </div>
                  <HologramOverlay deviceId={student.boundDeviceId} tone="light" />
                </div>

              </div>
            </div>
            <p className="text-center text-xs text-zinc-500 font-bold uppercase tracking-widest mt-4 animate-pulse">Click card to flip</p>
          </div>

          {/* Delegated account governance */}
          {isTeacher ? (
            <div className="mb-6 flex flex-col items-center gap-3">
              <StudentGovernanceActions
                student={student}
                sectionId={sectionId || null}
                permissions={user.delegatedPermissions}
                onChanged={() => void refreshStudent()}
              />
            </div>
          ) : null}

          {/* Remove from Subject */}
          {isTeacher && (
            <div className="flex justify-center mb-8">
              <Button variant="outline" className="h-11 text-red-500 border-red-500 hover:bg-red-50 dark:hover:bg-red-950 md:h-10" disabled={isPending('remove')} onClick={() => void handleRemove()}>
                <UserX className="w-4 h-4 mr-2" /> Remove from Subject
              </Button>
            </div>
          )}

          {/* Attendance per Session */}
          <h2 className="text-lg font-bold text-zinc-800 dark:text-zinc-100 mb-1">Attendance per Session</h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-4">
            {isTeacher ? 'Tap a status badge to cycle between Present, Late, Incomplete, and Absent.' : 'Read-only attendance history.'}
          </p>

          {sortedSessions.length === 0 ? (
            <p className="text-center py-12 text-zinc-400 dark:text-zinc-600">No sessions created yet.</p>
          ) : (
            <div className="space-y-2">
              {pagedSessions.map((session) => {
                const record = getRecordForSession(session.id)
                const config = record ? statusConfig[record.status] : statusConfig.absent
                return (
                  <Card key={session.id} className="hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors">
                    <CardContent className="py-4 px-5 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                          {new Date(session.date).toLocaleDateString('en-PH', {
                            month: 'short', day: 'numeric', year: 'numeric',
                          })}
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                          {session.startTime} &ndash; {session.endTime}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <ImportedLabel importId={record?.importId} />
                        {record ? (
                          <button
                            onClick={() => { if (isTeacher) askToChange(session, record) }}
                            disabled={!isTeacher || isPending(`status:${record.id}`)}
                            className={`inline-flex min-h-11 items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-none md:min-h-0 ${isTeacher ? 'cursor-pointer transition-opacity hover:opacity-80' : 'cursor-default'} ${config.bg} ${config.text}`}
                          >
                            {config.label}
                            {isTeacher && <RefreshCw className="w-3 h-3" />}
                          </button>
                        ) : (
                          <button
                            onClick={() => { if (isTeacher) askToChange(session, undefined) }}
                            disabled={!isTeacher || isPending(`add:${session.id}`)}
                            className={`inline-flex min-h-11 items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-none bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 md:min-h-0 ${isTeacher ? 'cursor-pointer hover:opacity-80 transition-opacity' : 'cursor-default'}`}
                          >
                            No Record {isTeacher && <span className="text-lg leading-none">+</span>}
                          </button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}

          {/* Session Pagination */}
          {sessionPageCount > 1 && (
            <div className="flex flex-wrap items-center justify-center gap-2 mt-6">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSessionPage(Math.max(0, sessionPage - 1))}
                disabled={sessionPage === 0}
              >
                Prev
              </Button>
              {Array.from({ length: sessionPageCount }, (_, i) => (
                <Button
                  key={i}
                  variant={sessionPage === i ? 'default' : 'outline'}
                  size="sm"
                  className="min-w-[36px]"
                  onClick={() => setSessionPage(i)}
                >
                  {i + 1}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSessionPage(Math.min(sessionPageCount - 1, sessionPage + 1))}
                disabled={sessionPage === sessionPageCount - 1}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      </main>
      {editing ? (
        <StatusChangeDialog
          studentName={student?.fullName ?? 'This student'}
          context={`the class on ${editing.session.date}, ${editing.session.startTime}`}
          current={editing.record?.status ?? 'pending'}
          onClose={() => setEditing(null)}
          onConfirm={(status) => {
            const { session, record } = editing
            setEditing(null)
            void (record ? changeStatus(record, status) : addRecord(session, status))
          }}
        />
      ) : null}
    </div>
  )
}
