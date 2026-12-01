'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarCheck, Download, FileText, GraduationCap, Hourglass, Layers, Loader2, Percent, Users } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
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
  type AttendanceReportFilters,
  type ReportGroupRow,
  type ReportOverview,
} from '@polycheck/shared'
import { formatDisplayDate, formatSectionHeading, listTerms } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { PageHeader, StatusTabs, SummaryStrip } from '@/components/list/ListParts'
import { OverviewView } from '@/components/attendance-reports/OverviewView'
import { GroupTable, type GroupShow } from '@/components/attendance-reports/GroupTable'
import { ClassMeetingsTable } from '@/components/attendance-reports/ClassMeetingsTable'
import { StudentTable } from '@/components/attendance-reports/StudentTable'
import { percent } from '@/components/attendance-reports/parts'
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
import { signedInAs } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'
import { useRemembered } from '@/lib/remembered'

const FILTER_SCHEMA = {
  term: { defaultValue: '' },
  course: { defaultValue: '' },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  subjectId: { defaultValue: '' },
  sectionId: { defaultValue: '' },
  teacherId: { defaultValue: '' },
  department: { defaultValue: '' },
  mode: { defaultValue: '' },
  view: { defaultValue: '' },
} as const

/** Every filter back to its start; the tab on screen stays. */
const CLEARED = { term: '', course: '', from: '', to: '', subjectId: '', sectionId: '', teacherId: '', department: '', mode: '' }

const CLASS_TYPES = [
  { value: 'in_person', label: 'Face to face' },
  { value: 'online', label: 'Online' },
]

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
  const [user, setUser] = useState<User | null>(signedInAs<User>(canAccessAcademicOversight))
  const [subjects, setSubjects] = useRemembered<Subject[]>('reports:subjects', [])
  const [sections, setSections] = useRemembered<Section[]>('reports:sections', [])
  const [teachers, setTeachers] = useRemembered<Teacher[]>('reports:professors', [])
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
    mode: selectedMode,
    view,
  } = filters.values
  // A shortcut on the overview opens a table already narrowed to what it was about.
  const [sectionShow, setSectionShow] = useState<GroupShow>('')
  const [studentsBelowOnly, setStudentsBelowOnly] = useState(false)
  const { terms, currentTermKey } = useTerms()
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadRetry, setLoadRetry] = useState(0)
  const [reportError, setReportError] = useState<string | null>(null)
  const [reportRetry, setReportRetry] = useState(0)
  const { run, isPending } = useRunMutation()
  const exporting = isPending('export')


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
        // The teacher directory is for administrators only. Department heads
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
  }, [router, loadRetry, setSubjects, setSections, setTeachers])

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
    mode: (selectedMode || undefined) as AttendanceReportFilters['mode'],
  }
  const requestKey = JSON.stringify(request)
  // The last report stays on screen while a changed filter is on its way.
  const [report, setReport] = useRemembered<ReportOverview | null>(`reports:overview:${requestKey}`, null, {
    keepPrevious: true,
  })

  useEffect(() => {
    if (!user) return
    let active = true
    setReportError(null)
    void api
      .getReportOverview(JSON.parse(requestKey) as AttendanceReportFilters)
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
  }, [user, requestKey, reportRetry, setReport])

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

  const professorOptions = useMemo(() => {
    const names = new Map<string, string>()
    for (const section of sections) if (section.teacherName) names.set(section.teacherId, section.teacherName)
    for (const teacher of teachers) names.set(teacher.id, teacher.fullName)
    return [...names].map(([value, label]) => ({ value, label })).sort((left, right) => left.label.localeCompare(right.label))
  }, [sections, teachers])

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
      value: term,
      options: termOptions(termChoices, currentTermKey ?? termChoices[0]?.key ?? null),
      onChange: (value) => filters.setFilters({ term: value, sectionId: '' }),
    },
    {
      kind: 'date',
      id: 'report-date',
      label: 'Date',
      from,
      to,
      onChange: (range) => filters.setFilters(range),
    },
    ...(canFilterCourse
      ? [
          {
            kind: 'select' as const,
            id: 'report-course',
            label: 'Course',
            value: selectedCourse,
            allLabel: 'All courses',
            options: courseOptions.map((value) => ({ value, label: `${value} — ${campusCourseName(value)}` })),
            onChange: (value: string) => filters.setFilters({ course: value, sectionId: '' }),
          },
        ]
      : []),
    ...(professorOptions.length > 1 || selectedTeacher
      ? [
          {
            kind: 'select' as const,
            id: 'report-teacher',
            label: 'Professor',
            value: selectedTeacher,
            allLabel: 'All professors',
            options: professorOptions,
            onChange: (value: string) => filters.setFilters({ teacherId: value, sectionId: '' }),
          },
        ]
      : []),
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
    {
      kind: 'select',
      id: 'report-mode',
      label: 'Class type',
      value: selectedMode,
      allLabel: 'Face to face and online',
      options: CLASS_TYPES,
      onChange: (value) => filters.setFilter('mode', value),
    },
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

  const threshold = report?.thresholdPercent ?? 75
  const totals = report?.totals

  const openRow = (filter: 'sectionId' | 'teacherId' | 'course' | 'subjectId', row: ReportGroupRow) =>
    filters.setFilters({ [filter]: row.key, view: 'classes' })

  const tabs = [
    { value: '', label: 'Overview' },
    { value: 'sections', label: 'Sections', count: report?.bySection.length },
    { value: 'professors', label: 'Professors', count: report?.byProfessor.length },
    { value: 'courses', label: 'Courses', count: report?.byCourse.length },
    { value: 'subjects', label: 'Subjects', count: report?.bySubject.length },
    { value: 'classes', label: 'Class meetings', count: totals ? totals.classesHeld + totals.classesNotStarted : undefined },
    { value: 'students', label: 'Students', count: totals?.students },
  ]

  const covered = report
    ? [
        termName ?? 'All terms',
        from || to ? `${formatDisplayDate(from || report.range.startDate)} to ${formatDisplayDate(to || report.range.endDate)}` : 'all dates',
        ...chips.filter((chip) => !['report-term', 'report-date'].includes(chip.key)).map((chip) => chip.label),
      ].join(' · ')
    : ''

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (!user) return <PageLoading />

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

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Attendance Reports"
            description="How attendance is going across the classes you oversee: totals, trends, every class meeting and every student."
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
                  Export every mark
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
            className="mb-3"
            label="Report filters"
            filters={definitions}
            onClearAll={() => filters.setFilters(CLEARED)}
            showAll
          />
          <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400" role="status">
            {report ? (
              <>
                <span className="font-semibold text-foreground">Showing: </span>
                {covered}
              </>
            ) : (
              'Loading the report…'
            )}
          </p>

          <div className="mb-5">
            <SummaryStrip
              label="Totals for these filters"
              figures={[
                {
                  label: 'Attendance rate',
                  value: totals ? percent(totals.attendanceRate) : '—',
                  caption: totals ? `${totals.attended} of ${totals.counted} counted marks · required ${threshold}%` : undefined,
                  icon: <Percent />,
                  hero: true,
                },
                {
                  label: 'Classes held',
                  value: totals?.classesHeld ?? '—',
                  caption: totals ? `${totals.classesHeldOnline} online · ${totals.classesNotStarted} not started` : undefined,
                  icon: <CalendarCheck />,
                },
                {
                  label: 'Students',
                  value: totals?.students ?? '—',
                  caption: totals ? `${totals.studentsBelowRequired} below ${threshold}%` : undefined,
                  icon: <Users />,
                },
                {
                  label: 'Sections',
                  value: totals?.sections ?? '—',
                  caption: totals ? `${totals.sectionsBelowRequired} below ${threshold}% · ${totals.sectionsWithoutClasses} with no class` : undefined,
                  icon: <Layers />,
                },
                { label: 'Professors', value: totals?.professors ?? '—', icon: <GraduationCap /> },
                {
                  label: 'Marks waiting',
                  value: totals ? totals.pending + totals.disputed : '—',
                  caption: totals ? `${totals.pending} pending · ${totals.disputed} disputed` : undefined,
                  icon: <Hourglass />,
                },
              ]}
            />
          </div>

          <StatusTabs
            label="Report views"
            value={view}
            onChange={(value) => {
              setSectionShow('')
              setStudentsBelowOnly(false)
              filters.setFilter('view', value)
            }}
            tabs={tabs}
            className="mb-4"
          />

          {!report ? (
            reportError ? null : <p role="status" className="py-16 text-center text-sm text-zinc-500">Loading the report…</p>
          ) : view === 'sections' ? (
            <GroupTable key="sections" rows={report.bySection} noun="section" plural="sections" showStudents initialShow={sectionShow} onOpen={(row) => openRow('sectionId', row)} />
          ) : view === 'professors' ? (
            <GroupTable key="professors" rows={report.byProfessor} noun="professor" plural="professors" onOpen={(row) => openRow('teacherId', row)} />
          ) : view === 'courses' ? (
            <GroupTable key="courses" rows={report.byCourse} noun="course" plural="courses" onOpen={(row) => openRow('course', row)} />
          ) : view === 'subjects' ? (
            <GroupTable key="subjects" rows={report.bySubject} noun="subject" plural="subjects" onOpen={(row) => openRow('subjectId', row)} />
          ) : view === 'classes' ? (
            <ClassMeetingsTable filters={request} threshold={threshold} />
          ) : view === 'students' ? (
            <StudentTable filters={request} threshold={threshold} initialBelowOnly={studentsBelowOnly} />
          ) : (
            <OverviewView
              report={report}
              onSections={(show) => {
                setSectionShow(show)
                filters.setFilter('view', 'sections')
              }}
              onStudentsBelow={() => {
                setStudentsBelowOnly(true)
                filters.setFilter('view', 'students')
              }}
            />
          )}
        </div>
      </main>
    </div>
  )
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ReportsContent />
    </Suspense>
  )
}
