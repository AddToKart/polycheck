'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { AlertTriangle, Copy, FileUp, Maximize, Search, RefreshCw, Ban, Send, Crown, Camera, Clock, XCircle, CheckCircle, CalendarDays, ChevronRight, Percent, Plus, Users } from 'lucide-react'
import { api, ApiHttpError, requestUserLogout } from '@/lib/api-client'
import type { User, Section, Session, Student, SectionRole, SessionPermission } from '@polycheck/shared'
import { formatCampusDate, SESSION_PERMISSION_MAX_HOURS, SESSION_PERMISSION_MAX_SESSIONS, SESSION_PERMISSION_PRESET_HOURS } from '@polycheck/shared'
import { formatSectionHeading, formatDateTime, formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
import { enrollmentShareText, shareEnrollment } from '@/lib/share-enrollment'
import { EnrollmentCodeFullscreen } from '@/components/sections/EnrollmentCodeFullscreen'
import { Sidebar } from '@/components/layout/sidebar'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import type { FilterDefinition } from '@/lib/list-filters'
import { BulkImportDialog } from '@/components/import/BulkImportDialog'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorDisplay } from '@/lib/hooks'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'
import { createSessionHref, sessionsListHref } from '@/lib/section-context'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { AdminSectionInspector } from '@/components/admin/AdminSectionInspector'
import { PageHeader, StatusTabs, SummaryStrip } from '@/components/list/ListParts'
import { Panel } from '@/components/layout/Panel'
import { SectionDocuments } from '@/components/documents/SectionDocuments'
import { SessionStatusPill } from '@/components/sessions/SessionStatusPill'
import { DateTile, EmptyState, Monogram, RateMeter } from '@/components/visual/visual'
import { signedInAs, isStaff } from '@/lib/signed-in'
import { useRemembered } from '@/lib/remembered'
import { ENROLL_SEARCH_MIN, useEnrollCandidates } from '@/lib/hooks/use-enroll-candidates'
import { PageLoading } from '@/components/layout/PageLoading'

const PAGE_SIZE = 15
const SESSIONS_PAGE_SIZE = 10

type SectionTab = 'meetings' | 'students' | 'documents' | 'officers'
const SECTION_TABS: Array<{ value: SectionTab; label: string }> = [
  { value: 'meetings', label: 'Class meetings' },
  { value: 'students', label: 'Students' },
  { value: 'documents', label: 'Documents & reports' },
  { value: 'officers', label: 'Class officers' },
]

export default function SectionDetailPage() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  const [user, setUser] = useState<User | null>(signedInAs<User>(isStaff))
  const [section, setSection] = useRemembered<Section | null>(`section:${id}`, null)
  const [sessions, setSessions] = useRemembered<Session[]>(`section:${id}:meetings`, [])
  const [students, setStudents, rosterKnown] = useRemembered<(Student & { attendance: { present: number; late: number; absent: number } })[]>(
    `section:${id}:roster`,
    [],
  )
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [sessionPage, setSessionPage] = useState(1)
  const [isImportOpen, setIsImportOpen] = useState(false)
  const searchParams = useSearchParams()
  const importRequested = searchParams.get('importRoster') === '1'
  const [tab, setTab] = useState<SectionTab>(() => {
    const asked = searchParams.get('tab')
    if (importRequested) return 'students'
    return SECTION_TABS.some((item) => item.value === asked) ? (asked as SectionTab) : 'meetings'
  })
  // The address follows the tab, so reload and Back return to the same place.
  const openTab = (next: string) => {
    setTab(next as SectionTab)
    const url = new URL(window.location.href)
    url.searchParams.set('tab', next)
    window.history.replaceState(null, '', url)
  }
  const importAutoOpened = useRef(false)
  const [enrollSearch, setEnrollSearch] = useState('')
  const [enrollSuccess, setEnrollSuccess] = useState('')

  const [sectionRoles, setSectionRoles] = useRemembered<SectionRole[]>(`section:${id}:officers`, [])
  const [sessionPermissions, setSessionPermissions] = useState<SessionPermission[]>([])
  const [expiredPermissionIds, setExpiredPermissionIds] = useState<Set<string>>(new Set())

  const { addNotification } = useNotifications()
  const [codeFullscreen, setCodeFullscreen] = useState(false)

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
  const [enrollRefresh, setEnrollRefresh] = useState(0)
  const [subjectName, setSubjectName] = useRemembered(`section:${id}:subject-name`, '')
  const [subjectCode, setSubjectCode] = useRemembered(`section:${id}:subject-code`, '')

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
  }, [router])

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
        const [sectionStudents, sectionSessions, officers, subj] = await Promise.all([
          api.getSectionStudents(id),
          api.getSectionSessions(id),
          cu?.role === 'teacher'
            ? Promise.all([api.getSectionRoles(id), api.getActiveSessionPermissions(id)])
            : Promise.resolve(null),
          api.getSubject(sec.subjectId),
        ])
        if (!active) return
        setSubjectName(subj?.name ?? '')
        setSubjectCode(subj?.code ?? '')
        setSessions(sectionSessions)
        if (officers) {
          setSectionRoles(officers[0])
          applyPermissions(officers[1])
        }
        setStudents(sectionStudents)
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
  }, [id, router, reloadKey, setSection, setStudents, setSessions, setSectionRoles, setSubjectName, setSubjectCode])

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
  // Searched on the server as the professor types: never the whole school's student list.
  const enrollMatches = useEnrollCandidates(user?.role === 'teacher' ? id : undefined, enrollSearch, enrollRefresh)
  const enrollCandidates = enrollMatches.students

  const handleEnrollStudent = async (targetStudentId: string, targetStudentName: string) => {
    await run(
      `enroll:${targetStudentId}`,
      async () => {
        const enroll = (allowDifferentProgram?: boolean) =>
          api.enrollStudent({
            sectionId: id!,
            studentId: targetStudentId,
            studentName: targetStudentName,
            ...(allowDifferentProgram ? { allowDifferentProgram: true } : {}),
          })
        let enrolled: boolean
        try {
          enrolled = await enroll()
        } catch (error) {
          // A student of another program is added only when the professor says so.
          if (
            error instanceof ApiHttpError &&
            error.code === 'student_program_mismatch' &&
            window.confirm(`${error.message}\n\nAdd them to this section anyway?`)
          ) {
            enrolled = await enroll(true)
          } else {
            throw error
          }
        }
        if (!enrolled) throw new Error(`${targetStudentName} could not be enrolled.`)
        setEnrollSuccess(targetStudentName)
        setStudents(await api.getSectionStudents(id!))
        setEnrollRefresh((count) => count + 1)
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
    return (
      <AdminSectionInspector
        user={user}
        sectionId={id}
        initialTab={searchParams.get('tab') === 'documents' ? 'documents' : 'overview'}
      />
    )
  }

  // A section seen before shows at once; this visit's answer replaces it when it arrives.
  if (loading && !(section && rosterKnown)) return <PageLoading />
  if (loadError) return (
    <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-brand-black p-6">
      <Card className="w-full max-w-md">
        <CardContent className="p-8">
          <ErrorDisplay message={loadError} onRetry={() => setReloadKey((key) => key + 1)} />
        </CardContent>
      </Card>
    </div>
  )
  if (!user || !section) return <PageLoading />

  const totalPresent = students.reduce((sum, s) => sum + s.attendance.present, 0)
  const totalLate = students.reduce((sum, s) => sum + s.attendance.late, 0)
  const totalAbsent = students.reduce((sum, s) => sum + s.attendance.absent, 0)
  const counted = totalPresent + totalLate + totalAbsent
  const attendedRate = counted > 0 ? Math.round(((totalPresent + totalLate) / counted) * 100) : null
  const needAttention = [...standings.values()].filter((value) => value === 'at_risk' || value === 'below_threshold').length
  const live = sessions.find((session) => session.isActive)
  const held = sessions.filter((session) => session.endedAt || session.isActive).length
  const canManage = user.role === 'teacher'
  const tabs = SECTION_TABS.filter((item) => canManage || item.value !== 'officers').map((item) => ({
    ...item,
    count: item.value === 'meetings' ? sessions.length : item.value === 'students' ? students.length : undefined,
  }))

  const copyEnrollmentCode = () => {
    void navigator.clipboard
      .writeText(section.enrollmentCode ?? '')
      .then(() => addNotification('success', 'Enrollment code copied', `${section.enrollmentCode} is on the clipboard.`))
      .catch(() => addNotification('error', 'Copy failed', 'Select the code and copy it by hand.'))
  }
  const shareEnrollmentCode = () => {
    const text = enrollmentShareText({
      subjectName,
      sectionLabel: formatSectionHeading(section),
      code: section.enrollmentCode ?? '',
      expiry: section.enrollmentCodeExpiry,
    })
    void shareEnrollment(text)
      .then((outcome) => {
        if (outcome === 'copied') {
          addNotification('success', 'Message copied', 'Paste it in the Messenger group chat of the class.')
        }
      })
      .catch(() => addNotification('error', 'Share failed', 'Copy the code instead.'))
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref={`/faculty/subjects/${section.subjectId}`} backLabel="Back to Subject" />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            back={{ href: `/faculty/subjects/${section.subjectId}`, label: 'Subject' }}
            title={subjectName}
            description={`${subjectCode} · ${formatSectionHeading(section)}`}
            facts={[
              { label: 'Room', value: section.room || 'Not set' },
              { label: 'Term', value: section.semester },
              {
                label: 'Weekly meetings',
                value:
                  section.schedule.length === 0
                    ? 'Not set'
                    : section.schedule.map((slot) => `${slot.day} ${formatTimeRange(slot.startTime, slot.endTime)}`).join('  ·  '),
              },
            ]}
            actions={
              <>
                <Button variant="outline" asChild>
                  <Link href={sessionsListHref(id)}>All sessions</Link>
                </Button>
                {live ? (
                  <Button asChild variant={canManage ? 'outline' : 'default'}>
                    <Link href={`/faculty/sessions/${live.id}`}>Open the class in progress</Link>
                  </Button>
                ) : null}
                {canManage ? (
                  <Button asChild>
                    <Link href={createSessionHref(id)}>
                      <Plus /> Create Session
                    </Link>
                  </Button>
                ) : null}
              </>
            }
          />

          <SummaryStrip
            label="Section figures"
            figures={[
              {
                label: 'Attendance rate',
                value: attendedRate === null ? '—' : `${attendedRate}%`,
                caption: counted > 0 ? `${totalPresent + totalLate} of ${counted} marks attended` : 'No marks yet',
                icon: <Percent />,
                hero: true,
              },
              { label: 'Students', value: students.length, caption: 'Enrolled', icon: <Users />, onSelect: () => openTab('students') },
              { label: 'Classes held', value: held, caption: `${sessions.length} created`, icon: <CalendarDays />, onSelect: () => openTab('meetings') },
              { label: 'Late marks', value: totalLate, caption: 'This section', icon: <Clock /> },
              {
                label: 'Need attention',
                value: standings.size > 0 ? needAttention : '—',
                caption: 'At risk or below the required rate',
                icon: <AlertTriangle />,
              },
            ]}
          />

          <div className="sticky top-0 z-20 mb-5 mt-3 bg-zinc-50 pt-2 max-md:top-16 dark:bg-brand-black">
            <StatusTabs label="Section pages" value={tab} tabs={tabs} onChange={openTab} />
          </div>

          {tab === 'meetings' ? (
            <Panel
              title="Class meetings"
              description="Open a meeting to see who attended, change a mark or download its sheet."
              flush
            >
              {sessions.length === 0 ? (
                <EmptyState
                  icon={<CalendarDays />}
                  title="No class meetings yet"
                  message="Create a meeting, then start it in class to show the attendance QR code."
                />
              ) : (
                <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {pagedSectionSessions.map((session, index) => {
                    const today = session.date === formatCampusDate()
                    return (
                      <li key={session.id} className="reveal" style={{ '--reveal-index': index } as CSSProperties}>
                        <Link
                          href={`/faculty/sessions/${session.id}`}
                          className={`lift-row group flex items-center gap-4 px-4 py-3 ${session.isActive ? 'bg-golden/10' : ''}`}
                        >
                          <DateTile date={session.date} today={today} />
                          <div className="min-w-0 flex-1">
                            <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-foreground">
                              {formatDisplayDate(session.date)}
                              {today ? <span className="bg-maroon px-1.5 text-[11px] font-bold uppercase tracking-wider text-golden">Today</span> : null}
                            </p>
                            <p className="text-xs text-zinc-600 dark:text-zinc-400">
                              {formatTimeRange(session.startTime, session.endTime)}
                              {session.room ? ` · ${session.room}` : ''}
                            </p>
                          </div>
                          <SessionStatusPill
                            status={session.isActive ? 'active' : session.endedAt ? 'completed' : 'scheduled'}
                            label={session.isActive ? 'Active' : session.endedAt ? 'Completed' : 'Not started'}
                          />
                          <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
              {sessions.length > SESSIONS_PAGE_SIZE ? (
                <PaginationBar
                  page={safeSessionPage}
                  totalPages={totalSessionPages}
                  totalItems={sortedSessions.length}
                  pageSize={SESSIONS_PAGE_SIZE}
                  itemName="sessions"
                  onPageChange={setSessionPage}
                  showNumbers
                />
              ) : null}
            </Panel>
          ) : null}

          {tab === 'students' ? (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
              <div className="min-w-0">
                <FilterToolbar
                  className="mb-3"
                  label="Student filters"
                  search={{ id: 'roster-search', value: search, onChange: setSearch, placeholder: 'Search students...' }}
                  filters={rosterFilters}
                  onClearAll={clearRosterFilters}
                />

                <p className="mb-2 text-sm font-semibold text-foreground" role="status">
                  {filtered.length === students.length
                    ? `${students.length} student${students.length !== 1 ? 's' : ''}`
                    : `${filtered.length} of ${students.length} students`}
                </p>

                {paged.length === 0 ? (
                  <EmptyState
                    icon={<Users />}
                    title="No students found."
                    message={students.length === 0 ? 'Add students, or share the enrollment code with the class.' : 'Change or clear the search and filters.'}
                    className="border border-dashed border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900"
                  />
                ) : (
                  <ul className="divide-y divide-zinc-200 border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                    {paged.map((student) => {
                      const marks = student.attendance.present + student.attendance.late + student.attendance.absent
                      const rate = marks > 0 ? Math.round(((student.attendance.present + student.attendance.late) / marks) * 100) : null
                      return (
                        <li key={student.id}>
                          <Link
                            href={`/faculty/students/${student.id}?sectionId=${id}`}
                            className="lift-row group flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5"
                          >
                            <Monogram name={student.fullName} className="max-sm:hidden" />
                            <span className="min-w-0 flex-1 basis-48">
                              <span className="block break-words text-sm font-semibold text-foreground">{student.fullName}</span>
                              <span className="block text-xs text-zinc-600 dark:text-zinc-400">
                                {student.studentId} · {student.program}
                                {student.isRetake ? (
                                  <span className="ml-2 border border-golden-dark px-1 py-px text-[10px] font-bold uppercase tracking-wide text-golden-dark">
                                    Retake
                                  </span>
                                ) : null}
                                {student.differentProgram ? (
                                  <span className="ml-2 border border-maroon px-1 py-px text-[10px] font-bold uppercase tracking-wide text-maroon dark:border-golden dark:text-golden">
                                    Other program
                                  </span>
                                ) : null}
                              </span>
                            </span>
                            <span className="flex gap-4 text-xs text-zinc-600 dark:text-zinc-400">
                              <span>Present <b className="text-foreground">{student.attendance.present}</b></span>
                              <span>Late <b className="text-foreground">{student.attendance.late}</b></span>
                              <span>Absent <b className="text-foreground">{student.attendance.absent}</b></span>
                            </span>
                            <span className="ml-auto flex items-center gap-3">
                            <span className="flex w-32 items-center gap-2">
                              <RateMeter
                                rate={rate ?? 0}
                                className="flex-1"
                                fillClassName={
                                  standings.get(student.id) === 'below_threshold' || standings.get(student.id) === 'at_risk'
                                    ? 'bg-golden-dark dark:bg-golden-dark'
                                    : undefined
                                }
                              />
                              <span className="w-10 text-right text-xs font-bold tabular-nums">{rate === null ? '—' : `${rate}%`}</span>
                            </span>
                            <ChevronRight className="h-4 w-4 text-zinc-400 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                            </span>
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                )}

                {pageCount > 1 ? (
                  <PaginationBar
                    page={page + 1}
                    totalPages={pageCount}
                    totalItems={filtered.length}
                    pageSize={PAGE_SIZE}
                    itemName="students"
                    onPageChange={(next) => setPage(next - 1)}
                    showNumbers
                  />
                ) : null}
              </div>

              {canManage ? (
                <div className="space-y-5">
                  <Panel title="Enrollment Code" description="Students type this code to join the class.">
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
                {section.enrollmentCode ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={copyEnrollmentCode}
                    >
                      <Copy className="w-3.5 h-3.5 mr-1.5" /> Copy
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      title="Send the code to Messenger, SMS or email"
                      onClick={shareEnrollmentCode}
                    >
                      <Send className="w-3.5 h-3.5 mr-1.5" /> Share
                    </Button>
                    <Button variant="outline" size="sm" title="Show the code big, to project in class" onClick={() => setCodeFullscreen(true)}>
                      <Maximize className="w-3.5 h-3.5 mr-1.5" /> Full screen
                    </Button>
                  </>
                ) : null}
                <Button variant="default" size="sm" disabled={isPending('code:reset')} onClick={() => void handleResetCode()}>
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Reset
                </Button>
                <Button variant="outline" size="sm" className="text-red-500 border-red-500 hover:bg-red-50 dark:hover:bg-red-950" disabled={isPending('code:disable')} onClick={() => void handleDisableCode()}>
                  <Ban className="w-3.5 h-3.5 mr-1.5" /> Disable
                </Button>
              </div>
                  </Panel>

                  <Panel
                    title="Add students"
                    description="Add one student, or bring in the whole class list."
                    actions={
                      <Button variant="outline" size="sm" onClick={() => setIsImportOpen(true)}>
                        <FileUp className="w-3.5 h-3.5" /> Import from master list
                      </Button>
                    }
                  >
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
                {enrollMatches.error ? (
                  <p role="alert" className="py-4 text-center text-sm text-red-600 dark:text-red-400">{enrollMatches.error}</p>
                ) : enrollCandidates.length === 0 ? (
                  <p className="text-sm text-zinc-400 text-center py-4" role="status" aria-live="polite">
                    {enrollSearch.trim().length < ENROLL_SEARCH_MIN
                      ? 'Type at least 2 letters of a name, a student number or a school email.'
                      : enrollMatches.answered
                        ? 'No matching students found. Students already in this section are not listed.'
                        : 'Searching…'}
                  </p>
                ) : (
                  <div className="space-y-1 max-h-[300px] overflow-y-auto">
                    {enrollMatches.searching ? (
                      <p className="text-xs text-zinc-400" role="status" aria-live="polite">Searching…</p>
                    ) : null}
                    {enrollCandidates.map((s) => {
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
                              <p className="text-xs text-zinc-500">
                                {s.studentId}
                                {s.program ? <> &middot; {s.program}</> : null}
                                {s.yearLevel ? <> &middot; Year {s.yearLevel}</> : null}
                              </p>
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
                    {enrollMatches.more && (
                      <p className="text-xs text-zinc-400 text-center py-2">
                        More students match. Type more of the name or the student number.
                      </p>
                    )}
                  </div>
                )}
                  </Panel>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === 'documents' ? <SectionDocuments section={section} subjectCode={subjectCode} canImport={canManage} /> : null}

          {tab === 'officers' && canManage ? (
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <Panel title="President" description="Can create and run the in-person classes you allow.">
              {/* President */}
              <div>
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
                <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">{permissionError}</p>
              ) : null}
              <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
                The president can create the number of sessions you allow, and start and end only those, until the time
                runs out. Revoking also stops them ending a session they started.
              </p>

              </Panel>
              <Panel title="Quality Assurance Coordinator" description="Takes class photos while a class is on. You can assign more than one.">
              {/* QAC */}
              <div>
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
              </Panel>
            </div>
          ) : null}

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

          {section.enrollmentCode ? (
            <EnrollmentCodeFullscreen
              open={codeFullscreen}
              onOpenChange={setCodeFullscreen}
              code={section.enrollmentCode}
              subjectName={subjectName}
              sectionLabel={formatSectionHeading(section)}
              expiry={section.enrollmentCodeExpiry}
              onCopy={copyEnrollmentCode}
              onShare={shareEnrollmentCode}
            />
          ) : null}
        </div>
      </main>
    </div>
  )
}
