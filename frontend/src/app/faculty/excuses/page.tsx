'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle, FileCheck2, ImageOff, RefreshCw, XCircle } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import type {
  AttendanceRecord,
  ExcusePageQuery,
  ExcuseReason,
  ReviewSort,
  ReviewState,
  Section,
  Subject,
  User,
} from '@polycheck/shared'
import { formatDateTime, formatDisplayDate, formatSectionHeading, formatTimeRange } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { EmptyState, Monogram } from '@/components/visual/visual'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import ExcuseStatusBadge from '@/components/ExcuseStatusBadge'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { NoMatches, PageHeader, ResultsBar, StatusTabs } from '@/components/list/ListParts'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { usePagedList, useSettled } from '@/lib/hooks/use-paged-list'
import { EMPTY_FACETS, activeFilters, sectionChoices, type FilterDefinition } from '@/lib/list-filters'
import { EXCUSE_REASON_LABELS } from '@/lib/excuse'
import { resolveEvidenceUrl } from '@/lib/evidence-url'
import { useNotifications } from '@/lib/notifications'
import { LoadingSpinner } from '@/lib/hooks'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { signedInAs, isStaff } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'

const EXCUSES_PER_PAGE = 20

// A review queue starts on every term: work waiting from an earlier term must not be hidden.
const FILTER_SCHEMA = {
  state: { defaultValue: 'pending', allowed: ['pending', 'resolved'] },
  term: { defaultValue: 'all' },
  subjectId: { defaultValue: '' },
  sectionId: { defaultValue: '' },
  reason: { defaultValue: '' },
  evidence: { defaultValue: '', allowed: ['with', 'without'] },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  q: { defaultValue: '' },
  sort: { defaultValue: '', allowed: ['oldest', 'student'] },
  page: { defaultValue: '' },
} as const

const SORT_OPTIONS = [
  { value: '', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'student', label: 'Student (A to Z)' },
]

/** The queue sends each record with the class meeting it belongs to. */
type QueuedExcuse = AttendanceRecord & {
  session?: { date: string; startTime: string; endTime: string; subjectName: string }
}

const classTime = (record: QueuedExcuse) =>
  record.session
    ? `${formatDisplayDate(record.session.date)} · ${formatTimeRange(record.session.startTime, record.session.endTime)}`
    : formatDateTime(record.timestamp)

function ExcusesContent() {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { term, subjectId, sectionId, reason, evidence, from, to, q, sort } = filters.values
  const state = filters.values.state as ReviewState
  const pageNumber = Math.max(1, Number(filters.values.page) || 1)
  const search = useSettled(q)

  const [user, setUser] = useState<User | null>(signedInAs<User>(isStaff))
  const [sections, setSections] = useState<Section[]>([])
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [selected, setSelected] = useState<QueuedExcuse | null>(null)
  const [note, setNote] = useState('')
  const [deciding, setDeciding] = useState(false)
  const [decisionError, setDecisionError] = useState('')
  const [evidenceFailed, setEvidenceFailed] = useState(false)

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/faculty')
      return
    }
    setUser(cu)
    const fetchOptions = async () => {
      try {
        const [nextSections, nextSubjects] = await Promise.all([api.getSections(), api.getSubjects()])
        setSections(nextSections)
        setSubjects(nextSubjects)
      } catch {
        // The queue still renders; labels fall back to record fields.
      }
    }
    void fetchOptions()
  }, [router])

  // The server filters, counts and pages the queue, so an old request is still found.
  const query: ExcusePageQuery | null = user
    ? {
        state,
        term,
        subjectId,
        sectionId,
        reason: (reason || undefined) as ExcuseReason | undefined,
        evidence: (evidence || undefined) as ExcusePageQuery['evidence'],
        from,
        to,
        q: search,
        sort: (sort || 'newest') as ReviewSort,
        page: pageNumber,
        pageSize: EXCUSES_PER_PAGE,
      }
    : null
  const list = usePagedList(query, (next) => api.getExcusePage(next), 'The excuse queue could not load.', 'excuses')
  const records = (list.data?.items ?? []) as QueuedExcuse[]
  const facets = list.data?.facets ?? EMPTY_FACETS
  const counts = list.data?.statusCounts

  const sectionMap = useMemo(() => new Map(sections.map((section) => [section.id, section])), [sections])
  const subjectMap = useMemo(() => new Map(subjects.map((subject) => [subject.id, subject])), [subjects])

  const choose = (patch: Partial<Record<keyof typeof FILTER_SCHEMA, string>>) =>
    filters.setFilters({ ...patch, page: patch.page ?? '' })
  const clearFilters = () =>
    choose({ term: 'all', subjectId: '', sectionId: '', reason: '', evidence: '', from: '', to: '', q: '' })

  const termChoice = term === 'all' ? null : term === 'current' ? facets.currentTermKey : term
  const definitions: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'excuse-section',
      label: 'Section',
      main: true,
      value: sectionId,
      allLabel: 'All sections',
      options: sectionChoices(facets, { subjectId }, termChoice),
      onChange: (value) => choose({ sectionId: value }),
    },
    { kind: 'date', id: 'excuse-date', label: 'Date', main: true, from, to, onChange: (range) => choose(range) },
    {
      kind: 'select',
      id: 'excuse-term',
      label: 'Term',
      value: term === 'all' ? '' : term,
      allLabel: 'All terms',
      options: facets.terms.map((item) => ({ value: item.key, label: item.label })),
      onChange: (value) => choose({ term: value || 'all', sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'excuse-subject',
      label: 'Subject',
      value: subjectId,
      allLabel: 'All subjects',
      options: facets.subjects,
      onChange: (value) => choose({ subjectId: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'excuse-reason',
      label: 'Reason',
      value: reason,
      allLabel: 'Any reason',
      options: Object.entries(EXCUSE_REASON_LABELS).map(([value, label]) => ({ value, label })),
      onChange: (value) => choose({ reason: value }),
    },
    {
      kind: 'select',
      id: 'excuse-evidence',
      label: 'Evidence',
      value: evidence,
      allLabel: 'With or without',
      options: [
        { value: 'with', label: 'With a photo' },
        { value: 'without', label: 'Without a photo' },
      ],
      onChange: (value) => choose({ evidence: value }),
    },
  ]
  const chips = activeFilters(definitions)

  const classLabel = (record: QueuedExcuse) => {
    const section = sectionMap.get(record.sectionId)
    const subject = section ? subjectMap.get(section.subjectId) : undefined
    return [subject?.name ?? record.session?.subjectName, section ? formatSectionHeading(section) : undefined]
      .filter(Boolean)
      .join(' · ')
  }

  const openRecord = (record: QueuedExcuse) => {
    setSelected(record)
    setNote('')
    setDecisionError('')
    setEvidenceFailed(false)
  }

  const handleDecision = async (decision: 'approve' | 'reject') => {
    if (!selected || user?.role !== 'teacher') return
    const prompt =
      decision === 'approve'
        ? `Approve ${selected.studentName}'s excuse? The record will be marked Excused.`
        : `Reject ${selected.studentName}'s excuse? The original attendance status stays unchanged.`
    if (!window.confirm(prompt)) return
    setDeciding(true)
    setDecisionError('')
    try {
      await api.decideExcuse(selected.id, decision, note.trim() || undefined)
      addNotification(
        decision === 'approve' ? 'success' : 'info',
        decision === 'approve' ? 'Excuse Approved' : 'Excuse Rejected',
        `${selected.studentName}'s excuse was ${decision === 'approve' ? 'approved' : 'rejected'}.`,
      )
      setSelected(null)
      list.reload()
    } catch (cause) {
      setDecisionError(cause instanceof Error ? cause.message : 'The decision could not be saved.')
    } finally {
      setDeciding(false)
    }
  }

  if (!user) return <PageLoading />

  const isTeacher = user.role === 'teacher'
  const selectedSection = selected ? sectionMap.get(selected.sectionId) : undefined
  const selectedSubject = selectedSection ? subjectMap.get(selectedSection.subjectId) : undefined
  const evidenceUrl = selected ? resolveEvidenceUrl(selected.excuseEvidencePath) : null

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-zinc-100 dark:bg-brand-black">
      <Sidebar user={user} onLogout={() => { void requestUserLogout().then((outcome) => { if (outcome.loggedOut) router.push('/') }) }} />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Excuse Requests"
            description={
              counts
                ? isTeacher
                  ? `${counts.pending} awaiting review, ${counts.resolved} resolved`
                  : `${counts.pending} pending, ${counts.resolved} resolved · read-only oversight`
                : 'Requests to excuse an absence or a late mark.'
            }
          />

          <StatusTabs
            label="Excuse status"
            className="mb-3"
            value={state}
            onChange={(value) => choose({ state: value })}
            tabs={[
              { value: 'pending', label: 'Pending', count: counts?.pending },
              { value: 'resolved', label: 'Resolved', count: counts?.resolved },
            ]}
          />
          <FilterToolbar
            label="Excuse filters"
            search={{
              id: 'excuse-search',
              value: q,
              onChange: (value) => choose({ q: value }),
              placeholder: 'Student name, number or subject',
            }}
            filters={definitions}
            onClearAll={clearFilters}
          />
          <ResultsBar
            shown={list.data?.total ?? 0}
            noun="request"
            busy={list.busy}
            sort={{ id: 'excuse-sort', value: sort, options: SORT_OPTIONS, onChange: (value) => choose({ sort: value }) }}
          />

          {list.error ? (
            <Card className="rounded-none">
              <CardContent className="flex flex-col items-center gap-3 p-12 text-center">
                <p role="alert" className="text-sm text-red-600 dark:text-red-400">{list.error}</p>
                <Button variant="outline" size="sm" onClick={list.reload}>
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                  Retry
                </Button>
              </CardContent>
            </Card>
          ) : list.loading ? (
            <LoadingSpinner className="py-16" />
          ) : records.length === 0 ? (
            chips.length > 0 || q ? (
              <NoMatches things="requests" active={chips} search={q} onClearAll={clearFilters} />
            ) : (
              <EmptyState
                icon={<FileCheck2 />}
                title={`No ${state} excuses`}
                message="Excuse requests from students appear here with their reason and any photo they attached."
                className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
              />
            )
          ) : (
            <>
              <ul className="divide-y divide-zinc-200 border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                {records.map((record) => (
                  <li key={record.id} className="reveal lift-row flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                    <Monogram name={record.studentName} />
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="break-words text-sm font-bold text-foreground">{record.studentName}</p>
                      <p className="break-words text-sm text-zinc-700 dark:text-zinc-300">{classLabel(record)}</p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">{classTime(record)}</p>
                      <p className="mt-1.5 inline-block border border-maroon/25 bg-maroon/[0.06] px-2 py-0.5 text-xs font-bold text-maroon dark:border-golden/35 dark:bg-golden/10 dark:text-golden">
                        {record.excuseReason ? EXCUSE_REASON_LABELS[record.excuseReason] : 'Excuse'}
                      </p>
                      <p className="line-clamp-1 text-xs text-zinc-500 dark:text-zinc-400">
                        {record.excuseDescription ?? 'No description provided.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {record.excuseStatus ? <ExcuseStatusBadge status={record.excuseStatus} /> : null}
                      <Button
                        size="sm"
                        variant={record.excuseStatus === 'requested' ? 'default' : 'outline'}
                        className="max-md:min-h-11"
                        onClick={() => openRecord(record)}
                        aria-label={`Review excuse request from ${record.studentName}`}
                      >
                        {record.excuseStatus === 'requested' && isTeacher ? 'Review' : 'View'}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <PaginationBar
                page={list.data?.page ?? 1}
                totalPages={list.data?.totalPages ?? 1}
                totalItems={list.data?.total ?? 0}
                pageSize={EXCUSES_PER_PAGE}
                itemName="requests"
                onPageChange={(next) => choose({ page: next === 1 ? '' : String(next) })}
                showNumbers
              />
            </>
          )}
        </div>
      </main>

      <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open && !deciding) setSelected(null) }}>
        <DialogContent className="w-[92vw] max-h-[90vh] max-w-md overflow-y-auto dark:bg-surface-dark dark:border-golden/15 p-6 sm:p-8">
          {selected ? (
            <>
              <DialogHeader className="items-center text-center">
                <FileCheck2 className="w-10 h-10 text-maroon dark:text-golden mx-auto mb-3" aria-hidden="true" />
                <DialogTitle className="dark:text-white">
                  {selected.excuseStatus === 'requested' ? 'Review Excuse' : 'Excuse Archive'}
                </DialogTitle>
                <DialogDescription className="font-semibold text-maroon dark:text-golden">
                  {selected.studentName}
                </DialogDescription>
              </DialogHeader>

              <div className="bg-zinc-50 dark:bg-brand-black border border-zinc-200 dark:border-zinc-800 p-4 mb-4 space-y-2 text-sm rounded-none">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-500 dark:text-zinc-400">Status</span>
                  {selected.excuseStatus ? <ExcuseStatusBadge status={selected.excuseStatus} /> : null}
                </div>
                <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                  <span className="shrink-0 sm:w-20 text-zinc-500 dark:text-zinc-400">Subject</span>
                  <span className="dark:text-zinc-300">{selectedSubject?.name ?? 'Unknown'}</span>
                </div>
                <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                  <span className="shrink-0 sm:w-20 text-zinc-500 dark:text-zinc-400">Section</span>
                  <span className="dark:text-zinc-300">{selectedSection ? `Section ${selectedSection.section}` : 'Unknown'}</span>
                </div>
                <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                  <span className="shrink-0 sm:w-20 text-zinc-500 dark:text-zinc-400">Session</span>
                  <span className="dark:text-zinc-300">{classTime(selected)}</span>
                </div>
                <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                  <span className="shrink-0 sm:w-20 text-zinc-500 dark:text-zinc-400">Reason</span>
                  <span className="font-bold text-maroon dark:text-golden">
                    {selected.excuseReason ? EXCUSE_REASON_LABELS[selected.excuseReason] : 'Unknown'}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                  <span className="shrink-0 sm:w-20 text-zinc-500 dark:text-zinc-400">Details</span>
                  <span className="dark:text-zinc-300">{selected.excuseDescription ?? 'No description provided.'}</span>
                </div>
                {selected.excuseReviewedAt ? (
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                    <span className="shrink-0 sm:w-20 text-zinc-500 dark:text-zinc-400">Reviewed</span>
                    <span className="dark:text-zinc-300">{formatDateTime(selected.excuseReviewedAt)}</span>
                  </div>
                ) : null}
                {selected.excuseReviewNote ? (
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                    <span className="shrink-0 sm:w-20 text-zinc-500 dark:text-zinc-400">Note</span>
                    <span className="dark:text-zinc-300">{selected.excuseReviewNote}</span>
                  </div>
                ) : null}
              </div>

              <div className="mb-4">
                <p className="mb-1.5 text-xs font-bold uppercase tracking-widest text-zinc-500">Evidence</p>
                {evidenceUrl && !evidenceFailed ? (
                  <div className="space-y-1">
                    <a
                      href={evidenceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-brand-black"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={evidenceUrl}
                        alt={`Evidence attached to ${selected.studentName}'s excuse`}
                        className="mx-auto max-h-56 w-full object-contain"
                        onError={() => setEvidenceFailed(true)}
                      />
                    </a>
                    <a
                      href={evidenceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-bold uppercase tracking-wider text-maroon hover:underline dark:text-golden"
                    >
                      Open full size
                    </a>
                  </div>
                ) : selected.excuseEvidencePath ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Evidence is attached but cannot be previewed in this browser.
                  </p>
                ) : (
                  <p className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                    <ImageOff className="w-3.5 h-3.5" aria-hidden="true" />
                    No photo attached
                  </p>
                )}
              </div>

              {isTeacher && selected.excuseStatus === 'requested' ? (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="excuse-decision-note" className="mb-1.5 block text-xs font-bold uppercase tracking-widest text-zinc-500">
                      Note to student <span className="font-medium normal-case tracking-normal text-zinc-400">(optional)</span>
                    </label>
                    <textarea
                      id="excuse-decision-note"
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      rows={2}
                      maxLength={500}
                      placeholder="Explain the decision…"
                      className="w-full resize-none rounded-none border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none transition-colors focus:border-maroon focus:ring-2 focus:ring-maroon/30 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                    />
                  </div>
                  {decisionError ? (
                    <p role="alert" className="border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-600 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400">
                      {decisionError}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      className="flex-1 rounded-none bg-green-600 text-white hover:bg-green-700"
                      disabled={deciding}
                      onClick={() => void handleDecision('approve')}
                    >
                      <CheckCircle className="w-4 h-4" aria-hidden="true" />
                      Approve
                    </Button>
                    <Button
                      variant="destructive"
                      className="flex-1 rounded-none"
                      disabled={deciding}
                      onClick={() => void handleDecision('reject')}
                    >
                      <XCircle className="w-4 h-4" aria-hidden="true" />
                      Reject
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mb-4 border border-zinc-200 bg-zinc-100 px-3 py-3 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:bg-brand-black dark:text-zinc-400">
                  {selected.excuseStatus === 'requested'
                    ? 'Read-only oversight. The assigned professor reviews this request.'
                    : 'This request has been decided and logged in history.'}
                </div>
              )}

              <Button
                variant="ghost"
                className="w-full rounded-none text-zinc-500 dark:text-zinc-400"
                onClick={() => setSelected(null)}
                disabled={deciding}
              >
                Close
              </Button>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function ExcusesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ExcusesContent />
    </Suspense>
  )
}

