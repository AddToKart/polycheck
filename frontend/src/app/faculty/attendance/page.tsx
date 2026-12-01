'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { api, requestUserLogout } from '@/lib/api-client'
import {
  formatCampusDate,
  type AttendanceReport,
  type AttendanceReportFilters,
  type Section,
  type Subject,
  type User,
} from '@polycheck/shared'
import { formatSectionHeading, listTerms } from '@polycheck/shared/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sidebar } from '@/components/layout/sidebar'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { PageLoading } from '@/components/layout/PageLoading'
import { useRemembered } from '@/lib/remembered'
import { NoMatches, PageHeader, ResultsBar, SummaryStrip } from '@/components/list/ListParts'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { useTerms } from '@/lib/hooks/use-terms'
import { useSettled } from '@/lib/hooks/use-paged-list'
import {
  activeFilters,
  effectiveTermKey,
  sectionInTerm,
  termOptions,
  termQuery,
  type FilterDefinition,
} from '@/lib/list-filters'
import { useNotifications } from '@/lib/notifications'
import { Download, ChevronRight, RefreshCw } from 'lucide-react'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { matchesQuery } from '@/lib/list-search'
import { FiguresSkeleton, RateMeter, RowsSkeleton } from '@/components/visual/visual'

const ATTENDANCE_PAGE_SIZE = 10

/** A zero fades back, so the marks that did happen stand out. */
const quietZero = (value: number) => (value === 0 ? 'opacity-25' : '')

function SectionRate({ marks }: { marks: { present: number; late: number; absent: number; incomplete?: number } }) {
  const counted = marks.present + marks.late + marks.absent + (marks.incomplete ?? 0)
  if (counted === 0) return null
  const rate = Math.round(((marks.present + marks.late) / counted) * 100)
  return (
    <span className="mt-1.5 flex max-w-52 items-center gap-2">
      <RateMeter rate={rate} className="flex-1" />
      <span className="text-xs font-bold tabular-nums text-foreground">{rate}% attended</span>
    </span>
  )
}

const MARKS = ['present', 'late', 'incomplete', 'absent', 'excused', 'pending', 'disputed'] as const
type Mark = (typeof MARKS)[number]

const MARK_LABELS: Record<Mark, string> = {
  present: 'Present',
  late: 'Late',
  incomplete: 'Incomplete',
  absent: 'Absent',
  excused: 'Excused',
  pending: 'Pending',
  disputed: 'Disputed',
}

const MARK_TONES: Record<Mark, string> = {
  present: 'text-present',
  late: 'text-maroon dark:text-red-300',
  incomplete: 'text-maroon-dark dark:text-golden',
  absent: 'text-maroon-dark dark:text-red-400',
  excused: 'text-golden-ink dark:text-golden-dark',
  pending: 'text-zinc-600 dark:text-zinc-400',
  disputed: 'text-amber-700 dark:text-amber-400',
}

const FILTER_SCHEMA = {
  term: { defaultValue: '' },
  subjectId: { defaultValue: '' },
  sectionId: { defaultValue: '' },
  course: { defaultValue: '' },
  mark: { defaultValue: '', allowed: MARKS },
  rate: { defaultValue: '', allowed: ['below'] },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  q: { defaultValue: '' },
  sort: { defaultValue: '', allowed: ['rate', 'absences', 'subject'] },
} as const

const SORT_OPTIONS = [
  { value: '', label: 'Subject order' },
  { value: 'rate', label: 'Lowest attendance first' },
  { value: 'absences', label: 'Most absences first' },
  { value: 'subject', label: 'Subject (A to Z)' },
]

/** Share of counted marks that were present or late; sections with none sort last. */
function attendedShare(summary: { present: number; late: number; absent: number; incomplete?: number }) {
  const counted = summary.present + summary.late + summary.absent + (summary.incomplete ?? 0)
  return counted === 0 ? Number.POSITIVE_INFINITY : (summary.present + summary.late) / counted
}

function AttendanceOverviewContent() {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { term, subjectId, sectionId, course, mark, rate, from, to, q, sort } = filters.values
  const { terms, currentTermKey } = useTerms()

  const [user, setUser] = useState<User | null>(() => api.getCurrentUser())
  const [subjects, setSubjects] = useRemembered<Subject[]>('attendance:subjects', [])
  const [sections, setSections] = useRemembered<Section[]>('attendance:sections', [])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retryKey, setRetryKey] = useState(0)
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [term, subjectId, sectionId, course, mark, rate, from, to, q, sort])

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(cu)
    const fetchOptions = async () => {
      try {
        const [nextSubjects, nextSections] = await Promise.all([api.getSubjects(), api.getSections()])
        setSubjects(nextSubjects)
        setSections(nextSections)
      } catch {
        // The report remains usable; filter selects simply stay empty.
      }
    }
    void fetchOptions()
  }, [router, setSections, setSubjects])

  const request = useMemo<AttendanceReportFilters>(
    () => ({
      // An empty choice is the current term; a chosen section is shown whatever its term.
      term: term || (sectionId ? 'all' : termQuery(term)),
      startDate: from || undefined,
      endDate: to || undefined,
      subjectId: subjectId || undefined,
      sectionId: sectionId || undefined,
      course: course || undefined,
    }),
    [term, from, to, subjectId, sectionId, course],
  )
  const requestKey = useSettled(JSON.stringify(request), 150)
  // The last answer stays on screen while a changed filter is on its way.
  const [report, setReport, reportKnown] = useRemembered<AttendanceReport | null>(
    `attendance:report:${requestKey}`,
    null,
    { keepPrevious: true },
  )

  useEffect(() => {
    if (!user) return
    let active = true
    setLoading(true)
    setError('')
    void api
      .getAttendanceReport(JSON.parse(requestKey) as AttendanceReportFilters)
      .then((nextReport) => {
        if (active) setReport(nextReport)
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'The attendance report could not load.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [user, requestKey, retryKey, setReport])

  const subjectMap = useMemo(() => new Map(subjects.map((subject) => [subject.id, subject])), [subjects])
  const sectionMap = useMemo(() => new Map(sections.map((section) => [section.id, section])), [sections])

  const termChoices = terms.length > 0 ? terms : listTerms(sections.map((section) => section.semester))
  const termKey = effectiveTermKey(term, currentTermKey, sectionId)
  const termName = termChoices.find((item) => item.key === termKey)?.label ?? null
  const termSections = useMemo(
    () => sections.filter((section) => sectionInTerm(section.semester, termKey)),
    [sections, termKey],
  )

  const subjectOptions = useMemo(
    () =>
      subjects
        .filter((subject) => termSections.length === 0 || termSections.some((section) => section.subjectId === subject.id))
        .map((subject) => ({ value: subject.id, label: `${subject.name} (${subject.code})` })),
    [subjects, termSections],
  )

  const sectionOptions = useMemo(
    () =>
      termSections
        .filter((section) => (!subjectId || section.subjectId === subjectId) && (!course || section.course === course))
        .map((section) => {
          const subject = subjectMap.get(section.subjectId)
          return {
            value: section.id,
            label: `${formatSectionHeading(section)}${subject ? ` · ${subject.code}` : ''}`,
          }
        })
        .sort((left, right) => left.label.localeCompare(right.label)),
    [termSections, subjectId, course, subjectMap],
  )

  const courseOptions = useMemo(
    () =>
      [...new Set(termSections.flatMap((section) => (section.course ? [section.course] : [])))]
        .sort()
        .map((value) => ({ value, label: value })),
    [termSections],
  )

  const threshold = report?.thresholdPercent ?? 75
  const summaries = useMemo(() => {
    const matched = (report?.summaries ?? []).filter((summary) => {
      if (mark && !(summary[mark as Mark] ?? 0)) return false
      const share = attendedShare(summary)
      if (rate === 'below' && !(share * 100 < threshold)) return false
      const section = sections.find((item) => item.id === summary.sectionId)
      const subject = subjects.find((item) => item.id === section?.subjectId)
      return matchesQuery(q, [
        summary.subjectName,
        subject?.code,
        section ? `Section ${section.section} ${section.course ?? ''}` : undefined,
      ])
    })
    if (sort === 'rate') return [...matched].sort((a, b) => attendedShare(a) - attendedShare(b))
    if (sort === 'absences') return [...matched].sort((a, b) => b.absent - a.absent)
    if (sort === 'subject') return [...matched].sort((a, b) => a.subjectName.localeCompare(b.subjectName))
    return matched
  }, [report, mark, rate, threshold, q, sort, sections, subjects])
  const totalPages = Math.max(1, Math.ceil(summaries.length / ATTENDANCE_PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedSummaries = useMemo(
    () => summaries.slice((safePage - 1) * ATTENDANCE_PAGE_SIZE, safePage * ATTENDANCE_PAGE_SIZE),
    [summaries, safePage]
  )

  if (!user) return <PageLoading />
  /** Nothing to show yet: not even a remembered or earlier answer. */
  const firstLoad = !reportKnown && !error
  const totals = report?.totals ?? {
    totalRecords: 0,
    totalSessions: 0,
    present: 0,
    late: 0,
    absent: 0,
    pending: 0,
    disputed: 0,
    excused: 0,
    incomplete: 0,
  }

  const definitions: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'attendance-term',
      label: 'Term',
      main: true,
      value: term,
      options: termOptions(termChoices, currentTermKey ?? termChoices[0]?.key ?? null),
      onChange: (value) => filters.setFilters({ term: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'attendance-section',
      label: 'Section',
      main: true,
      value: sectionId,
      allLabel: 'All sections',
      options: sectionOptions,
      onChange: (value) => filters.setFilter('sectionId', value),
    },
    {
      kind: 'date',
      id: 'attendance-date',
      label: 'Date',
      main: true,
      from,
      to,
      onChange: (range) => filters.setFilters(range),
    },
    {
      kind: 'select',
      id: 'attendance-subject',
      label: 'Subject',
      value: subjectId,
      allLabel: 'All subjects',
      options: subjectOptions,
      onChange: (value) => filters.setFilters({ subjectId: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'attendance-course',
      label: 'Course',
      value: course,
      allLabel: 'All courses',
      options: courseOptions,
      onChange: (value) => filters.setFilters({ course: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'attendance-mark',
      label: 'Has marks of',
      value: mark,
      allLabel: 'Any mark',
      options: MARKS.map((value) => ({ value, label: MARK_LABELS[value] })),
      onChange: (value) => filters.setFilter('mark', value),
    },
    {
      kind: 'select',
      id: 'attendance-rate',
      label: 'Attendance rate',
      value: rate,
      allLabel: 'Any rate',
      options: [{ value: 'below', label: `Sections below ${threshold}%` }],
      onChange: (value) => filters.setFilter('rate', value),
    },
  ]
  const chips = activeFilters(definitions)

  const handleExport = async () => {
    try {
      // Every record matching the term, class and date filters, followed by the filters used.
      const csv = await api.exportAttendanceCsv({ ...request, startDate: request.startDate, endDate: request.endDate })
      const used = [
        `Term: ${termName ?? 'All terms'}`,
        ...chips.filter((chip) => !['attendance-term', 'attendance-mark', 'attendance-rate'].includes(chip.key)).map((chip) => chip.label),
      ]
      const quote = (value: string) => `"${value.replaceAll('"', '""')}"`
      const blob = new Blob([`${csv}\n\n${['Filters used', ...used].map(quote).join('\n')}`], { type: 'text/csv' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `attendance-${formatCampusDate()}.csv`
      a.click()
      URL.revokeObjectURL(url)
    } catch (cause) {
      addNotification(
        'error',
        'Export Failed',
        cause instanceof Error ? cause.message : 'The attendance CSV could not be generated.',
      )
    }
  }

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Attendance Overview"
            description="Marks by class section."
            actions={
              <Button data-tour="faculty-export" onClick={handleExport} variant="outline">
                <Download className="w-4 h-4" />
                Export CSV
              </Button>
            }
          />

          <FilterToolbar
            className="mb-3"
            label="Attendance filters"
            search={{
              id: 'attendance-search',
              value: q,
              onChange: (value) => filters.setFilter('q', value),
              placeholder: 'Subject or section',
            }}
            filters={definitions}
            onClearAll={filters.clearAll}
          />

          {error ? (
            <div
              role="alert"
              className="mb-3 flex flex-col gap-3 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 sm:flex-row sm:items-center sm:justify-between dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
            >
              <span>{error}</span>
              <Button variant="outline" size="sm" onClick={() => setRetryKey((key) => key + 1)}>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                Retry
              </Button>
            </div>
          ) : null}

          {firstLoad ? (
            <div role="status" data-tour-loading className="mb-4 space-y-4">
              <span className="sr-only">Loading</span>
              <FiguresSkeleton />
              <RowsSkeleton rows={5} />
            </div>
          ) : (
          <>
          <SummaryStrip
            label="Totals for these filters"
            figures={[
              { label: 'Sessions', value: totals.totalSessions },
              ...MARKS.map((key) => ({
                label: MARK_LABELS[key],
                value: totals[key] ?? 0,
                // Each figure's bar is its share of every mark shown.
                meter: ((totals[key] ?? 0) / Math.max(1, MARKS.reduce((sum, mark) => sum + (totals[mark] ?? 0), 0))) * 100,
                tone: MARK_TONES[key],
                selected: mark === key,
                onSelect: () => filters.setFilter('mark', mark === key ? '' : key),
              })),
            ]}
          />

          <ResultsBar
            shown={summaries.length}
            total={report?.summaries.length}
            noun="section"
            busy={loading}
            sort={{
              id: 'attendance-sort',
              value: sort,
              options: SORT_OPTIONS,
              onChange: (value) => filters.setFilter('sort', value),
            }}
          />

          {/* By Subject Table */}
          <div className="border border-zinc-300 bg-white dark:border-zinc-800 dark:bg-zinc-900/40">
            <p className="px-6 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
              By section. Choose a row to see its students.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/20">
                    <th className="text-left px-6 py-3 text-xs font-bold uppercase tracking-wider text-zinc-400">Subject</th>
                    <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-zinc-400">Sessions</th>
                    <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-maroon-dark dark:text-golden">Present</th>
                    <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-maroon dark:text-red-300">Late</th>
                    <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-maroon-dark dark:text-golden">Incomplete</th>
                    <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-maroon-dark dark:text-red-400">Absent</th>
                    <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-maroon dark:text-golden">Excused</th>
                    <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Pending</th>
                    <th className="text-center px-4 py-3 text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">Disputed</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {pagedSummaries.map((s) => {
                    const section = sectionMap.get(s.sectionId)
                    return (
                      <tr
                        key={s.sectionId}
                        className="border-b border-zinc-200/80 dark:border-zinc-800 hover:bg-zinc-50/80 dark:hover:bg-zinc-800/50 transition-colors group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/40 dark:focus-visible:ring-golden/40"
                        onClick={() => router.push(`/faculty/sections/${s.sectionId}`)}
                        tabIndex={0}
                        aria-label={`View ${s.subjectName} section ${section?.section ?? ''} attendance`}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            router.push(`/faculty/sections/${s.sectionId}`)
                          }
                        }}
                      >
                        <td className="px-6 py-4">
                          <p className="font-bold text-foreground group-hover:text-maroon dark:group-hover:text-golden transition-colors">
                            {s.subjectName}
                          </p>
                          <p className="text-xs text-zinc-400 mt-0.5">
                            {section
                              ? formatSectionHeading(section)
                              : `Section ${s.sectionId.slice(-3).toUpperCase()}`}
                            {section?.room ? ` · ${section.room}` : ''}
                          </p>
                          <SectionRate marks={s} />
                        </td>
                        <td className="px-4 py-4 text-center text-zinc-600 dark:text-zinc-400 font-medium">{s.totalSessions}</td>
                        <td className="px-4 py-4 text-center">
                          <Badge variant="present" className={quietZero(s.present)}>{s.present}</Badge>
                        </td>
                        <td className="px-4 py-4 text-center">
                          <Badge variant="late" className={quietZero(s.late)}>{s.late}</Badge>
                        </td>
                        <td className="px-4 py-4 text-center">
                          <span className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold border border-dashed border-maroon text-maroon-dark dark:border-golden dark:text-golden ${quietZero(s.incomplete ?? 0)}`}>
                            {s.incomplete ?? 0}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-center">
                          <Badge variant="absent" className={quietZero(s.absent)}>{s.absent}</Badge>
                        </td>
                        <td className="px-4 py-4 text-center">
                          <Badge variant="excused" className={quietZero(s.excused ?? 0)}>{s.excused ?? 0}</Badge>
                        </td>
                        <td className="px-4 py-4 text-center">
                          <Badge variant="pending" className={quietZero(s.pending)}>{s.pending}</Badge>
                        </td>
                        <td className="px-4 py-4 text-center">
                          <Badge className={`bg-amber-600 text-white dark:bg-amber-500 dark:text-maroon-dark ${quietZero(s.disputed)}`}>{s.disputed}</Badge>
                        </td>
                        <td className="px-4 py-4 text-right">
                          <ChevronRight className="w-4 h-4 text-zinc-300 dark:text-zinc-600 group-hover:text-maroon dark:group-hover:text-golden transition-colors ml-auto" />
                        </td>
                      </tr>
                    )
                  })}
                  {summaries.length === 0 && (loading || !(chips.length > 0 || q || termName)) && (
                    <tr>
                      <td colSpan={9} className="px-6 py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                        {loading ? 'Loading attendance data…' : 'No attendance data available.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {!loading && summaries.length === 0 && (chips.length > 0 || q || termName) ? (
              <NoMatches
                things="sections"
                active={chips}
                search={q}
                term={termName}
                onClearAll={filters.clearAll}
                onAllTerms={() => filters.setFilter('term', 'all')}
              />
            ) : null}
            {summaries.length > 0 && (
              <PaginationBar
                page={safePage}
                totalPages={totalPages}
                totalItems={summaries.length}
                pageSize={ATTENDANCE_PAGE_SIZE}
                itemName="sections"
                onPageChange={setPage}
                showNumbers
                className="bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800"
              />
            )}
          </div>
          </>
          )}
        </div>
      </main>
    </div>
  )
}

export default function AttendanceOverviewPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <AttendanceOverviewContent />
    </Suspense>
  )
}

