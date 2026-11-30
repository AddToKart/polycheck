'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, FileDown, FileUp, Loader2, Search, Key, RefreshCw, Ban, UserPlus, ChevronDown, ChevronUp, Crown, Camera, Shield, Clock, XCircle, CheckCircle, CalendarDays, ClipboardList } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import type { User, Section, Session, Student, SectionRole, SessionPermission } from '@polycheck/shared'
import { SESSION_PERMISSION_MAX_HOURS, SESSION_PERMISSION_MAX_SESSIONS, SESSION_PERMISSION_PRESET_HOURS } from '@polycheck/shared'
import { formatSectionHeading, formatDateTime, formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import type { FilterDefinition } from '@/lib/list-filters'
import { BulkImportDialog } from '@/components/import/BulkImportDialog'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { LoadingSpinner, ErrorDisplay } from '@/lib/hooks'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'
import { createSessionHref, sessionsListHref } from '@/lib/section-context'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { PhotoReportButton } from '@/components/proofs/PhotoReportButton'
import { AttendanceReportExport } from '@/components/faculty/AttendanceReportExport'
import { AdminSectionInspector } from '@/components/admin/AdminSectionInspector'

const PAGE_SIZE = 10
const SESSIONS_PAGE_SIZE = 6

/** F4 (WF-LD1): the official class record is generated server-side (pdfkit). */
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

function safeFileSegment(value: string): string {
  return value.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '')
}

export default function SectionDetailPage() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  const [user, setUser] = useState<User | null>(null)
  const [section, setSection] = useState<Section | null>(null)
  const [sessions, setSessions] = useState<Session[]>([])
  const [students, setStudents] = useState<(Student & { attendance: { present: number; late: number; absent: number } })[]>([])
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [sessionPage, setSessionPage] = useState(1)
  const [isEnrollOpen, setIsEnrollOpen] = useState(false)
  const [isImportOpen, setIsImportOpen] = useState(false)
  const importRequested = useSearchParams().get('importRoster') === '1'
  const importAutoOpened = useRef(false)
  const [enrollSearch, setEnrollSearch] = useState('')
  const [enrollSuccess, setEnrollSuccess] = useState('')

  const [sectionRoles, setSectionRoles] = useState<SectionRole[]>([])
  const [sessionPermissions, setSessionPermissions] = useState<SessionPermission[]>([])
  const [expiredPermissionIds, setExpiredPermissionIds] = useState<Set<string>>(new Set())

  // F4: the official class record export.
  const { addNotification } = useNotifications()
  const [classRecordLoading, setClassRecordLoading] = useState(false)
  const handleClassRecordExport = async () => {
    if (!id || classRecordLoading || !section) return
    setClassRecordLoading(true)
    try {
      const blob = await api.downloadAssistantFile(
        `/docs/class-record/${encodeURIComponent(id)}?format=pdf`,
      )
      const filenameSegments = [subjectCode, section.section, section.semester]
        .map(safeFileSegment)
        .filter(Boolean)
      triggerBrowserDownload(
        blob,
        filenameSegments.length > 0
          ? `Class-Record-${filenameSegments.join('-')}.pdf`
          : 'Class-Record.pdf',
      )
      addNotification(
        'success',
        'Class record downloaded',
        'The official class record PDF has been saved.',
      )
    } catch (error) {
      addNotification(
        'error',
        'Download failed',
        error instanceof Error ? error.message : 'Unable to download the class record.',
      )
    } finally {
      setClassRecordLoading(false)
    }
  }

  const applyPermissions = (permissions: SessionPermission[]) => {
    const now = Date.now()
    setSessionPermissions(permissions)
    setExpiredPermissionIds(
      new Set(permissions.filter((permission) => new Date(permission.expiresAt).getTime() <= now).map((permission) => permission.studentId)),
    )
  }
  const [presidentSelectOpen, setPresidentSelectOpen] = useState(false)
  const [permissionLength, setPermissionLength] = useState<'8' | '24' | 'custom'>('24')
  const [customHours, setCustomHours] = useState('')
  const [sessionCount, setSessionCount] = useState('1')
  const [permissionError, setPermissionError] = useState('')
  const [qacSelectOpen, setQacSelectOpen] = useState(false)
  const [allStudents, setAllStudents] = useState<Student[]>([])
  const [subjectName, setSubjectName] = useState('')
  const [subjectCode, setSubjectCode] = useState('')

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const { run, isPending } = useRunMutation()

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(cu)
    if (cu.role === 'teacher') {
      void api.getStudents().then(setAllStudents).catch((error: unknown) => {
        addNotification('error', 'Could not load students', describeMutationError(error))
      })
    }
  }, [router, addNotification])

  useEffect(() => {
    let active = true
    const init = async () => {
      const cu = api.getCurrentUser()
      if (!id) return
      setLoading(true)
      setLoadError(null)
      try {
        const sec = await api.getSection(id)
        if (!sec) { router.push('/faculty/subjects'); return }
        if (sec.subjectArchivedAt) {
          router.replace(`/faculty/subjects/${sec.subjectId}`)
          return
        }
        if (cu && cu.role === 'teacher' && sec.teacherId !== cu.id) {
          router.push('/faculty')
          return
        }
        if (!active) return
        setSection(sec)
        const [sectionStudents, sectionSessions] = await Promise.all([
          api.getSectionStudents(id),
          api.getSectionSessions(id),
        ])
        if (!active) return
        setStudents(sectionStudents)
        setSessions(sectionSessions)
        if (cu?.role === 'teacher') {
          const [roles, permissions] = await Promise.all([
            api.getSectionRoles(id),
            api.getActiveSessionPermissions(id),
          ])
          if (!active) return
          setSectionRoles(roles)
          applyPermissions(permissions)
        }
        const subj = await api.getSubject(sec.subjectId)
        if (!active) return
        setSubjectName(subj?.name ?? '')
        setSubjectCode(subj?.code ?? '')
      } catch (error) {
        if (active) {
          setLoadError(describeMutationError(error, 'Unable to load this section.'))
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void init()
    return () => {
      active = false
    }
  }, [id, router, reloadKey])

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  const [standingFilter, setStandingFilter] = useState('')
  const [officerFilter, setOfficerFilter] = useState('')
  const [accountFilter, setAccountFilter] = useState('')
  const [standings, setStandings] = useState<Map<string, string>>(new Map())

  // The same standing the At-Risk page shows. Without it the other filters still work.
  useEffect(() => {
    if (!id) return
    let active = true
    Promise.resolve()
      .then(() => api.getAtRiskPage({ sectionId: id, pageSize: 100 }))
      .then((result) => active && setStandings(new Map(result.items.map((row) => [row.studentId, row.status]))))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [id, reloadKey])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return students.filter((s) => {
      if (q && !s.fullName.toLowerCase().includes(q) && !s.studentId.toLowerCase().includes(q)) return false
      if (standingFilter && standings.get(s.id) !== standingFilter) return false
      if (officerFilter) {
        const roles = sectionRoles.filter((role) => role.studentId === s.id).map((role) => role.role)
        if (officerFilter === 'officer' ? roles.length === 0 : !roles.includes(officerFilter as SectionRole['role'])) return false
      }
      if (accountFilter) {
        const account = s.activationPending ? 'invited' : s.isActive === false ? 'disabled' : 'active'
        if (account !== accountFilter) return false
      }
      return true
    })
  }, [students, search, standingFilter, standings, officerFilter, sectionRoles, accountFilter])

  const rosterFilters: FilterDefinition[] = [
    ...(standings.size > 0
      ? [
          {
            kind: 'select' as const,
            id: 'roster-standing',
            label: 'Standing',
            main: true,
            value: standingFilter,
            allLabel: 'Any standing',
            options: [
              { value: 'below_threshold', label: 'Below the required rate' },
              { value: 'at_risk', label: 'At risk' },
              { value: 'on_track', label: 'On track' },
              { value: 'insufficient_data', label: 'Not enough data' },
            ],
            onChange: setStandingFilter,
          },
        ]
      : []),
    ...(sectionRoles.length > 0
      ? [
          {
            kind: 'select' as const,
            id: 'roster-officer',
            label: 'Officer role',
            main: true,
            value: officerFilter,
            allLabel: 'Anyone',
            options: [
              { value: 'officer', label: 'Any officer' },
              { value: 'president', label: 'President' },
              { value: 'qac', label: 'QA Coordinator' },
            ],
            onChange: setOfficerFilter,
          },
        ]
      : []),
    {
      kind: 'select',
      id: 'roster-account',
      label: 'Account',
      main: true,
      value: accountFilter,
      allLabel: 'Any account',
      options: [
        { value: 'active', label: 'Active' },
        { value: 'invited', label: 'Invited, not yet activated' },
        { value: 'disabled', label: 'Disabled' },
      ],
      onChange: setAccountFilter,
    },
  ]
  const clearRosterFilters = () => {
    setSearch('')
    setStandingFilter('')
    setOfficerFilter('')
    setAccountFilter('')
  }

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  useEffect(() => { setPage(0) }, [search, standingFilter, officerFilter, accountFilter])

  // Arriving from "Create Section → Import the class list next": open the roster import once.
  useEffect(() => {
    if (!importRequested || importAutoOpened.current || !section || user?.role !== 'teacher') return
    importAutoOpened.current = true
    setIsEnrollOpen(true)
    setIsImportOpen(true)
  }, [importRequested, section, user])

  const sortedSessions = useMemo(
    () => [...sessions].sort((a, b) => b.date.localeCompare(a.date)),
    [sessions]
  )
  const totalSessionPages = Math.max(1, Math.ceil(sortedSessions.length / SESSIONS_PAGE_SIZE))
  const safeSessionPage = Math.min(sessionPage, totalSessionPages)
  const pagedSectionSessions = useMemo(
    () => sortedSessions.slice((safeSessionPage - 1) * SESSIONS_PAGE_SIZE, safeSessionPage * SESSIONS_PAGE_SIZE),
    [sortedSessions, safeSessionPage]
  )

  const enrolledIds = useMemo(() => new Set(students.map((s) => s.id)), [students])
  const enrollCandidates = useMemo(() => {
    if (!enrollSearch.trim()) return []
    const q = enrollSearch.toLowerCase()
    return allStudents.filter(
      (s) => !enrolledIds.has(s.id) && (s.fullName.toLowerCase().includes(q) || s.studentId.toLowerCase().includes(q))
    )
  }, [allStudents, enrollSearch, enrolledIds])

  const handleEnrollStudent = async (targetStudentId: string, targetStudentName: string) => {
    await run(
      `enroll:${targetStudentId}`,
      async () => {
        const enrolled = await api.enrollStudent({ sectionId: id!, studentId: targetStudentId, studentName: targetStudentName })
        if (!enrolled) throw new Error(`${targetStudentName} could not be enrolled.`)
        setEnrollSuccess(targetStudentName)
        setStudents(await api.getSectionStudents(id!))
        const sec = await api.getSection(id!)
        if (sec) setSection({ ...sec })
        setTimeout(() => setEnrollSuccess(''), 3000)
      },
      { errorTitle: 'Enrollment failed' },
    )
  }

  const officerName = (studentId: string) =>
    students.find((item) => item.id === studentId)?.fullName ?? 'this student'

  const handleResetCode = async () => {
    if (!id) return
    if (!window.confirm('Reset the enrollment code? The current code stops working immediately. Students already enrolled stay enrolled.')) return
    await run(
      'code:reset',
      async () => {
        const { enrollmentCode } = await api.resetEnrollmentCode(id)
        const sec = await api.getSection(id)
        if (sec) setSection({ ...sec })
        window.alert(`New enrollment code: ${enrollmentCode}`)
      },
      { errorTitle: 'Could not reset the enrollment code' },
    )
  }

  const handleDisableCode = async () => {
    if (!id) return
    if (!window.confirm('Students will no longer be able to enroll using this code. Continue?')) return
    await run(
      'code:disable',
      async () => {
        await api.disableEnrollmentCode(id)
        const sec = await api.getSection(id)
        if (sec) setSection({ ...sec })
      },
      { errorTitle: 'Could not disable the enrollment code' },
    )
  }

  const handleGrantPermission = async (studentId: string) => {
    if (!id) return
    const hours = Number(permissionLength === 'custom' ? customHours : permissionLength)
    if (!Number.isInteger(hours) || hours < 1 || hours > SESSION_PERMISSION_MAX_HOURS) {
      setPermissionError(`Enter a whole number of hours from 1 to ${SESSION_PERMISSION_MAX_HOURS}.`)
      return
    }
    const sessions = Number(sessionCount)
    if (!Number.isInteger(sessions) || sessions < 1 || sessions > SESSION_PERMISSION_MAX_SESSIONS) {
      setPermissionError(`Enter a number of sessions from 1 to ${SESSION_PERMISSION_MAX_SESSIONS}.`)
      return
    }
    setPermissionError('')
    await run(
      'president:grant',
      async () => {
        await api.grantSessionPermission(id, studentId, hours, sessions)
        applyPermissions(await api.getActiveSessionPermissions(id))
      },
      { errorTitle: 'Could not grant the permission' },
    )
  }

  const handleRevokePermission = async (studentId: string) => {
    if (!id) return
    if (!window.confirm(`Revoke ${officerName(studentId)}'s permission? They can no longer create sessions, or start the ones they created.`)) return
    await run(
      'president:revoke',
      async () => {
        await api.revokeSessionPermission(id, studentId)
        applyPermissions(await api.getActiveSessionPermissions(id))
      },
      { errorTitle: 'Could not revoke the permission' },
    )
  }

  const handleAssignPresident = async (studentId: string) => {
    if (!id) return
    await run(
      'president:assign',
      async () => {
        await api.assignSectionRole(id, studentId, 'president')
        setSectionRoles(await api.getSectionRoles(id))
        setPresidentSelectOpen(false)
      },
      { errorTitle: 'Could not assign the president' },
    )
  }

  const handleRemovePresident = async (studentId: string) => {
    if (!id) return
    if (!window.confirm(`Remove ${officerName(studentId)} as class president? Their session permission ends too.`)) return
    await run(
      'president:remove',
      async () => {
        await api.removeSectionRole(id, studentId, 'president')
        setSectionRoles(await api.getSectionRoles(id))
      },
      { errorTitle: 'Could not remove the president' },
    )
  }

  const handleAssignQac = async (studentId: string) => {
    if (!id) return
    await run(
      `qac:assign:${studentId}`,
      async () => {
        await api.assignSectionRole(id, studentId, 'qac')
        setSectionRoles(await api.getSectionRoles(id))
        setQacSelectOpen(false)
      },
      { errorTitle: 'Could not assign the QAC' },
    )
  }

  const handleRemoveQac = async (studentId: string) => {
    if (!id) return
    if (!window.confirm(`Remove ${officerName(studentId)} as QAC? They can no longer add or compile class photos.`)) return
    await run(
      `qac:remove:${studentId}`,
      async () => {
        await api.removeSectionRole(id, studentId, 'qac')
        setSectionRoles(await api.getSectionRoles(id))
      },
      { errorTitle: 'Could not remove the QAC' },
    )
  }

  if (user?.role === 'super_admin') {
    // The super admin's console gets the descriptive read-only inspector,
    // not the professor's management page.
    return <AdminSectionInspector user={user} sectionId={id} />
  }

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-brand-black">
      <LoadingSpinner size="lg" />
    </div>
  )
  if (loadError) return (
    <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-brand-black p-6">
      <Card className="w-full max-w-md">
        <CardContent className="p-8">
          <ErrorDisplay message={loadError} onRetry={() => setReloadKey((key) => key + 1)} />
        </CardContent>
      </Card>
    </div>
  )
  if (!user || !section) return null

  const totalPresent = students.reduce((sum, s) => sum + s.attendance.present, 0)
  const totalLate = students.reduce((sum, s) => sum + s.attendance.late, 0)
  const totalAbsent = students.reduce((sum, s) => sum + s.attendance.absent, 0)

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref={`/faculty/subjects/${section.subjectId}`} backLabel="Back to Subject" />

      <main className="flex-1 overflow-y-auto">
        <div className="p-8 max-w-6xl mx-auto">
          {/* Header */}
          <div className="flex flex-wrap items-center gap-4 mb-8">
            <Link href={`/faculty/subjects/${section.subjectId}`} className="text-maroon dark:text-golden hover:underline text-sm flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Subject
            </Link>
            <div className="min-w-0">
              <h1 className="text-2xl font-heading font-bold text-maroon-dark dark:text-white">{subjectName}</h1>
              <p className="text-sm text-zinc-500 dark:text-zinc-400">{subjectCode} &middot; {formatSectionHeading(section)}</p>
            </div>
          </div>

          {/* Section Info */}
          <Card className="mb-6 border-t-4 border-t-maroon dark:border-t-golden">
            <CardContent className="pt-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Room</p>
                  <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">{section.room}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Semester</p>
                  <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">{section.semester}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Enrolled</p>
                  <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">{section.studentCount} students</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-1">Schedule</p>
                  <div className="flex flex-wrap gap-1">
                    {section.schedule.map((sd, i) => (
                      <span key={i} className="text-xs bg-zinc-100 dark:bg-zinc-800 text-maroon dark:text-golden px-2 py-0.5 border border-zinc-300/80 dark:border-zinc-700">
                        {sd.day} {formatTimeRange(sd.startTime, sd.endTime)}{sd.room ? ` (${sd.room})` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {user.role === 'teacher' && <>
          {/* Enrollment Code */}
          <Card className="mb-6 border-t-4 border-t-maroon dark:border-t-golden">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100 text-base">
                <Key className="w-4 h-4 text-maroon dark:text-golden" />
                Enrollment Code
              </CardTitle>
            </CardHeader>
            <CardContent>
              {section.enrollmentCode ? (
                <div className="flex flex-wrap items-center gap-4 mb-3">
                  <span className="break-all text-2xl font-mono font-bold text-maroon dark:text-golden tracking-wider">{section.enrollmentCode}</span>
                  {(() => {
                    if (!section.enrollmentCodeExpiry) return null
                    const expiry = new Date(section.enrollmentCodeExpiry)
                    const now = new Date()
                    const daysLeft = Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
                    if (daysLeft < 0) {
                      return <span className="text-xs font-bold uppercase tracking-wider px-2 py-1 bg-red-100 dark:bg-red-950 text-red-600 dark:text-red-400 border border-red-300 dark:border-red-800">Expired</span>
                    } else if (daysLeft <= 3) {
                      return (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-xs font-bold uppercase tracking-wider px-2 py-1 bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-300 dark:border-amber-700">
                            Expires in {daysLeft}d
                          </span>
                        </div>
                      )
                    } else {
                      return <span className="text-xs text-zinc-500 dark:text-zinc-400">Expires: {formatDateTime(expiry)}</span>
                    }
                  })()}
                </div>
              ) : (
                <p className="text-sm text-zinc-400 italic mb-3">Enrollment code is disabled</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="default" size="sm" disabled={isPending('code:reset')} onClick={() => void handleResetCode()}>
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Reset
                </Button>
                <Button variant="outline" size="sm" className="text-red-500 border-red-500 hover:bg-red-50 dark:hover:bg-red-950" disabled={isPending('code:disable')} onClick={() => void handleDisableCode()}>
                  <Ban className="w-3.5 h-3.5 mr-1.5" /> Disable
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Enroll Student */}
          <Card className="mb-6 border-t-4 border-t-maroon dark:border-t-golden">
            <CardHeader className="cursor-pointer" onClick={() => setIsEnrollOpen(!isEnrollOpen)}>
              <CardTitle className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100 text-base">
                <UserPlus className="w-4 h-4 text-maroon dark:text-golden" />
                Enroll Student
                <span className="ml-auto">
                  {isEnrollOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </CardTitle>
            </CardHeader>
            {isEnrollOpen && (
              <CardContent>
                {user?.role === 'teacher' ? (
                  <div className="mb-3 flex flex-wrap justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setIsImportOpen(true)}>
                      <FileUp className="w-3.5 h-3.5 mr-1.5" /> Import from master list
                    </Button>
                  </div>
                ) : null}
                {enrollSuccess && (
                  <div className="border border-green-300 bg-green-50 dark:bg-green-950/30 dark:border-green-800 p-3 mb-4 text-xs text-green-700 dark:text-green-300 font-medium">
                    Enrolled {enrollSuccess} successfully!
                  </div>
                )}
                <div className="relative mb-3">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                  <Input
                    className="pl-9"
                    value={enrollSearch}
                    onChange={(e) => setEnrollSearch(e.target.value)}
                    placeholder="Search students by name or ID..."
                  />
                </div>
                {enrollCandidates.length === 0 ? (
                  enrollSearch.trim() ? (
                    <p className="text-sm text-zinc-400 text-center py-4">No matching students found.</p>
                  ) : (
                    <p className="text-sm text-zinc-400 text-center py-4">Type a name or ID to search for students.</p>
                  )
                ) : (
                  <div className="space-y-1 max-h-[300px] overflow-y-auto">
                    {enrollCandidates.slice(0, 10).map((s) => {
                      const isAlreadyEnrolled = enrolledIds.has(s.id)
                      return (
                        <div key={s.id} className="flex flex-col gap-3 p-3 bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-9 h-9 bg-maroon dark:bg-golden flex items-center justify-center shrink-0">
                              <span className="text-xs font-bold text-white dark:text-maroon-dark">
                                {s.fullName.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
                              </span>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200 truncate">{s.fullName}</p>
                              <p className="text-xs text-zinc-500">{s.studentId} &middot; {s.program}</p>
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant={isAlreadyEnrolled ? 'outline' : 'default'}
                            disabled={isAlreadyEnrolled || isPending(`enroll:${s.id}`)}
                            className="shrink-0 min-h-11 sm:ml-2 md:min-h-0"
                            onClick={() => void handleEnrollStudent(s.id, s.fullName)}
                          >
                            {isAlreadyEnrolled ? 'Enrolled' : 'Enroll'}
                          </Button>
                        </div>
                      )
                    })}
                    {enrollCandidates.length > 10 && (
                      <p className="text-xs text-zinc-400 text-center py-2">
                        {enrollCandidates.length - 10} more student{enrollCandidates.length - 10 !== 1 ? 's' : ''} found. Refine your search.
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            )}
          </Card>

          <BulkImportDialog
            open={isImportOpen}
            onOpenChange={setIsImportOpen}
            mode="enrollments"
            sectionId={id}
            onCompleted={() => {
              void api.getSectionStudents(id!).then(setStudents).catch((error: unknown) => {
                addNotification('error', 'Could not refresh students', describeMutationError(error))
              })
            }}
          />

          {/* Section Roles */}
          <Card className="mb-6 border-t-4 border-t-maroon dark:border-t-golden">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100 text-base">
                <Shield className="w-4 h-4 text-maroon dark:text-golden" />
                Section Roles
              </CardTitle>
            </CardHeader>
            <CardContent>
              {/* President */}
              <div className="mb-5 pb-5 border-b border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-2">
                  <Crown className="w-4 h-4 text-maroon dark:text-golden" />
                  <span className="text-sm font-bold text-zinc-700 dark:text-zinc-300">President</span>
                </div>
                {(() => {
                  const pres = sectionRoles.find((r) => r.role === 'president')
                  if (pres) {
                    const perm = sessionPermissions.find((p) => p.studentId === pres.studentId)
                    const isExpired = perm ? expiredPermissionIds.has(perm.studentId) : true
                    const isLive = Boolean(perm) && !isExpired
                    // A new permission can be given when none is running or all its sessions are used.
                    const canGrant = !isLive || (perm ? perm.sessionsUsed >= perm.sessionLimit : true)
                    return (
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-3 bg-zinc-50 dark:bg-zinc-900 p-3 border border-zinc-200 dark:border-zinc-800">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="w-8 h-8 bg-maroon dark:bg-golden flex items-center justify-center">
                            <span className="text-xs font-bold text-white dark:text-maroon-dark">
                              {pres.studentName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{pres.studentName}</p>
                            <p className="text-xs text-maroon dark:text-golden font-medium">
                              {perm && !isExpired ? (
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3 shrink-0" /> {perm.sessionsUsed} of {perm.sessionLimit} session
                                  {perm.sessionLimit === 1 ? '' : 's'} used · until {formatDateTime(perm.expiresAt)}
                                </span>
                              ) : (
                                <span className="text-zinc-400">No active permission</span>
                              )}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {isLive ? (
                            <Button variant="outline" size="sm" className="min-h-11 text-red-500 border-red-500 text-xs md:min-h-0" disabled={isPending('president:revoke')} onClick={() => handleRevokePermission(pres.studentId)}>
                              <XCircle className="w-3 h-3 mr-1" /> Revoke
                            </Button>
                          ) : null}
                          {canGrant ? (
                            <>
                              <label className="flex items-center gap-1 text-xs text-zinc-500">
                                Sessions
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={1}
                                  max={SESSION_PERMISSION_MAX_SESSIONS}
                                  aria-label="Number of sessions allowed"
                                  value={sessionCount}
                                  onChange={(event) => setSessionCount(event.target.value)}
                                  className="h-11 w-16 border border-zinc-300 bg-white px-2 text-base sm:text-xs md:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                                />
                              </label>
                              <select
                                aria-label="How long the permission lasts"
                                value={permissionLength}
                                onChange={(event) => setPermissionLength(event.target.value as '8' | '24' | 'custom')}
                                className="h-11 border border-zinc-300 bg-white px-2 text-base sm:text-xs md:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                              >
                                {SESSION_PERMISSION_PRESET_HOURS.map((hours) => (
                                  <option key={hours} value={String(hours)}>
                                    {hours} hours
                                  </option>
                                ))}
                                <option value="custom">Custom</option>
                              </select>
                              {permissionLength === 'custom' ? (
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={1}
                                  max={SESSION_PERMISSION_MAX_HOURS}
                                  aria-label="Custom number of hours"
                                  placeholder="Hours"
                                  value={customHours}
                                  onChange={(event) => setCustomHours(event.target.value)}
                                  className="h-11 w-24 border border-zinc-300 bg-white px-2 text-base sm:text-xs md:h-9 dark:border-zinc-700 dark:bg-zinc-900"
                                />
                              ) : null}
                              <Button variant="default" size="sm" className="min-h-11 text-xs md:min-h-0" disabled={isPending('president:grant')} onClick={() => handleGrantPermission(pres.studentId)}>
                                <CheckCircle className="w-3 h-3 mr-1" /> Give permission
                              </Button>
                            </>
                          ) : null}
                          <Button variant="outline" size="sm" className="min-h-11 text-xs text-red-400 border-red-300 md:min-h-0" disabled={isPending('president:remove')} onClick={() => handleRemovePresident(pres.studentId)}>Remove</Button>
                        </div>
                      </div>
                    )
                  }
                  return (
                    <div>
                      <p className="text-sm text-zinc-400 mb-2">No president assigned</p>
                      <div className="relative">
                        <Button variant="outline" size="sm" onClick={() => setPresidentSelectOpen(!presidentSelectOpen)}>
                          <Crown className="w-3 h-3 mr-1" /> Assign President
                        </Button>
                        {presidentSelectOpen && (
                          <div className="absolute top-full left-0 mt-1 w-72 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-lg z-10 max-h-48 overflow-y-auto">
                            {students.filter(s => !sectionRoles.find(r => r.studentId === s.id && r.role === 'president')).map((s) => (
                              <button key={s.id} disabled={isPending('president:assign')} className="w-full text-left px-3 py-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-sm flex items-center gap-2 disabled:opacity-60" onClick={() => handleAssignPresident(s.id)}>
                                <span className="text-xs font-bold text-zinc-500">{s.studentId}</span>
                                <span className="font-medium text-zinc-800 dark:text-zinc-200">{s.fullName}</span>
                              </button>
                            ))}
                            {students.filter(s => !sectionRoles.find(r => r.studentId === s.id && r.role === 'president')).length === 0 && (
                              <p className="px-3 py-2 text-xs text-zinc-400">All students are already assigned</p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })()}
              </div>

              {permissionError ? (
                <p role="alert" className="-mt-3 mb-4 text-xs text-red-600 dark:text-red-400">{permissionError}</p>
              ) : null}
              <p className="-mt-3 mb-5 text-xs text-zinc-500 dark:text-zinc-400">
                The president can create the number of sessions you allow, and start and end only those, until the time
                runs out. Revoking also stops them ending a session they started.
              </p>

              {/* QAC */}
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Camera className="w-4 h-4 text-maroon dark:text-golden" />
                  <span className="text-sm font-bold text-zinc-700 dark:text-zinc-300">Quality Assurance Coordinator</span>
                  <span className="text-xs text-zinc-400">(multiple allowed)</span>
                </div>
                {(() => {
                  const qacs = sectionRoles.filter((r) => r.role === 'qac')
                  return (
                    <>
                      {qacs.length > 0 ? (
                        <div className="flex flex-wrap gap-2 mb-3">
                          {qacs.map((qac) => (
                            <div key={qac.id} className="flex max-w-full items-center gap-2 bg-zinc-50 dark:bg-zinc-900 px-3 py-1.5 border border-zinc-200 dark:border-zinc-800">
                              <span className="min-w-0 break-words text-sm font-medium text-zinc-800 dark:text-zinc-200">{qac.studentName}</span>
                              <button className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center text-red-400 hover:text-red-600 md:min-h-0 md:min-w-0" disabled={isPending(`qac:remove:${qac.studentId}`)} onClick={() => handleRemoveQac(qac.studentId)}>
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-zinc-400 mb-2">No QAC assigned</p>
                      )}
                      <div className="relative">
                        <Button variant="outline" size="sm" onClick={() => setQacSelectOpen(!qacSelectOpen)}>
                          <Camera className="w-3 h-3 mr-1" /> Assign QAC
                        </Button>
                        {qacSelectOpen && (
                          <div className="absolute top-full left-0 mt-1 w-72 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-lg z-10 max-h-48 overflow-y-auto">
                            {students.filter(s => !sectionRoles.find(r => r.studentId === s.id && r.role === 'qac')).map((s) => (
                              <button key={s.id} disabled={isPending(`qac:assign:${s.id}`)} className="w-full text-left px-3 py-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-sm flex items-center gap-2 disabled:opacity-60" onClick={() => handleAssignQac(s.id)}>
                                <span className="text-xs font-bold text-zinc-500">{s.studentId}</span>
                                <span className="font-medium text-zinc-800 dark:text-zinc-200">{s.fullName}</span>
                              </button>
                            ))}
                            {students.filter(s => !sectionRoles.find(r => r.studentId === s.id && r.role === 'qac')).length === 0 && (
                              <p className="px-3 py-2 text-xs text-zinc-400">All students are already assigned</p>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )
                })()}
              </div>
            </CardContent>
          </Card>
          </>}

          <Card className="mb-6 border-t-4 border-t-maroon dark:border-t-golden">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
              <CardTitle className="flex items-center gap-2 text-base text-zinc-800 dark:text-zinc-100">
                <CalendarDays className="h-5 w-5 text-maroon dark:text-golden" />
                Section Sessions
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <AttendanceReportExport sectionId={id} label={formatSectionHeading(section)} />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleClassRecordExport()}
                  disabled={classRecordLoading}
                >
                  {classRecordLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <FileDown className="w-3.5 h-3.5" />
                  )}
                  Class record
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/faculty/sections/${id}/monitoring-form`}>
                    <ClipboardList className="w-3.5 h-3.5" /> Monthly monitoring form
                  </Link>
                </Button>
                {user.role === 'teacher' && (
                  <Button variant="outline" size="sm" asChild>
                    <Link href={`/faculty/sections/${id}/import-attendance`}>
                      <FileUp className="w-3.5 h-3.5" /> Import attendance
                    </Link>
                  </Button>
                )}
                <PhotoReportButton
                  scope={{ sectionId: id }}
                  label={section.section}
                  text="Class photos"
                  chooseDates
                />
                <Button variant="outline" size="sm" asChild>
                  <Link href={sessionsListHref(id)}>All sessions</Link>
                </Button>
                {user.role === 'teacher' && (
                  <Button size="sm" asChild>
                    <Link href={createSessionHref(id)}>Create Session</Link>
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {sessions.length === 0 ? (
                <p className="py-6 text-center text-sm text-zinc-400">No sessions have been created for this section.</p>
              ) : (
                <div className="divide-y divide-zinc-200 border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                  {pagedSectionSessions.map((session) => (
                    <Link
                      key={session.id}
                      href={`/faculty/sessions/${session.id}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">
                          {formatDisplayDate(session.date)}
                        </p>
                        <p className="mt-1 text-xs text-zinc-500">
                          {formatTimeRange(session.startTime, session.endTime)}{session.room ? ` · ${session.room}` : ''}
                        </p>
                      </div>
                      <Badge variant={session.isActive ? 'active' : 'inactive'}>
                        {session.isActive ? 'Active' : 'Completed'}
                      </Badge>
                    </Link>
                  ))}
                </div>
              )}
              {sessions.length > 0 && (
                <PaginationBar
                  page={safeSessionPage}
                  totalPages={totalSessionPages}
                  totalItems={sortedSessions.length}
                  pageSize={SESSIONS_PAGE_SIZE}
                  itemName="sessions"
                  onPageChange={setSessionPage}
                  showNumbers
                />
              )}
            </CardContent>
          </Card>

          {/* Attendance Overview */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <Card className="border-t-4 border-t-golden">
              <CardContent className="py-6 text-center">
                <p className="text-3xl font-bold text-present">{totalPresent}</p>
                <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mt-1">Present</p>
              </CardContent>
            </Card>
            <Card className="border-t-4 border-t-maroon">
              <CardContent className="py-6 text-center">
                <p className="text-3xl font-bold text-maroon">{totalLate}</p>
                <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mt-1">Late</p>
              </CardContent>
            </Card>
            <Card className="border-t-4 border-t-maroon-dark">
              <CardContent className="py-6 text-center">
                <p className="text-3xl font-bold text-maroon-dark">{totalAbsent}</p>
                <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mt-1">Absent</p>
              </CardContent>
            </Card>
          </div>

          <FilterToolbar
            className="mb-4"
            label="Student filters"
            search={{ id: 'roster-search', value: search, onChange: setSearch, placeholder: 'Search students...' }}
            filters={rosterFilters}
            onClearAll={clearRosterFilters}
          />

          <p className="text-sm font-semibold text-foreground mb-3" role="status">
            {filtered.length === students.length
              ? `${students.length} student${students.length !== 1 ? 's' : ''}`
              : `${filtered.length} of ${students.length} students`}
          </p>

          {/* Student List */}
          {paged.length === 0 ? (
            <p className="text-center py-12 text-zinc-400 dark:text-zinc-600">No students found.</p>
          ) : (
            <div className="space-y-2">
              {paged.map((student) => {
                const total = student.attendance.present + student.attendance.late + student.attendance.absent
                const rate = total > 0 ? Math.round((student.attendance.present / total) * 100) : 0
                return (
                  <Link
                    key={student.id}
                    href={`/faculty/students/${student.id}?sectionId=${id}`}
                    className="block bg-white dark:bg-zinc-900 border border-zinc-300/80 dark:border-zinc-800 hover:border-maroon/30 dark:hover:border-golden/30 transition-colors shadow-[0_2px_8px_rgba(123,17,19,0.02)] hover:shadow-md"
                  >
                    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-4">
                      <div className="w-10 h-10 bg-maroon dark:bg-golden flex items-center justify-center shrink-0">
                        <span className="text-xs font-bold text-white dark:text-maroon-dark">
                          {student.fullName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200 truncate">{student.fullName}</p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">{student.studentId}</p>
                        <p className="text-xs text-zinc-400 dark:text-zinc-500">{student.program}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
                        <div className="flex flex-wrap gap-1">
                          <Badge variant="outline" className="bg-amber-50 dark:bg-amber-950 text-amber-600 border-amber-200 dark:border-amber-800">
                            P {student.attendance.present}
                          </Badge>
                          <Badge variant="outline" className="bg-red-50 dark:bg-red-950 text-red-700 border-red-200 dark:border-red-800">
                            L {student.attendance.late}
                          </Badge>
                          <Badge variant="outline" className="bg-zinc-100 dark:bg-zinc-800 text-zinc-600 border-zinc-200 dark:border-zinc-700">
                            A {student.attendance.absent}
                          </Badge>
                        </div>
                        {total > 0 && (
                          <div className="w-24">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 bg-zinc-200 dark:bg-zinc-700 rounded-full overflow-hidden">
                                <div className="h-full bg-golden rounded-full" style={{ width: `${rate}%` }} />
                              </div>
                              <span className="text-xs text-zinc-500 dark:text-zinc-400 w-8 text-right">{rate}%</span>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </Link>
                )
              })}
            </div>
          )}

          {/* Pagination */}
          {pageCount > 1 && (
            <div className="flex flex-wrap items-center justify-center gap-2 mt-6">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage(Math.max(0, page - 1))}
                disabled={page === 0}
              >
                Prev
              </Button>
              {Array.from({ length: pageCount }, (_, i) => (
                <Button
                  key={i}
                  variant={page === i ? 'default' : 'outline'}
                  size="sm"
                  className="min-w-[36px]"
                  onClick={() => setPage(i)}
                >
                  {i + 1}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage(Math.min(pageCount - 1, page + 1))}
                disabled={page === pageCount - 1}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
