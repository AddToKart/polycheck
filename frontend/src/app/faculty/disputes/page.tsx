'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Gavel, CheckCircle, XCircle, ChevronDown, ChevronUp, History } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import type { User, AttendanceRecord, Subject, Section, Session, DisputePageQuery, DisputeReason, ReviewSort, ReviewState } from '@polycheck/shared'
import { formatDateTime, formatDisplayDate, formatSectionHeading, formatTimeRange } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { EmptyState, Monogram } from '@/components/visual/visual'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { NoMatches, PageHeader, ResultsBar, StatusTabs } from '@/components/list/ListParts'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useNotifications } from '@/lib/notifications'
import { ErrorDisplay, LoadingSpinner } from '@/lib/hooks'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { usePagedList, useSettled } from '@/lib/hooks/use-paged-list'
import { EMPTY_FACETS, activeFilters, sectionChoices, type FilterDefinition } from '@/lib/list-filters'
import { useRunMutation } from '@/lib/run-mutation'
import { DISPUTE_LABELS, disputeReasonIcon, disputeReasonLabel } from '@/lib/dispute-reasons'
import { capitalizeStatus, disputePreviousStatusOf } from '@/lib/dispute-resolution'
import { SecurityDisputeBadge } from './security-dispute-badge'
import { DisputeTimeline } from '@/components/disputes/DisputeTimeline'
import { MeetingTimeForRecord } from '@/components/meetings/MeetingTimeForRecord'
import { signedInAs, isStaff } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'

const DISPUTES_PER_PAGE = 20

// A review queue starts on every term: work waiting from an earlier term must not be hidden.
const FILTER_SCHEMA = {
  state: { defaultValue: 'pending', allowed: ['pending', 'resolved'] },
  term: { defaultValue: 'all' },
  subjectId: { defaultValue: '' },
  sectionId: { defaultValue: '' },
  reason: { defaultValue: '' },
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

export default function DisputesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <DisputesContent />
    </Suspense>
  )
}

function DisputesContent() {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { term, subjectId, sectionId, reason, from, to, q, sort } = filters.values
  const state = filters.values.state as ReviewState
  const pageNumber = Math.max(1, Number(filters.values.page) || 1)
  const search = useSettled(q)
  const [user, setUser] = useState<User | null>(signedInAs<User>(isStaff))
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [allSections, setAllSections] = useState<Section[]>([])
  const [allSessions, setAllSessions] = useState<Session[]>([])
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null)

  // Forensic timeline collapsible — defaults open for every dispute drawer.
  const [timelineOpen, setTimelineOpen] = useState(true)
  const { run, isPending } = useRunMutation()
  const resolving = isPending('resolve')

  const openDispute = (record: AttendanceRecord) => {
    setSelectedRecord(record)
    setTimelineOpen(true)
  }

  useEffect(() => {
    let active = true
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(cu)
    // Names and class times shown beside each dispute. The queue works without them.
    void Promise.all([api.getSubjects(), api.getSections(), api.getSessions()])
      .then(([subjectsData, sectionsData, sessionsData]) => {
        if (!active) return
        setSubjects(subjectsData)
        setAllSections(sectionsData)
        setAllSessions(sessionsData)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [router])

  // The server filters, counts and pages the queue, so an old dispute is still found.
  const query: DisputePageQuery | null = user
    ? {
        state,
        term,
        subjectId,
        sectionId,
        reason: (reason || undefined) as DisputeReason | undefined,
        from,
        to,
        q: search,
        sort: (sort || 'newest') as ReviewSort,
        page: pageNumber,
        pageSize: DISPUTES_PER_PAGE,
      }
    : null
  const list = usePagedList(query, (next) => api.getDisputePage(next), 'Unable to load disputes', 'disputes')
  const records = list.data?.items ?? []
  const facets = list.data?.facets ?? EMPTY_FACETS
  const counts = list.data?.statusCounts

  const handleResolve = async (resolution: 'accept' | 'reject' | 'override', newStatus?: 'present' | 'late' | 'absent') => {
    if (!selectedRecord) return
    const record = selectedRecord
    await run(
      'resolve',
      () => api.resolveDispute(record.id, resolution, newStatus),
      {
        errorTitle: 'Could not resolve dispute',
        onSuccess: (resolved) => {
          // WEB-08: the resolve response is authoritative — a reject restores
          // `disputePreviousStatus` (often `late`), so the toast must read the
          // returned status, never a hardcoded `absent`.
          const status = resolved?.status ?? newStatus ?? (resolution === 'accept' ? 'present' : 'absent')
          list.reload()
          setSelectedRecord(null)

          if (resolution === 'accept') {
            addNotification('success', 'Dispute Resolved', `${record.studentName}'s record accepted as ${capitalizeStatus(status)}`)
          } else if (resolution === 'reject') {
            addNotification('info', 'Dispute Resolved', `${record.studentName}'s record rejected as ${capitalizeStatus(status)}`)
          } else if (resolution === 'override' && newStatus) {
            addNotification('info', 'Dispute Overridden', `${record.studentName} set to ${capitalizeStatus(status)}`)
          }
        },
      },
    )
  }

  const confirmReject = () => {
    if (!selectedRecord || resolving) return
    // The backend restores the pre-dispute status on reject; describe that
    // truth instead of assuming Absent.
    const restored = disputePreviousStatusOf(selectedRecord)
    if (confirm(`Are you sure you want to reject ${selectedRecord.studentName}'s dispute? This will restore their status to ${capitalizeStatus(restored)}.`)) {
      void handleResolve('reject')
    }
  }

  // Lookup maps
  const subjectMap = useMemo(() => {
    const map = new Map<string, Subject>()
    for (const s of subjects) map.set(s.id, s)
    return map
  }, [subjects])

  const sectionMap = useMemo(() => {
    const map = new Map<string, Section>()
    for (const s of allSections) map.set(s.id, s)
    return map
  }, [allSections])

  const sessionMap = useMemo(() => {
    const map = new Map<string, Session>()
    for (const s of allSessions) map.set(s.id, s)
    return map
  }, [allSessions])

  const choose = (patch: Partial<Record<keyof typeof FILTER_SCHEMA, string>>) =>
    filters.setFilters({ ...patch, page: patch.page ?? '' })
  const clearFilters = () => choose({ term: 'all', subjectId: '', sectionId: '', reason: '', from: '', to: '', q: '' })

  const termChoice = term === 'all' ? null : term === 'current' ? facets.currentTermKey : term
  const definitions: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'dispute-section',
      label: 'Section',
      main: true,
      value: sectionId,
      allLabel: 'All sections',
      options: sectionChoices(facets, { subjectId }, termChoice),
      onChange: (value) => choose({ sectionId: value }),
    },
    {
      kind: 'date',
      id: 'dispute-date',
      label: 'Date',
      main: true,
      from,
      to,
      onChange: (range) => choose(range),
    },
    {
      kind: 'select',
      id: 'dispute-term',
      label: 'Term',
      value: term === 'all' ? '' : term,
      allLabel: 'All terms',
      options: facets.terms.map((item) => ({ value: item.key, label: item.label })),
      onChange: (value) => choose({ term: value || 'all', sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'dispute-subject',
      label: 'Subject',
      value: subjectId,
      allLabel: 'All subjects',
      options: facets.subjects,
      onChange: (value) => choose({ subjectId: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'dispute-reason',
      label: 'Reason',
      value: reason,
      allLabel: 'Any reason',
      options: Object.entries(DISPUTE_LABELS)
        .map(([value, label]) => ({ value, label }))
        .sort((left, right) => left.label.localeCompare(right.label)),
      onChange: (value) => choose({ reason: value }),
    },
  ]
  const chips = activeFilters(definitions)

  /** "Software Engineering · Section A · BSIT" and when the class met. */
  const describe = (record: AttendanceRecord) => {
    const section = sectionMap.get(record.sectionId)
    const subject = section ? subjectMap.get(section.subjectId) : undefined
    const session = sessionMap.get(record.sessionId)
    return {
      classLabel: [subject?.name, section ? formatSectionHeading(section) : undefined].filter(Boolean).join(' · '),
      when: session
        ? `${formatDisplayDate(session.date)} · ${formatTimeRange(session.startTime, session.endTime)}`
        : formatDateTime(record.timestamp),
    }
  }

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (!user) return <PageLoading />

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Disputed Records"
            description={counts ? `${counts.pending} pending, ${counts.resolved} resolved` : 'Attendance a student or the system has questioned.'}
          />

          <StatusTabs
            label="Dispute status"
            className="mb-3"
            value={state}
            onChange={(value) => choose({ state: value })}
            tabs={[
              { value: 'pending', label: 'Pending', count: counts?.pending },
              { value: 'resolved', label: 'Resolved', count: counts?.resolved },
            ]}
          />
          <FilterToolbar
            label="Dispute filters"
            search={{
              id: 'dispute-search',
              value: q,
              onChange: (value) => choose({ q: value }),
              placeholder: 'Student name, number or subject',
            }}
            filters={definitions}
            onClearAll={clearFilters}
          />
          <ResultsBar
            shown={list.data?.total ?? 0}
            noun="dispute"
            busy={list.busy}
            sort={{ id: 'dispute-sort', value: sort, options: SORT_OPTIONS, onChange: (value) => choose({ sort: value }) }}
          />

          {list.error ? (
            <Card className="rounded-none">
              <CardContent className="p-8">
                <ErrorDisplay message={list.error} onRetry={list.reload} />
              </CardContent>
            </Card>
          ) : list.loading ? (
            <div className="flex justify-center py-16">
              <LoadingSpinner size="lg" />
            </div>
          ) : records.length === 0 ? (
            chips.length > 0 || q ? (
              <NoMatches things="disputes" active={chips} search={q} onClearAll={clearFilters} />
            ) : (
              <EmptyState
                icon={<CheckCircle />}
                title={`No ${state} disputes`}
                message={
                  state === 'pending'
                    ? 'Nothing is waiting on you. A student’s report or a check-in that fails a rule appears here.'
                    : 'Disputes you decide are kept here with their history.'
                }
                className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
              />
            )
          ) : (
            <>
              <ul className="divide-y divide-zinc-200 border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                {records.map((record) => {
                  const Icon = disputeReasonIcon(record.disputeReason)
                  const detail = describe(record)
                  return (
                    <li key={record.id} className="reveal lift-row flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                      <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
                        <Monogram name={record.studentName} />
                        <div className="min-w-0">
                          <p className="break-words text-sm font-bold text-foreground">{record.studentName}</p>
                          {detail.classLabel ? (
                            <p className="break-words text-sm text-zinc-700 dark:text-zinc-300">{detail.classLabel}</p>
                          ) : null}
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">{detail.when}</p>
                          <p className="mt-1.5 inline-flex items-center gap-1.5 border border-maroon/25 bg-maroon/[0.06] px-2 py-0.5 text-xs font-bold text-maroon dark:border-golden/35 dark:bg-golden/10 dark:text-golden">
                            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {disputeReasonLabel(record.disputeReason)}
                          </p>
                          <SecurityDisputeBadge reason={record.disputeReason} />
                          {record.notes ? (
                            <p className="mt-1 line-clamp-2 text-xs text-zinc-500 dark:text-zinc-400">{record.notes}</p>
                          ) : null}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant={record.disputeResolved ? 'outline' : 'default'}
                        className="max-md:min-h-11"
                        onClick={() => openDispute(record)}
                        aria-label={`${record.disputeResolved ? 'View' : 'Review'} dispute from ${record.studentName}`}
                      >
                        {record.disputeResolved ? 'View' : 'Review'}
                      </Button>
                    </li>
                  )
                })}
              </ul>
              <PaginationBar
                page={list.data?.page ?? 1}
                totalPages={list.data?.totalPages ?? 1}
                totalItems={list.data?.total ?? 0}
                pageSize={DISPUTES_PER_PAGE}
                itemName="disputes"
                onPageChange={(next) => choose({ page: next === 1 ? '' : String(next) })}
                showNumbers
              />
            </>
          )}
        </div>
      </main>

      <Dialog
        open={Boolean(selectedRecord)}
        onOpenChange={(open) => {
          if (!open) setSelectedRecord(null)
        }}
      >
        <DialogContent className="w-[92vw] max-h-[92vh] overflow-y-auto max-w-md dark:bg-surface-dark dark:border-golden/15 p-6 sm:p-8">
          {selectedRecord && (
            <>
            <DialogHeader className="items-center text-center">
            <Gavel className="w-10 h-10 text-maroon dark:text-golden mx-auto mb-3" />
            <DialogTitle className="dark:text-white">
              {selectedRecord.disputeResolved ? 'Dispute Archive' : 'Review Dispute'}
            </DialogTitle>
            <DialogDescription className="font-semibold text-maroon dark:text-golden">{selectedRecord.studentName}</DialogDescription>
            </DialogHeader>

            {(() => {
              const rSec = sectionMap.get(selectedRecord.sectionId)
              const rSubj = rSec ? subjectMap.get(rSec.subjectId) : undefined
              const rSess = sessionMap.get(selectedRecord.sessionId)
              return (
                <div className="bg-zinc-50 dark:bg-brand-black border border-zinc-200 dark:border-zinc-800 p-4 mb-4 space-y-2 text-sm rounded-none">
                  {selectedRecord.disputeResolved && (
                    <div className="flex gap-2 pb-2 mb-2 border-b border-zinc-200 dark:border-zinc-800 items-center">
                      <CheckCircle className="w-4 h-4 text-green-500 shrink-0" />
                      <span className="text-xs font-bold text-green-600 dark:text-golden">
                        RESOLVED AS {selectedRecord.status.toUpperCase()}
                      </span>
                    </div>
                  )}
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-start sm:gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 shrink-0 sm:w-16 sm:pt-0.5">Reason:</span>
                    <div className="space-y-1">
                      <span className="text-maroon dark:text-golden font-bold block">{disputeReasonLabel(selectedRecord.disputeReason)}</span>
                      <SecurityDisputeBadge reason={selectedRecord.disputeReason} />
                    </div>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 shrink-0 sm:w-16">Subject:</span>
                    <span className="min-w-0 break-words dark:text-zinc-300">{rSubj ? rSubj.name : 'Unknown'}</span>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 shrink-0 sm:w-16">Section:</span>
                    <span className="min-w-0 break-words dark:text-zinc-300">Section {rSec ? rSec.section : 'Unknown'}</span>
                  </div>
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400 shrink-0 sm:w-16">Session:</span>
                    <span className="min-w-0 break-words dark:text-zinc-300">{rSess ? `${formatDisplayDate(rSess.date)} · ${formatTimeRange(rSess.startTime, rSess.endTime)}` : formatDateTime(selectedRecord.timestamp)}</span>
                  </div>
                  {selectedRecord.notes && (
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                      <span className="text-zinc-500 dark:text-zinc-400 shrink-0 sm:w-16">Notes:</span>
                      <span className="min-w-0 break-words dark:text-zinc-300">{selectedRecord.notes}</span>
                    </div>
                  )}
                </div>
              )
            })()}

            {user.role === 'teacher' ? (
              <MeetingTimeForRecord sessionId={selectedRecord.sessionId} studentId={selectedRecord.studentId} />
            ) : null}

            {/* Forensic timeline (F8, WF-LD10) — advisory recommendations; the
                Accept/Reject/Override actions below stay fully manual. */}
            <section className="mb-4 rounded-none border border-zinc-200 dark:border-golden/15">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
                onClick={() => setTimelineOpen((value) => !value)}
                aria-expanded={timelineOpen}
                aria-controls="forensic-timeline-panel"
              >
                <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">
                  <History className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Forensic timeline
                </span>
                {timelineOpen ? (
                  <ChevronUp className="w-4 h-4 shrink-0 text-zinc-400 dark:text-zinc-500" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0 text-zinc-400 dark:text-zinc-500" aria-hidden="true" />
                )}
              </button>
              {timelineOpen && selectedRecord && (
                <div id="forensic-timeline-panel" className="border-t border-zinc-200 px-4 pb-4 pt-3 dark:border-zinc-800">
                  <DisputeTimeline recordId={selectedRecord.id} open={timelineOpen} />
                </div>
              )}
            </section>

            {!selectedRecord.disputeResolved && user.role === 'teacher' ? (
              <>
                <p className="text-xs uppercase tracking-[0.5px] text-zinc-500 dark:text-zinc-400 mb-3">What would you like to do?</p>

                <Button className="w-full bg-green-600 hover:bg-green-700 text-white flex items-center gap-2 mb-2 rounded-none" disabled={resolving} onClick={() => handleResolve('accept')}>
                  <CheckCircle className="w-4 h-4" /> Accept — Mark as Present
                </Button>

                <Button className="w-full bg-red-500 hover:bg-red-600 text-white flex items-center gap-2 mb-4 rounded-none" disabled={resolving} onClick={confirmReject}>
                  <XCircle className="w-4 h-4" /> Reject — Restore to {capitalizeStatus(disputePreviousStatusOf(selectedRecord))}
                </Button>

                <p className="text-xs uppercase tracking-[0.5px] text-zinc-500 dark:text-zinc-400 mb-2">Or override to:</p>
                <div className="flex flex-wrap gap-2 mb-4">
                  {(['present', 'late', 'absent'] as const).map((s) => (
                    <Button key={s} variant="outline" className="flex-1 rounded-none" disabled={resolving} onClick={() => handleResolve('override', s)}>
                      {s.charAt(0).toUpperCase() + s.slice(1)}
                    </Button>
                  ))}
                </div>
              </>
            ) : (
              <div className="text-center py-3 bg-zinc-100 dark:bg-brand-black border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400 mb-4 rounded-none">
                {selectedRecord.disputeResolved
                  ? 'This dispute has been resolved and logged in history.'
                  : 'This dispute is awaiting action from the assigned professor.'}
              </div>
            )}

            <Button variant="ghost" className="w-full text-zinc-500 dark:text-zinc-400 rounded-none" onClick={() => setSelectedRecord(null)}>
              {selectedRecord.disputeResolved ? 'Close' : 'Cancel'}
            </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
