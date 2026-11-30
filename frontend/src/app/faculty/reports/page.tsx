'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Download, FileText, Loader2 } from 'lucide-react'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { api, requestUserLogout } from '@/lib/api-client'
import { brandColors } from '@/lib/colors'
import { isInstitutionAdmin } from '@/lib/admin-users'
import {
  canAccessAcademicOversight,
  formatCampusDate,
  oversightCourses,
  campusCourseCodes,
  campusCourseName,
  type User,
  type Subject,
  type Section,
  type Teacher,
  type AttendanceReport,
  type AttendanceReportFilters,
} from '@polycheck/shared'
import { formatSectionHeading, listTerms } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { PageHeader, SummaryStrip } from '@/components/list/ListParts'
import { useNotifications } from '@/lib/notifications'
import { ErrorDisplay } from '@/lib/hooks'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { useTerms } from '@/lib/hooks/use-terms'
import {
  activeFilters,
  effectiveTermKey,
  sectionInTerm,
  termOptions,
  termQuery,
  type FilterDefinition,
} from '@/lib/list-filters'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'

const REPORTS_PAGE_SIZE = 10

const FILTER_SCHEMA = {
  term: { defaultValue: '' },
  course: { defaultValue: '' },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  subjectId: { defaultValue: '' },
  sectionId: { defaultValue: '' },
  teacherId: { defaultValue: '' },
  department: { defaultValue: '' },
} as const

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

function ReportsContent() {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const [user, setUser] = useState<User | null>(null)
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [sections, setSections] = useState<Section[]>([])
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const filters = useUrlFilters(FILTER_SCHEMA)
  const {
    term,
    course: selectedCourse,
    from,
    to,
    subjectId: selectedSubject,
    sectionId: selectedSection,
    teacherId: selectedTeacher,
    department: selectedDepartment,
  } = filters.values
  const { terms, currentTermKey } = useTerms()
  const [page, setPage] = useState(1)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadRetry, setLoadRetry] = useState(0)
  const [reportError, setReportError] = useState<string | null>(null)
  const [reportRetry, setReportRetry] = useState(0)
  const { run, isPending } = useRunMutation()
  const exporting = isPending('export')

  useEffect(() => {
    setPage(1)
  }, [term, selectedSubject, selectedSection, selectedDepartment, selectedCourse, selectedTeacher, from, to])
  const [report, setReport] = useState<AttendanceReport | null>(null)

  useEffect(() => {
    let active = true
    const cu = api.getCurrentUser()
    if (!cu || !canAccessAcademicOversight(cu)) {
      router.push('/faculty')
      return
    }
    setUser(cu)
    const fetchData = async () => {
      setLoadError(null)
      try {
        // The teacher directory is registrar/super-admin only. Department heads
        // rely on the server-side department pinning instead of a teacher filter.
        const [subjectsData, sectionsData, teachersData] = await Promise.all([
          api.getSubjects(),
          api.getSections(),
          cu.role === 'super_admin' ? api.getTeachers() : Promise.resolve([] as Teacher[]),
        ])
        if (!active) return
        setSubjects(subjectsData)
        setTeachers(teachersData)
        setSections(sectionsData)
      } catch (error) {
        if (active) {
          setLoadError(describeMutationError(error, 'Unable to load reports.'))
        }
      }
    }
    void fetchData()
    return () => {
      active = false
    }
  }, [router, loadRetry])

  // The server applies these to every record, and the export uses exactly the same ones.
  const request: AttendanceReportFilters = {
    // An empty choice is the current term; a chosen section is shown whatever its term.
    term: term || (selectedSection ? 'all' : termQuery(term)),
    startDate: from || undefined,
    endDate: to || undefined,
    teacherId: selectedTeacher || undefined,
    subjectId: selectedSubject || undefined,
    sectionId: selectedSection || undefined,
    department: selectedDepartment || undefined,
    course: selectedCourse || undefined,
  }
  const requestKey = JSON.stringify(request)

  useEffect(() => {
    if (!user) return
    let active = true
    setReportError(null)
    void api
      .getAttendanceReport(JSON.parse(requestKey) as AttendanceReportFilters)
      .then((nextReport) => {
        if (active) setReport(nextReport)
      })
      .catch((error: unknown) => {
        if (active) {
          setReportError(describeMutationError(error, 'Unable to load the attendance report.'))
        }
      })
    return () => {
      active = false
    }
  }, [user, requestKey, reportRetry])

  const termChoices = terms.length > 0 ? terms : listTerms(sections.map((section) => section.semester))
  const termKey = effectiveTermKey(term, currentTermKey, selectedSection)
  const termName = termChoices.find((item) => item.key === termKey)?.label ?? null

  const sectionOptions = useMemo(
    () =>
      sections
        .filter(
          (section) =>
            sectionInTerm(section.semester, termKey) &&
            (!selectedSubject || section.subjectId === selectedSubject) &&
            (!selectedCourse || section.course === selectedCourse),
        )
        .map((section) => {
          const subject = subjects.find((item) => item.id === section.subjectId)
          return {
            value: section.id,
            label: `${formatSectionHeading(section)}${subject ? ` · ${subject.code}` : ''}`,
          }
        })
        .sort((left, right) => left.label.localeCompare(right.label)),
    [sections, termKey, selectedSubject, selectedCourse, subjects],
  )

  const departmentOptions = useMemo(() => {
    const values = new Set<string>()
    for (const teacher of teachers) if (teacher.department) values.add(teacher.department)
    if (user?.department) values.add(user.department)
    return [...values].sort((left, right) => left.localeCompare(right))
  }, [teachers, user])

  // Course filter: institution admins and an all-courses head pick any catalog course (plus any
  // off-catalog course on a visible section); a course head only their own. It narrows the
  // server-side scope and can never widen it.
  const courseScopeActive = user?.courseScopeMode === 'course'
  const courseOptions = useMemo(() => {
    if (!user) return []
    const scoped = user.role === 'teacher' ? oversightCourses(user) : null
    if (scoped !== null && scoped.length === 0) return []
    const values = new Set<string>(scoped ?? campusCourseCodes())
    if (scoped === null) {
      for (const section of sections) if (section.course?.trim()) values.add(section.course.trim())
    }
    return [...values].sort((left, right) => left.localeCompare(right))
  }, [sections, user])
  const canFilterCourse = Boolean(
    user && (user.role === 'super_admin' || user.isDepartmentHead) && courseOptions.length > 0,
  )

  const canFilterDepartment = user
    ? isInstitutionAdmin({ role: user.role, scope: (user as User & { scope?: string | null }).scope })
    : false

  const definitions: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'report-term',
      label: 'Term',
      main: true,
      value: term,
      options: termOptions(termChoices, currentTermKey ?? termChoices[0]?.key ?? null),
      onChange: (value) => filters.setFilters({ term: value, sectionId: '' }),
    },
    ...(canFilterCourse
      ? [
          {
            kind: 'select' as const,
            id: 'report-course',
            label: 'Course',
            main: true,
            value: selectedCourse,
            allLabel: 'All courses',
            options: courseOptions.map((value) => ({ value, label: `${value} — ${campusCourseName(value)}` })),
            onChange: (value: string) => filters.setFilters({ course: value, sectionId: '' }),
          },
        ]
      : []),
    {
      kind: 'date',
      id: 'report-date',
      label: 'Date',
      main: true,
      from,
      to,
      onChange: (range) => filters.setFilters(range),
    },
    {
      kind: 'select',
      id: 'report-subject',
      label: 'Subject',
      value: selectedSubject,
      allLabel: 'All subjects',
      options: subjects.map((subject) => ({ value: subject.id, label: `${subject.name} (${subject.code})` })),
      onChange: (value) => filters.setFilters({ subjectId: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'report-section',
      label: 'Section',
      value: selectedSection,
      allLabel: 'All sections',
      options: sectionOptions,
      onChange: (value) => filters.setFilter('sectionId', value),
    },
    ...(teachers.length > 0
      ? [
          {
            kind: 'select' as const,
            id: 'report-teacher',
            label: 'Professor',
            value: selectedTeacher,
            allLabel: 'All professors',
            options: teachers.map((teacher) => ({ value: teacher.id, label: teacher.fullName })),
            onChange: (value: string) => filters.setFilter('teacherId', value),
          },
        ]
      : []),
    // Only worth showing where accounts really are split into departments.
    ...(canFilterDepartment && departmentOptions.length > 1
      ? [
          {
            kind: 'select' as const,
            id: 'report-department',
            label: 'Department',
            value: selectedDepartment,
            allLabel: 'All departments',
            options: departmentOptions.map((value) => ({ value, label: value })),
            onChange: (value: string) => filters.setFilter('department', value),
          },
        ]
      : []),
  ]
  const chips = activeFilters(definitions)

  const filteredSummaries = useMemo(() => report?.summaries ?? [], [report])
  const totalPages = Math.max(1, Math.ceil(filteredSummaries.length / REPORTS_PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedSummaries = useMemo(
    () => filteredSummaries.slice((safePage - 1) * REPORTS_PAGE_SIZE, safePage * REPORTS_PAGE_SIZE),
    [filteredSummaries, safePage]
  )
  const total = {
    total: report?.totals.totalRecords ?? 0,
    present: report?.totals.present ?? 0,
    late: report?.totals.late ?? 0,
    absent: report?.totals.absent ?? 0,
    pending: report?.totals.pending ?? 0,
    disputed: report?.totals.disputed ?? 0,
    excused: report?.totals.excused ?? 0,
    incomplete: report?.totals.incomplete ?? 0,
  }

  const presentPct = total.total > 0 ? Math.round((total.present / total.total) * 100) : 0
  const latePct = total.total > 0 ? Math.round((total.late / total.total) * 100) : 0
  const absentPct = total.total > 0 ? Math.round((total.absent / total.total) * 100) : 0
  const pendingPct = total.total > 0 ? Math.round((total.pending / total.total) * 100) : 0
  const disputedPct = total.total > 0 ? Math.round((total.disputed / total.total) * 100) : 0
  const excusedPct = total.total > 0 ? Math.round((total.excused / total.total) * 100) : 0
  const incompletePct = total.total > 0 ? Math.round((total.incomplete / total.total) * 100) : 0

  const handleExport = async () => {
    await run('export', () => api.exportAttendanceCsv(request), {
      errorTitle: 'Export failed',
      onSuccess: (csv) => {
        // Every matching record, followed by the filters used to get them.
        const used = [
          `Term: ${termName ?? 'All terms'}`,
          ...chips.filter((chip) => chip.key !== 'report-term').map((chip) => chip.label),
        ]
        const quote = (value: string) => `"${value.replaceAll('"', '""')}"`
        const blob = new Blob([`${csv}\n\n${['Filters used', ...used].map(quote).join('\n')}`], { type: 'text/csv' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `attendance-report-${formatCampusDate()}.csv`
        a.click()
        URL.revokeObjectURL(url)
      },
    })
  }

  // F4: the class record is only meaningful for one specific section.
  const [classRecordLoading, setClassRecordLoading] = useState(false)
  const handleClassRecordExport = async () => {
    if (!selectedSection || classRecordLoading) return
    setClassRecordLoading(true)
    try {
      const blob = await api.downloadAssistantFile(
        `/docs/class-record/${encodeURIComponent(selectedSection)}?format=pdf`,
      )
      const section = sections.find((item) => item.id === selectedSection)
      const subject = section ? subjects.find((item) => item.id === section.subjectId) : undefined
      const filenameSegments = [subject?.code, section?.section].map((value) =>
        value ? safeFileSegment(value) : '',
      )
      const filename =
        filenameSegments.filter(Boolean).length > 0
          ? `Class-Record-${filenameSegments.filter(Boolean).join('-')}.pdf`
          : 'Class-Record.pdf'
      triggerBrowserDownload(blob, filename)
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

  const sectionDetail = (id: string) => {
    const section = sections.find((item) => item.id === id)
    return section ? `${formatSectionHeading(section)}${section.teacherName ? ` · ${section.teacherName}` : ''}` : ''
  }

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (!user) return null

  if (loadError) {
    return (
      <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
        <Sidebar user={user} onLogout={handleLogout} />
        <main className="flex flex-1 items-center justify-center p-6">
          <Card className="w-full max-w-md">
            <CardContent className="p-8">
              <ErrorDisplay message={loadError} onRetry={() => setLoadRetry((key) => key + 1)} />
            </CardContent>
          </Card>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} />

      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="p-4 sm:p-6 max-w-6xl mx-auto">
          <PageHeader
            title="Attendance Reports"
            description="Totals and exports across the classes you oversee."
            actions={
              <>
                {selectedSection ? (
                  <Button variant="outline" onClick={() => void handleClassRecordExport()} disabled={classRecordLoading}>
                    {classRecordLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                    Class record
                  </Button>
                ) : null}
                <Button onClick={() => void handleExport()} disabled={exporting}>
                  {exporting ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" /> : <Download className="w-4 h-4" />}
                  Export
                </Button>
              </>
            }
          />

          {user.role === 'teacher' && user.isDepartmentHead ? (
            <div
              role="note"
              className="mb-6 border-l-4 border-maroon bg-white px-4 py-3 text-sm text-zinc-700 shadow-sm dark:border-golden dark:bg-zinc-900 dark:text-zinc-300"
            >
              <span className="font-bold uppercase tracking-wider text-xs text-maroon dark:text-golden">
                {courseScopeActive ? 'Course oversight' : 'Department oversight'}
              </span>
              <p className="mt-1">
                {courseScopeActive
                  ? `Showing attendance for ${
                      user.managesAllCourses
                        ? 'every course'
                        : (user.managedCourses ?? []).length > 0
                          ? `sections of ${(user.managedCourses ?? []).join(', ')}`
                          : 'your own sections (no courses are assigned to you yet)'
                    } only. The server pins every filter to your assigned courses.`
                  : `Showing attendance for ${user.department ?? 'your department'} only. The server pins every filter to your assigned department.`}
              </p>
            </div>
          ) : null}

          {reportError ? (
            <div
              role="alert"
              className="mb-6 flex flex-wrap items-center justify-between gap-3 border-l-4 border-red-500 bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-300"
            >
              <div>
                <p className="font-bold">The report could not be loaded.</p>
                <p className="mt-1 text-xs">{reportError}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setReportRetry((key) => key + 1)}>
                Retry
              </Button>
            </div>
          ) : null}

          <FilterToolbar
            className="mb-4"
            label="Report filters"
            filters={definitions}
            onClearAll={filters.clearAll}
          />

          <div className="mb-6">
            <SummaryStrip
              label="Totals for these filters"
              figures={[
                { label: 'Total records', value: report?.totals.totalRecords ?? 0, tone: 'text-maroon dark:text-golden' },
                { label: 'Present %', value: `${presentPct}%`, tone: 'text-present' },
                { label: 'Late %', value: `${latePct}%`, tone: 'text-maroon dark:text-red-300' },
                { label: 'Incomplete %', value: `${incompletePct}%`, tone: 'text-maroon-dark dark:text-golden' },
                { label: 'Absent %', value: `${absentPct}%`, tone: 'text-maroon-dark dark:text-red-400' },
                { label: 'Pending %', value: `${pendingPct}%`, tone: 'text-zinc-600 dark:text-zinc-400' },
                { label: 'Disputed %', value: `${disputedPct}%`, tone: 'text-amber-700 dark:text-amber-400' },
                { label: 'Excused %', value: `${excusedPct}%`, tone: 'text-golden-ink dark:text-golden-dark' },
              ]}
            />
          </div>

          {/* Charts */}
          <div className="grid sm:grid-cols-2 gap-6 mb-8">
            {/* Donut Chart */}
            <Card>
              <CardContent className="p-6">
                <p className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-4">Attendance Distribution</p>
                <div className="flex flex-col items-center justify-center gap-6 md:flex-row md:gap-8">
                  <svg width="140" height="140" viewBox="0 0 140 140" className="shrink-0">
                    <circle cx="70" cy="70" r="60" fill="none" strokeWidth="20" className="stroke-zinc-200 dark:stroke-zinc-800" />
                    {total.total > 0 && (
                      <>
                        <circle cx="70" cy="70" r="60" fill="none" stroke={brandColors.golden} strokeWidth="20"
                          strokeDasharray={`${(total.present / total.total) * 377} 377`}
                          strokeDashoffset="0"
                          transform="rotate(-90 70 70)"
                          style={{ transition: 'stroke-dasharray 0.5s ease' }}
                        />
                        <circle cx="70" cy="70" r="60" fill="none" stroke={brandColors.maroon} strokeWidth="20"
                          strokeDasharray={`${(total.late / total.total) * 377} 377`}
                          strokeDashoffset={-((total.present / total.total) * 377)}
                          transform="rotate(-90 70 70)"
                          style={{ transition: 'stroke-dasharray 0.5s ease' }}
                        />
                        <circle cx="70" cy="70" r="60" fill="none" stroke={brandColors.maroonDark} strokeWidth="20"
                          strokeDasharray={`${(total.absent / total.total) * 377} 377`}
                          strokeDashoffset={-(((total.present + total.late) / total.total) * 377)}
                          transform="rotate(-90 70 70)"
                          style={{ transition: 'stroke-dasharray 0.5s ease' }}
                        />
                        <circle cx="70" cy="70" r="60" fill="none" stroke={brandColors.chartIncomplete} strokeWidth="20"
                          strokeDasharray={`${(total.incomplete / total.total) * 377} 377`}
                          strokeDashoffset={-(((total.present + total.late + total.absent) / total.total) * 377)}
                          transform="rotate(-90 70 70)"
                          style={{ transition: 'stroke-dasharray 0.5s ease' }}
                        />
                        <circle cx="70" cy="70" r="60" fill="none" stroke={brandColors.chartPending} strokeWidth="20"
                          strokeDasharray={`${(total.pending / total.total) * 377} 377`}
                          strokeDashoffset={-(((total.present + total.late + total.absent + total.incomplete) / total.total) * 377)}
                          transform="rotate(-90 70 70)"
                          style={{ transition: 'stroke-dasharray 0.5s ease' }}
                        />
                        <circle cx="70" cy="70" r="60" fill="none" stroke={brandColors.chartDisputed} strokeWidth="20"
                          strokeDasharray={`${(total.disputed / total.total) * 377} 377`}
                          strokeDashoffset={-(((total.present + total.late + total.absent + total.incomplete + total.pending) / total.total) * 377)}
                          transform="rotate(-90 70 70)"
                          style={{ transition: 'stroke-dasharray 0.5s ease' }}
                        />
                        <circle cx="70" cy="70" r="60" fill="none" stroke={brandColors.goldenDark} strokeWidth="20"
                          strokeDasharray={`${(total.excused / total.total) * 377} 377`}
                          strokeDashoffset={-(((total.present + total.late + total.absent + total.incomplete + total.pending + total.disputed) / total.total) * 377)}
                          transform="rotate(-90 70 70)"
                          style={{ transition: 'stroke-dasharray 0.5s ease' }}
                        />
                      </>
                    )}
                    <text x="70" y="70" textAnchor="middle" dominantBaseline="middle" className="text-lg font-bold fill-zinc-900 dark:fill-zinc-100">{total.total}</text>
                    <text x="70" y="86" textAnchor="middle" dominantBaseline="middle" className="text-xs fill-zinc-500 uppercase tracking-wider">total</text>
                  </svg>
                  <div className="space-y-3">
                    {[
                      { label: 'Present', count: total.present, pct: presentPct, color: brandColors.golden, textColor: 'text-maroon-dark dark:text-golden' },
                      { label: 'Late', count: total.late, pct: latePct, color: brandColors.maroon, textColor: 'text-maroon dark:text-red-300' },
                      { label: 'Incomplete', count: total.incomplete, pct: incompletePct, color: brandColors.chartIncomplete, textColor: 'text-maroon-dark dark:text-golden' },
                      { label: 'Absent', count: total.absent, pct: absentPct, color: brandColors.maroonDark, textColor: 'text-maroon-dark dark:text-red-400' },
                      { label: 'Pending', count: total.pending, pct: pendingPct, color: brandColors.chartPending, textColor: 'text-zinc-500 dark:text-zinc-400' },
                      { label: 'Disputed', count: total.disputed, pct: disputedPct, color: brandColors.chartDisputed, textColor: 'text-amber-600 dark:text-amber-400' },
                      { label: 'Excused', count: total.excused, pct: excusedPct, color: brandColors.goldenDark, textColor: 'text-golden-ink dark:text-golden-dark' },
                    ].map((item) => (
                      <div key={item.label} className="flex items-center gap-3">
                        <div className="w-3 h-3 shrink-0" style={{ backgroundColor: item.color }} />
                        <div>
                          <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">{item.label}</p>
                          <p className={`text-sm font-bold ${item.textColor}`}>{item.count} ({item.pct}%)</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Attendance Rate Bar */}
            <Card>
              <CardContent className="p-6">
                <p className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-2">Attendance Rate</p>
                <p className="text-4xl font-heading font-bold text-present mb-4">{presentPct}%</p>
                <div className="w-full h-6 bg-zinc-200 dark:bg-zinc-800 relative overflow-hidden">
                  <div
                    className="h-full bg-golden transition-all duration-700 ease-out"
                    style={{ width: `${presentPct}%` }}
                  />
                </div>
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mt-2 uppercase tracking-wider">
                  {total.present} of {total.total} records marked present
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-zinc-800 dark:text-zinc-100">Attendance Summary by Section</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50">
                      <th className="text-left px-6 py-3 font-medium text-zinc-500 dark:text-zinc-400">Subject</th>
                      <th className="text-center px-4 py-3 font-medium text-zinc-500 dark:text-zinc-400">Sessions</th>
                      <th className="text-center px-4 py-3 font-medium text-zinc-500 dark:text-zinc-400">Present</th>
                      <th className="text-center px-4 py-3 font-medium text-zinc-500 dark:text-zinc-400">Late</th>
                      <th className="text-center px-4 py-3 font-medium text-zinc-500 dark:text-zinc-400">Incomplete</th>
                      <th className="text-center px-4 py-3 font-medium text-zinc-500 dark:text-zinc-400">Absent</th>
                      <th className="text-center px-4 py-3 font-medium text-zinc-500 dark:text-zinc-400">Pending</th>
                      <th className="text-center px-4 py-3 font-medium text-zinc-500 dark:text-zinc-400">Disputed</th>
                      <th className="text-center px-4 py-3 font-medium text-zinc-500 dark:text-zinc-400">Excused</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedSummaries.map((s) => (
                      <tr key={s.sectionId} className="border-b border-zinc-100 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors">
                        <td className="px-6 py-3 text-zinc-900 dark:text-zinc-100 font-medium">
                          {s.subjectName}
                          {sectionDetail(s.sectionId) ? (
                            <span className="block text-xs font-normal text-zinc-500 dark:text-zinc-400">{sectionDetail(s.sectionId)}</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-center text-zinc-600 dark:text-zinc-400">{s.totalSessions}</td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-none text-xs font-semibold bg-golden text-maroon-dark">{s.present}</span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-none text-xs font-semibold bg-maroon text-white">{s.late}</span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-none text-xs font-semibold border border-dashed border-maroon text-maroon-dark dark:border-golden dark:text-golden">{s.incomplete ?? 0}</span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-none text-xs font-semibold bg-maroon-dark text-golden border border-golden">{s.absent}</span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-none text-xs font-semibold border border-zinc-300 text-zinc-500">{s.pending}</span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-none text-xs font-semibold bg-amber-600 text-white">{s.disputed}</span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-none text-xs font-semibold bg-maroon text-golden border border-golden">{s.excused ?? 0}</span>
                        </td>
                      </tr>
                    ))}
                    {filteredSummaries.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-6 py-8 text-center text-zinc-500 dark:text-zinc-400">
                          {chips.length > 0 || termName
                            ? `No data matching filters: ${[...chips.map((chip) => chip.label), ...(termName ? [`Term: ${termName}`] : [])].join(' · ')}.`
                            : 'No attendance data yet.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {filteredSummaries.length > 0 && (
                <PaginationBar
                  page={safePage}
                  totalPages={totalPages}
                  totalItems={filteredSummaries.length}
                  pageSize={REPORTS_PAGE_SIZE}
                  itemName="sections"
                  onPageChange={setPage}
                  showNumbers
                />
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  )
}

export default function ReportsPage() {
  return (
    <Suspense fallback={null}>
      <ReportsContent />
    </Suspense>
  )
}
