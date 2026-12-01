'use client'

import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { GraduationCap, QrCode } from 'lucide-react'
import type { AttendanceRecord, Section, Session, Student, StudentDisputeReason, Subject } from '@polycheck/shared'
import { formatCampusDate, formatDisplayDate, generateStudentCalendarEvents, listTerms } from '@polycheck/shared/utils'
import { PageHeader } from '@/components/list/ListParts'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { sectionInTerm, type FilterDefinition } from '@/lib/list-filters'
import { Sidebar } from '@/components/layout/sidebar'
import { StudentAttendanceAudit } from '@/components/student/StudentAttendanceAudit'
import { StudentDashboardOverview } from '@/components/student/StudentDashboardOverview'
import { StudentDisputeDialog, StudentEnrollmentDialog } from '@/components/student/StudentDashboardDialogs'
import { StudentExcuseDialog } from '@/components/student/StudentExcuseDialog'
import { StudentSubjectsGrid } from '@/components/student/StudentSubjectsGrid'
import { StudentStandingBanner } from '@/components/StudentStandingBanner'
import { StudentWeeklySchedule } from '@/components/student/StudentWeeklySchedule'
import { IosInstallCallout } from '@/components/pwa/IosInstallCallout'
import { Button } from '@/components/ui/button'
import { OfflineSyncPanel } from '@/components/OfflineSyncPanel'
import { OfflineReadinessChip } from '@/components/offline/OfflineReadinessChip'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import {
  DISPUTE_DESCRIPTION_TOO_SHORT_MESSAGE,
  describeDisputeSubmitError,
  isDisputeDescriptionValid,
} from '@/lib/student-dispute'
import { signedInAs, isStudent } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'
import { useRemembered } from '@/lib/remembered'
import { RowsSkeleton } from '@/components/visual/visual'

const loadScanQrModal = () => import('@/components/ScanQrModal')
const ScanQrModal = lazy(loadScanQrModal)
const ATTENDANCE_PAGE_SIZE = 8
type NavTab = 'dashboard' | 'subjects' | 'schedule' | 'attendance'

const TAB_TITLES: Record<NavTab, string> = {
  dashboard: 'Student Dashboard',
  subjects: 'My Subjects',
  schedule: 'My Schedule',
  attendance: 'My Attendance',
}

const HISTORY_STATUSES = ['present', 'late', 'incomplete', 'absent', 'excused', 'pending', 'disputed'] as const

const HISTORY_SCHEMA = {
  status: { defaultValue: '', allowed: [...HISTORY_STATUSES] },
  term: { defaultValue: '' },
  subjectId: { defaultValue: '' },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
} as const

function StudentDashboardContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [user, setUser] = useState<Student | null>(signedInAs<Student>(isStudent))
  const [sections, setSections] = useRemembered<Section[]>('home:sections', [])
  const [records, setRecords, loaded] = useRemembered<AttendanceRecord[]>('home:records', [])
  const [sessions, setSessions] = useRemembered<Session[]>('home:meetings', [])
  const [allSubjects, setAllSubjects] = useRemembered<Subject[]>('home:subjects', [])
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard')
  const [attendancePage, setAttendancePage] = useState(0)
  // Kept in the address, so a link can open the history already filtered.
  const history = useUrlFilters(HISTORY_SCHEMA)
  const { status, term, subjectId, from, to } = history.values
  const [isIdModalOpen, setIsIdModalOpen] = useState(false)
  const [isIdFlipped, setIsIdFlipped] = useState(false)
  const [scheduleDate, setScheduleDate] = useState(new Date())
  const [disputeRecord, setDisputeRecord] = useState<AttendanceRecord | null>(null)
  const [excuseRecord, setExcuseRecord] = useState<AttendanceRecord | null>(null)
  const [disputeReason, setDisputeReason] = useState('')
  const [disputeDescription, setDisputeDescription] = useState('')
  const [disputeFeedback, setDisputeFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [disputeSubmitting, setDisputeSubmitting] = useState(false)
  const [isScanModalOpen, setIsScanModalOpen] = useState(false)
  const [scanSessionId, setScanSessionId] = useState<string>()
  const [isEnrollModalOpen, setIsEnrollModalOpen] = useState(false)
  const [enrollCode, setEnrollCode] = useState('')
  const [enrollLoading, setEnrollLoading] = useState(false)
  const [enrollSuccess, setEnrollSuccess] = useState(false)
  const [enrollError, setEnrollError] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const tab = searchParams.get('tab')
    setActiveTab(tab && ['dashboard', 'subjects', 'schedule', 'attendance'].includes(tab) ? tab as NavTab : 'dashboard')
  }, [searchParams])

  useEffect(() => {
    let active = true
    const load = async () => {
      let currentUser = api.getCurrentUser()
      if (!currentUser) currentUser = await api.restoreSession()
      if (!currentUser || currentUser.role !== 'student') {
        router.push('/login/student')
        return
      }
      const student = currentUser as Student
      setUser(student)
      if (!student.studentId) return
      if (navigator.onLine) {
        // Load scanner assets while connected so the first scan can start offline.
        void Promise.allSettled([loadScanQrModal(), import('@zxing/browser')])
      }
      setLoadError(null)
      try {
        const [studentSections, studentRecords, allSessions, subjects] = await Promise.all([
          api.getStudentSections(student.id),
          api.getAttendanceForStudent(student.id),
          api.getSessions(),
          api.getSubjects(),
        ])
        if (!active) return
        setSections(studentSections)
        setSessions(allSessions)
        setAllSubjects(subjects)
        setRecords(studentRecords)
      } catch (error) {
        if (active) {
          setLoadError(describeMutationError(error, 'Unable to load your dashboard right now.'))
        }
      }
      void api.refreshServerClockOffset().catch(() => undefined)
    }
    void load()
    return () => {
      active = false
    }
  }, [router, reloadKey, setSections, setRecords, setSessions, setAllSubjects])

  useEffect(() => setAttendancePage(0), [activeTab, status, term, subjectId, from, to])

  const subjectMap = useMemo(() => new Map(allSubjects.map((subject) => [subject.id, { name: subject.name, code: subject.code }])), [allSubjects])
  const sectionSubjectMap = useMemo(() => new Map(sections.map((section) => [section.id, section.subjectId])), [sections])
  const attendanceSubjectOptions = useMemo(() => {
    const seen = new Set<string>()
    return sections
      .map((section) => section.subjectId)
      .filter((subjectId) => {
        if (seen.has(subjectId)) return false
        seen.add(subjectId)
        return true
      })
      .map((subjectId) => {
        const subject = subjectMap.get(subjectId)
        return { value: subjectId, label: subject ? `${subject.name} (${subject.code})` : subjectId }
      })
      .sort((left, right) => left.label.localeCompare(right.label))
  }, [sections, subjectMap])
  const todayEvents = useMemo(() => {
    const today = formatCampusDate()
    return generateStudentCalendarEvents(sections, sessions, records, (id) => subjectMap.get(id), today, today)
      .sort((left, right) => left.startTime.localeCompare(right.startTime))
  }, [records, sections, sessions, subjectMap])
  const sortedRecords = useMemo(() => [...records].sort((left, right) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime()), [records])
  const sectionTermMap = useMemo(() => new Map(sections.map((section) => [section.id, section.semester])), [sections])
  // Everything but the status, so each status tab can show how many it holds.
  const scopedRecords = useMemo(
    () =>
      sortedRecords.filter((record) => {
        if (term && !sectionInTerm(sectionTermMap.get(record.sectionId), term)) return false
        if (subjectId && sectionSubjectMap.get(record.sectionId) !== subjectId) return false
        if (from || to) {
          const recordDate = formatCampusDate(new Date(record.timestamp))
          if (from && recordDate < from) return false
          if (to && recordDate > to) return false
        }
        return true
      }),
    [sortedRecords, term, subjectId, from, to, sectionTermMap, sectionSubjectMap],
  )
  const filteredRecords = useMemo(
    () => (status ? scopedRecords.filter((record) => record.status === status) : scopedRecords),
    [scopedRecords, status],
  )
  const statusTabs = [
    { value: 'all', label: 'All', count: scopedRecords.length },
    ...HISTORY_STATUSES.map((value) => ({
      value,
      label: value.charAt(0).toUpperCase() + value.slice(1),
      count: scopedRecords.filter((record) => record.status === value).length,
    })),
  ]
  const historyFilters: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'student-history-term',
      label: 'Term',
      main: true,
      value: term,
      allLabel: 'All terms',
      options: listTerms(sections.map((section) => section.semester)).map((item) => ({ value: item.key, label: item.label })),
      onChange: (value) => history.setFilter('term', value),
    },
    {
      kind: 'select',
      id: 'student-history-subject',
      label: 'Subject',
      main: true,
      value: subjectId,
      allLabel: 'All subjects',
      options: attendanceSubjectOptions,
      onChange: (value) => history.setFilter('subjectId', value),
    },
    {
      kind: 'date',
      id: 'student-history-date',
      label: 'Date',
      main: true,
      from,
      to,
      onChange: (range) => history.setFilters(range),
    },
  ]
  const attendancePageCount = Math.max(1, Math.ceil(filteredRecords.length / ATTENDANCE_PAGE_SIZE))
  const pagedRecords = useMemo(() => filteredRecords.slice(attendancePage * ATTENDANCE_PAGE_SIZE, (attendancePage + 1) * ATTENDANCE_PAGE_SIZE), [attendancePage, filteredRecords])
  const stats = useMemo(() => ({
    present: records.filter((record) => record.status === 'present').length,
    late: records.filter((record) => record.status === 'late').length,
    incomplete: records.filter((record) => record.status === 'incomplete').length,
    absent: records.filter((record) => record.status === 'absent').length,
    excused: records.filter((record) => record.status === 'excused').length,
    disputed: records.filter((record) => record.status === 'disputed').length,
  }), [records])

  const sectionSubjectName = (sectionId: string) => {
    const section = sections.find((item) => item.id === sectionId)
    return section ? subjectMap.get(section.subjectId)?.name ?? sectionId : sectionId
  }

  const openScanner = (sessionId?: string) => {
    setScanSessionId(sessionId)
    setIsScanModalOpen(true)
  }

  const openDispute = (record: AttendanceRecord) => {
    setDisputeRecord(record)
    setDisputeReason('')
    setDisputeDescription('')
    setDisputeFeedback(null)
  }

  const openExcuse = (record: AttendanceRecord) => {
    setExcuseRecord(record)
  }

  const clearAttendanceFilters = () => history.clearAll()

  const refreshAttendance = async () => {
    if (!user) return
    try {
      setRecords(await api.getAttendanceForStudent(user.id))
      setLoadError(null)
    } catch (error) {
      setLoadError(describeMutationError(error, 'Attendance could not be refreshed. Showing the last known rows.'))
    }
  }

  const closeScanner = async () => {
    setIsScanModalOpen(false)
    setScanSessionId(undefined)
    await refreshAttendance()
  }

  const handleEnrollSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const code = enrollCode.trim()
    setEnrollError('')
    setEnrollSuccess(false)
    if (!code || !user) {
      setEnrollError('Please enter an enrollment code.')
      return
    }
    setEnrollLoading(true)
    try {
      await api.enrollByCode(code)
      setEnrollSuccess(true)
      setEnrollCode('')
      const [updatedSections, updatedRecords, updatedSessions] = await Promise.all([
        api.getStudentSections(user.id),
        api.getAttendanceForStudent(user.id),
        api.getSessions(),
      ])
      setSections(updatedSections)
      setRecords(updatedRecords)
      setSessions(updatedSessions)
    } catch (error) {
      setEnrollError(error instanceof Error ? error.message : 'Unable to enroll in this section.')
    } finally {
      setEnrollLoading(false)
    }
  }

  const handleSubmitDispute = async () => {
    if (!disputeRecord || !disputeReason || !user || disputeSubmitting) return
    if (!isDisputeDescriptionValid(disputeDescription)) {
      setDisputeFeedback({ type: 'error', message: DISPUTE_DESCRIPTION_TOO_SHORT_MESSAGE })
      return
    }
    setDisputeFeedback(null)
    setDisputeSubmitting(true)
    try {
      const result = await api.submitDispute({ recordId: disputeRecord.id, reason: disputeReason as StudentDisputeReason, description: disputeDescription.trim() })
      if (!result) {
        setDisputeFeedback({ type: 'error', message: 'Failed to submit dispute.' })
        return
      }
      setDisputeFeedback({ type: 'success', message: 'Dispute submitted successfully.' })
      setDisputeReason('')
      setDisputeDescription('')
      setTimeout(() => setDisputeFeedback(null), 3000)
      void api.getAttendanceForStudent(user.id).then(setRecords).catch(() => undefined)
    } catch (error) {
      setDisputeFeedback({ type: 'error', message: describeDisputeSubmitError(error) })
    } finally {
      setDisputeSubmitting(false)
    }
  }

  if (!user) return <PageLoading />

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background selection:bg-golden selection:text-maroon">
      <Sidebar user={{ ...user, email: user.email || '' }} onLogout={() => { void requestUserLogout().then((outcome) => { if (outcome.loggedOut) router.push('/') }) }} />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title={TAB_TITLES[activeTab]}
            description={`${user.fullName} · ${formatDisplayDate(formatCampusDate(), { weekday: true })}`}
            actions={
              <>
                <Button data-tour="student-scan" onClick={() => openScanner()} className="rounded-none bg-maroon text-white hover:bg-maroon-dark font-bold h-11 px-6 max-sm:w-full">
                  <QrCode className="w-4 h-4 mr-2" />Scan Attendance QR
                </Button>
                <Button data-tour="student-enroll" variant="outline" onClick={() => { setIsEnrollModalOpen(true); setEnrollError(''); setEnrollSuccess(false); setEnrollCode('') }} className="rounded-none font-semibold h-11 px-4 max-sm:w-full">
                  <GraduationCap className="w-4 h-4 mr-2" />Enroll in Subject
                </Button>
              </>
            }
          />

          {loadError ? (
            <div
              role="alert"
              className="mb-6 flex flex-wrap items-center justify-between gap-3 border-l-4 border-red-500 bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-300"
            >
              <p>{loadError}</p>
              <button
                type="button"
                className="text-xs font-bold uppercase tracking-wider underline"
                onClick={() => setReloadKey((key) => key + 1)}
              >
                Retry
              </button>
            </div>
          ) : null}

          <StudentStandingBanner userId={user.id} />

          {activeTab === 'dashboard' ? (
            <div data-tour="student-offline" className="mb-4 space-y-2">
              <IosInstallCallout />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <OfflineReadinessChip />
              </div>
              <OfflineSyncPanel />
            </div>
          ) : null}
          {!loaded && !loadError ? (
            <div role="status" data-tour-loading>
              <span className="sr-only">Loading</span>
              <RowsSkeleton rows={4} />
            </div>
          ) : null}
          {loaded && activeTab === 'dashboard' ? <StudentDashboardOverview user={user} stats={stats} todayEvents={todayEvents} sessions={sessions} records={records} isIdOpen={isIdModalOpen} isIdFlipped={isIdFlipped} onOpenId={() => setIsIdModalOpen(true)} onCloseId={() => setIsIdModalOpen(false)} onFlipId={() => setIsIdFlipped((value) => !value)} onOpenSchedule={() => router.push('?tab=schedule')} onOpenScanner={openScanner} onReportIssue={openDispute} onRequestExcuse={openExcuse} sectionSubjectName={sectionSubjectName} /> : null}
          {loaded && activeTab === 'subjects' ? <StudentSubjectsGrid sections={sections} subjectMap={subjectMap} /> : null}
          {loaded && activeTab === 'schedule' ? <StudentWeeklySchedule date={scheduleDate} onDateChange={setScheduleDate} sections={sections} sessions={sessions} records={records} subjectMap={subjectMap} /> : null}
          {loaded && activeTab === 'attendance' ? <StudentAttendanceAudit records={pagedRecords} filteredCount={filteredRecords.length} totalCount={records.length} status={status || 'all'} statusTabs={statusTabs} page={attendancePage} pageCount={attendancePageCount} pageSize={ATTENDANCE_PAGE_SIZE} filters={historyFilters} onStatusChange={(value) => history.setFilter('status', value === 'all' ? '' : value)} onPageChange={setAttendancePage} onReportIssue={openDispute} onRequestExcuse={openExcuse} sectionSubjectName={sectionSubjectName} onClearFilters={clearAttendanceFilters} /> : null}

          <StudentDisputeDialog record={disputeRecord} reason={disputeReason} description={disputeDescription} feedback={disputeFeedback} subjectName={disputeRecord ? sectionSubjectName(disputeRecord.sectionId) : ''} submitting={disputeSubmitting} onClose={() => { setDisputeRecord(null); setDisputeFeedback(null) }} onReasonChange={setDisputeReason} onDescriptionChange={setDisputeDescription} onSubmit={() => void handleSubmitDispute()} />
          <StudentExcuseDialog record={excuseRecord} subjectName={excuseRecord ? sectionSubjectName(excuseRecord.sectionId) : ''} onClose={() => setExcuseRecord(null)} onSubmitted={() => { setExcuseRecord(null); void refreshAttendance() }} />
          <StudentEnrollmentDialog open={isEnrollModalOpen} code={enrollCode} loading={enrollLoading} success={enrollSuccess} error={enrollError} onOpenChange={setIsEnrollModalOpen} onCodeChange={setEnrollCode} onSubmit={(event) => void handleEnrollSubmit(event)} />
        </div>
      </main>

      {isScanModalOpen ? (
        <Suspense fallback={null}>
          <ScanQrModal user={user} sessionId={scanSessionId} onClose={closeScanner} />
        </Suspense>
      ) : null}
    </div>
  )
}

export default function StudentDashboardPage() {
  return <Suspense fallback={<PageLoading />}><StudentDashboardContent /></Suspense>
}
