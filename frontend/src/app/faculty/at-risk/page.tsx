'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FileWarning, Loader2, RefreshCw } from 'lucide-react'
import {
  GenerateAtRiskReferralSchema,
  type AtRiskPageQuery,
  type AtRiskSort,
  type StudentAtRisk,
  type User,
} from '@polycheck/shared'
import { api, requestUserLogout } from '@/lib/api-client'
import { Sidebar } from '@/components/layout/sidebar'
import { EmptyState, Monogram, RateMeter } from '@/components/visual/visual'
import { Card, CardContent } from '@/components/ui/card'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { NoMatches, PageHeader, ResultsBar, StatusTabs } from '@/components/list/ListParts'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { usePagedList, useSettled } from '@/lib/hooks/use-paged-list'
import {
  EMPTY_FACETS,
  activeFilters,
  effectiveTermKey,
  sectionChoices,
  termOptions,
  termQuery,
  type FilterDefinition,
} from '@/lib/list-filters'
import { formatDisplayDate } from '@polycheck/shared/utils'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/lib/hooks'
import { useNotifications } from '@/lib/notifications'
import { chedNoticeDownloadPath, ReferralQueue } from '@/components/at-risk/ReferralQueue'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { signedInAs, isStaff } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'

const AT_RISK_PAGE_SIZE = 20

const SORT_OPTIONS = [
  { value: '', label: 'Highest risk first' },
  { value: 'name', label: 'Student (A to Z)' },
  { value: 'rate', label: 'Lowest attendance first' },
]

const STANDINGS = ['below_threshold', 'at_risk', 'on_track', 'insufficient_data'] as const

const FILTER_SCHEMA = {
  term: { defaultValue: '' },
  course: { defaultValue: '' },
  sectionId: { defaultValue: '' },
  subjectId: { defaultValue: '' },
  professorId: { defaultValue: '' },
  status: { defaultValue: '', allowed: STANDINGS },
  sort: { defaultValue: '', allowed: ['name', 'rate'] },
  q: { defaultValue: '' },
  page: { defaultValue: '' },
} as const

const STATUS_LABELS: Record<StudentAtRisk['status'], string> = {
  below_threshold: 'Below threshold',
  at_risk: 'At risk',
  on_track: 'On track',
  insufficient_data: 'Insufficient data',
}

const STATUS_CLASSES: Record<StudentAtRisk['status'], string> = {
  below_threshold: 'bg-maroon text-white dark:bg-maroon',
  at_risk: 'bg-golden text-maroon-dark',
  on_track: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  insufficient_data: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
}

/** Rows whose attendance standing has crossed into CHED CMO No. 40 territory (WF-LD7). */
function isNoticeEligible(row: StudentAtRisk): boolean {
  return row.status === 'below_threshold' || row.status === 'at_risk'
}

const REFERRAL_ERROR_MESSAGES: Record<string, string> = {
  referral_active:
    'An active CHED referral already exists for this student in this section.',
  student_not_at_risk:
    'This student is no longer flagged as at risk — refresh the list before issuing another notice.',
}

function describeReferralError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code
  if (code && REFERRAL_ERROR_MESSAGES[code]) return REFERRAL_ERROR_MESSAGES[code]
  return error instanceof Error ? error.message : 'Unable to issue the CHED notice.'
}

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

type AtRiskView = 'list' | 'referrals'

function AtRiskContent() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(signedInAs<User>(isStaff))
  const [view, setView] = useState<AtRiskView>('list')
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { term, course, sectionId, subjectId, professorId, status, sort, q } = filters.values
  const pageNumber = Math.max(1, Number(filters.values.page) || 1)
  const search = useSettled(q)

  // F5: the "Issue CHED notice" confirmation dialog state.
  const { addNotification } = useNotifications()
  const [noticeRow, setNoticeRow] = useState<StudentAtRisk | null>(null)
  const [noticeNote, setNoticeNote] = useState('')
  const [noticeBusy, setNoticeBusy] = useState(false)
  const [noticeError, setNoticeError] = useState('')
  const [referralKey, setReferralKey] = useState(0)

  useEffect(() => {
    const current = api.getCurrentUser()
    // Teachers manage at-risk students for their own sections (backend-scoped);
    // department heads and super admins get department/institution scope.
    if (!current || (current.role !== 'teacher' && current.role !== 'super_admin')) {
      router.replace('/faculty')
      return
    }
    setUser(current)
  }, [router])

  // The server filters, sorts and pages, so every student in scope can be found.
  const query: AtRiskPageQuery | null = user
    ? {
        term: termQuery(term),
        course,
        sectionId,
        subjectId,
        professorId,
        status: (status || undefined) as AtRiskPageQuery['status'],
        sort: (sort || 'risk') as AtRiskSort,
        q: search,
        page: pageNumber,
        pageSize: AT_RISK_PAGE_SIZE,
      }
    : null
  const list = usePagedList(query, (next) => api.getAtRiskPage(next), 'Unable to load at-risk students', 'at-risk')
  const rows = list.data?.items ?? []
  const facets = list.data?.facets ?? EMPTY_FACETS
  const counts = list.data?.statusCounts ?? {}
  const termKey = effectiveTermKey(term, facets.currentTermKey, sectionId)
  const termName = facets.terms.find((item) => item.key === termKey)?.label ?? null
  const threshold = rows[0]?.thresholdPercent
  const everyStanding = STANDINGS.reduce((sum, key) => sum + (counts[key] ?? 0), 0)

  /** A new choice starts at page 1 and drops choices that no longer fit it. */
  const choose = (patch: Partial<Record<keyof typeof FILTER_SCHEMA, string>>) => {
    const next = { ...filters.values, ...patch }
    const fits = sectionChoices(facets, next, effectiveTermKey(next.term, facets.currentTermKey))
    if (!patch.sectionId && next.sectionId && !fits.some((item) => item.value === next.sectionId)) next.sectionId = ''
    filters.setFilters({ ...next, page: patch.page ?? '' })
  }

  const definitions: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'at-risk-term',
      label: 'Term',
      main: true,
      value: term,
      options: termOptions(facets.terms, facets.currentTermKey),
      onChange: (value) => choose({ term: value }),
    },
    {
      kind: 'select',
      id: 'at-risk-course',
      label: 'Course',
      main: true,
      value: course,
      allLabel: 'All courses',
      options: facets.courses,
      onChange: (value) => choose({ course: value }),
    },
    {
      kind: 'select',
      id: 'at-risk-section',
      label: 'Section',
      main: true,
      value: sectionId,
      allLabel: 'All sections',
      options: sectionChoices(facets, { course, subjectId, professorId }, effectiveTermKey(term, facets.currentTermKey)),
      onChange: (value) => choose({ sectionId: value }),
    },
    {
      kind: 'select',
      id: 'at-risk-subject',
      label: 'Subject',
      value: subjectId,
      allLabel: 'All subjects',
      options: facets.subjects,
      onChange: (value) => choose({ subjectId: value }),
    },
    // Only heads and administrators see more than one professor.
    ...(facets.professors.length > 1
      ? [
          {
            kind: 'select' as const,
            id: 'at-risk-professor',
            label: 'Professor',
            value: professorId,
            allLabel: 'All professors',
            options: facets.professors,
            onChange: (value: string) => choose({ professorId: value }),
          },
        ]
      : []),
  ]
  const chips = activeFilters(definitions)
  const filtering = chips.length > 0 || Boolean(q || status)

  const openNoticeDialog = (row: StudentAtRisk) => {
    setNoticeNote('')
    setNoticeError('')
    setNoticeRow(row)
  }

  const closeNoticeDialog = useCallback(() => {
    setNoticeRow(null)
    setNoticeError('')
  }, [])

  const confirmIssueNotice = async () => {
    const row = noticeRow
    if (!row) return
    setNoticeError('')
    const validation = GenerateAtRiskReferralSchema.safeParse({
      studentId: row.studentId,
      sectionId: row.sectionId,
      note: noticeNote.trim() || undefined,
    })
    if (!validation.success) {
      setNoticeError(
        validation.error.issues[0]?.message ?? 'Note must be 500 characters or fewer.',
      )
      return
    }
    setNoticeBusy(true)
    try {
      const referral = await api.generateAtRiskReferral(validation.data)
      addNotification(
        'success',
        'CHED notice issued',
        `The notice of impending drop for ${row.studentName} was generated and downloaded.`,
      )
      closeNoticeDialog()
      setNoticeNote('')
      try {
        const blob = await api.downloadAssistantFile(chedNoticeDownloadPath(referral.id))
        triggerBrowserDownload(blob, 'CHED-Drop-Notice.pdf')
      } catch (downloadCause) {
        addNotification(
          'warning',
          'Notice download failed',
          downloadCause instanceof Error ? downloadCause.message : 'Re-download the notice from the Referrals tab.',
        )
      }
      setReferralKey((current) => current + 1)
      list.reload()
    } catch (cause) {
      setNoticeError(describeReferralError(cause))
    } finally {
      setNoticeBusy(false)
    }
  }

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (!user) return <PageLoading />

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="At-risk students"
            description={
              user.role === 'teacher' && user.isDepartmentHead
                ? user.courseScopeMode === 'course'
                  ? `Students in ${user.managesAllCourses ? 'every course' : ((user.managedCourses ?? []).join(', ') || 'your sections')}, measured against the ${threshold ?? 75}% attendance floor.`
                  : `Students in ${user.department ?? 'your department'}, measured against the ${threshold ?? 75}% attendance floor.`
                : user.role === 'teacher'
                  ? `Students in your sections, measured against the ${threshold ?? 75}% attendance floor.`
                  : `Students in your scope, measured against the ${threshold ?? 75}% attendance floor.`
            }
            actions={
              <Button
                variant="outline"
                onClick={() => {
                  list.reload()
                  setReferralKey((current) => current + 1)
                }}
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                Refresh
              </Button>
            }
          />

          <div className="mb-4 flex gap-2" role="tablist" aria-label="At-risk views">
            {(
              [
                { id: 'list', label: 'Oversight list' },
                { id: 'referrals', label: 'Referrals' },
              ] as const
            ).map((tab) => {
              const selected = view === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setView(tab.id)}
                  className={
                    selected
                      ? 'min-h-10 border border-maroon bg-maroon px-3 py-2 text-sm font-semibold text-white dark:border-golden dark:bg-golden dark:text-maroon-dark'
                      : 'min-h-10 border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-600 transition-colors hover:border-maroon hover:text-maroon dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-golden dark:hover:text-golden'
                  }
                >
                  {tab.label}
                </button>
              )
            })}
          </div>

          {view === 'list' ? (
            <>
              <StatusTabs
                label="Standing"
                className="mb-3"
                value={status}
                onChange={(value) => choose({ status: value })}
                tabs={[
                  { value: '', label: 'All', count: list.data ? everyStanding : undefined },
                  ...STANDINGS.map((key) => ({ value: key, label: STATUS_LABELS[key], count: list.data ? (counts[key] ?? 0) : undefined })),
                ]}
              />
              <FilterToolbar
                label="At-risk filters"
                search={{ id: 'at-risk-search', value: q, onChange: (value) => choose({ q: value }), placeholder: 'Student name or number' }}
                filters={definitions}
                onClearAll={filters.clearAll}
              />
              <ResultsBar
                shown={list.data?.total ?? 0}
                noun="student record"
                busy={list.busy}
                sort={{ id: 'at-risk-sort', value: sort, options: SORT_OPTIONS, onChange: (value) => choose({ sort: value }) }}
              />
              {list.error ? (
                <p
                  role="alert"
                  className="mb-4 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
                >
                  {list.error}
                </p>
              ) : null}
            </>
          ) : null}

          {view === 'referrals' ? (
            <ReferralQueue user={user} refreshKey={referralKey} />
          ) : (
            <Card>
              <CardContent className="p-0">
                {list.loading ? (
                  <div className="p-3">
                    <LoadingSpinner />
                    <p className="sr-only">Loading oversight data…</p>
                  </div>
                ) : rows.length === 0 && filtering ? (
                  <NoMatches
                    things="students"
                    active={chips}
                    search={q}
                    term={termName}
                    onClearAll={filters.clearAll}
                    onAllTerms={() => choose({ term: 'all' })}
                  />
                ) : rows.length === 0 ? (
                  <EmptyState
                    icon={<FileWarning />}
                    title={list.error ? 'The list is unavailable' : 'No students to show yet'}
                    message={
                      list.error ? 'Use Refresh to try again.' : `Students appear once classes${termName ? ` in ${termName}` : ''} have enrolled students.`
                    }
                  >
                    {!list.error && termName ? (
                      <Button variant="outline" onClick={() => choose({ term: 'all' })}>
                        Show all terms
                      </Button>
                    ) : null}
                  </EmptyState>
                ) : (
                  <>
                    {/* Phone layout: stacked rows from the same oversight data */}
                    <div className="divide-y divide-zinc-100 md:hidden dark:divide-zinc-800/60">
                      {rows.map((row) => (
                        <div key={`${row.sectionId}:${row.studentId}`} className="space-y-3 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-3">
                              <Monogram name={row.studentName} />
                              <div className="min-w-0">
                                <p className="font-semibold text-zinc-800 dark:text-zinc-100">{row.studentName}</p>
                                <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                                  {row.studentNumber ?? '—'}
                                </p>
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1">
                              <span
                                className={`inline-block px-2 py-1 text-xs font-bold uppercase tracking-wider ${STATUS_CLASSES[row.status]}`}
                              >
                                {STATUS_LABELS[row.status]}
                              </span>
                              {row.absencesBeforeBelowThreshold === 0 ? (
                                <span
                                  data-testid="impending-drop"
                                  className="inline-block bg-golden px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-maroon-dark"
                                >
                                  Impending drop
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="min-w-0 text-xs text-zinc-600 dark:text-zinc-300">
                            <p className="font-medium">{row.subjectName}</p>
                            <p className="text-zinc-500 dark:text-zinc-400">
                              {row.sectionName} · {row.professorName}
                            </p>
                          </div>
                          <dl className="grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <dt className="text-xs uppercase tracking-wider text-zinc-400">Rate</dt>
                              <dd className="mt-0.5 font-semibold text-zinc-800 dark:text-zinc-100">
                                {row.attendanceRate === null ? '—' : `${row.attendanceRate}%`}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-xs uppercase tracking-wider text-zinc-400">Absences left</dt>
                              <dd className="mt-0.5 text-zinc-600 dark:text-zinc-300">
                                {row.absencesBeforeBelowThreshold ?? '—'}
                              </dd>
                            </div>
                            <div className="col-span-2">
                              <dt className="text-xs uppercase tracking-wider text-zinc-400">Last absence</dt>
                              <dd className="mt-0.5 text-zinc-600 dark:text-zinc-300">
                                {row.lastAbsenceDate ? formatDisplayDate(row.lastAbsenceDate) : '—'}
                              </dd>
                            </div>
                          </dl>
                          {isNoticeEligible(row) ? (
                            <Button
                              variant="outline"
                              size="sm"
                              className="min-h-11"
                              onClick={() => openNoticeDialog(row)}
                            >
                              <FileWarning className="h-4 w-4" aria-hidden />
                              Issue CHED notice
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-zinc-200 text-xs uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                          <tr>
                            <th className="px-5 py-3">Student</th>
                            <th className="px-5 py-3">Section</th>
                            <th className="px-5 py-3">Professor</th>
                            <th className="px-5 py-3">Rate</th>
                            <th className="px-5 py-3">Status</th>
                            <th className="px-5 py-3">Absences left</th>
                            <th className="px-5 py-3">Last absence</th>
                            <th className="px-5 py-3 text-right">CHED notice</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((row) => (
                            <tr
                              key={`${row.sectionId}:${row.studentId}`}
                              className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/60"
                            >
                              <td className="px-5 py-3">
                                <div className="flex items-center gap-3">
                                  <Monogram name={row.studentName} size="sm" />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-zinc-800 dark:text-zinc-100">{row.studentName}</p>
                                    <p className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                                      {row.studentNumber ?? '—'}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-5 py-3 text-zinc-600 dark:text-zinc-300">
                                <p>{row.subjectName}</p>
                                <p className="text-xs text-zinc-500 dark:text-zinc-400">{row.sectionName}</p>
                              </td>
                              <td className="px-5 py-3 text-zinc-600 dark:text-zinc-300">{row.professorName}</td>
                              <td className="px-5 py-3 font-semibold text-zinc-800 dark:text-zinc-100">
                                {row.attendanceRate === null ? '—' : `${row.attendanceRate}%`}
                                {row.attendanceRate === null ? null : (
                                  <RateMeter
                                    rate={row.attendanceRate}
                                    className="mt-1.5 w-24"
                                    fillClassName={row.status === 'on_track' ? undefined : 'bg-golden-dark dark:bg-golden-dark'}
                                  />
                                )}
                              </td>
                              <td className="px-5 py-3">
                                <span
                                  className={`inline-block px-2 py-1 text-xs font-bold uppercase tracking-wider ${STATUS_CLASSES[row.status]}`}
                                >
                                  {STATUS_LABELS[row.status]}
                                </span>
                                {row.absencesBeforeBelowThreshold === 0 ? (
                                  <span
                                    data-testid="impending-drop"
                                    className="mt-1 block w-fit bg-golden px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-maroon-dark"
                                  >
                                    Impending drop
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-5 py-3 text-zinc-600 dark:text-zinc-300">
                                {row.absencesBeforeBelowThreshold ?? '—'}
                              </td>
                              <td className="px-5 py-3 text-zinc-600 dark:text-zinc-300">
                                {row.lastAbsenceDate ? formatDisplayDate(row.lastAbsenceDate) : '—'}
                              </td>
                              <td className="px-5 py-3 text-right">
                                {isNoticeEligible(row) ? (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openNoticeDialog(row)}
                                    aria-label={`Issue CHED notice for ${row.studentName}`}
                                  >
                                    <FileWarning className="h-3.5 w-3.5" aria-hidden />
                                    Issue
                                  </Button>
                                ) : (
                                  <span className="text-zinc-300 dark:text-zinc-700">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <PaginationBar
                      page={list.data?.page ?? 1}
                      totalPages={list.data?.totalPages ?? 1}
                      totalItems={list.data?.total ?? 0}
                      pageSize={AT_RISK_PAGE_SIZE}
                      itemName="student records"
                      onPageChange={(next) => choose({ page: next === 1 ? '' : String(next) })}
                      showNumbers
                    />
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </main>

      <Dialog
        open={Boolean(noticeRow)}
        onOpenChange={(open) => {
          if (!open && !noticeBusy) closeNoticeDialog()
        }}
      >
        <DialogContent className="w-[92vw] max-h-[90vh] overflow-y-auto max-w-md dark:border-golden/15 dark:bg-surface-dark">
          <DialogHeader>
            <DialogTitle className="dark:text-white">Issue CHED notice</DialogTitle>
            <DialogDescription>
              Generates the official Notice of Impending Drop (CHED CMO No. 40, Art. V §21) slip,
              downloads it for the student record, and alerts the department head.
            </DialogDescription>
          </DialogHeader>

          {noticeRow ? (
            <div className="mt-2 space-y-4">
              <div className="space-y-1 border-b border-zinc-200 pb-3 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
                <p>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100">Student:</span>{' '}
                  {noticeRow.studentName}
                  {noticeRow.studentNumber ? ` (${noticeRow.studentNumber})` : ''}
                </p>
                <p>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100">Section:</span>{' '}
                  {noticeRow.subjectName} · {noticeRow.sectionName}
                </p>
                <p>
                  <span className="font-bold text-zinc-900 dark:text-zinc-100">Standing:</span>{' '}
                  {noticeRow.attendanceRate === null ? '—' : `${noticeRow.attendanceRate}%`} of the{' '}
                  {noticeRow.thresholdPercent}% floor
                  {noticeRow.absencesBeforeBelowThreshold === 0 ? ' — threshold reached' : ''}
                </p>
              </div>

              <div>
                <label
                  htmlFor="ched-note"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-widest text-zinc-500"
                >
                  Note <span className="font-medium normal-case tracking-normal text-zinc-400">(optional)</span>
                </label>
                <textarea
                  id="ched-note"
                  rows={4}
                  maxLength={500}
                  value={noticeNote}
                  onChange={(event) => setNoticeNote(event.target.value)}
                  placeholder="e.g. Fourth consecutive absence verified against the class record; advising guidance counseling."
                  aria-invalid={Boolean(noticeError)}
                  aria-describedby={noticeError ? 'ched-note-error' : undefined}
                  className="w-full resize-none border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none transition-colors focus:border-maroon focus:ring-2 focus:ring-maroon/30 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
                <p className="mt-1 text-right text-xs font-bold uppercase tracking-wider text-zinc-400">
                  {noticeNote.trim().length}/500
                </p>
              </div>

              {noticeError ? (
                <div
                  role="alert"
                  id="ched-note-error"
                  className="border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-600 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400"
                >
                  {noticeError}
                </div>
              ) : null}

              <div className="flex flex-wrap justify-end gap-3 pt-2">
                <DialogClose asChild>
                  <Button variant="outline" disabled={noticeBusy}>
                    Cancel
                  </Button>
                </DialogClose>
                <Button
                  onClick={() => void confirmIssueNotice()}
                  disabled={noticeBusy}
                  className="rounded-none bg-maroon text-white text-xs font-bold uppercase tracking-widest hover:bg-maroon-dark"
                >
                  {noticeBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                  ) : (
                    <FileWarning className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {noticeBusy ? 'Generating…' : 'Generate notice'}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function AtRiskStudentsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <AtRiskContent />
    </Suspense>
  )
}
