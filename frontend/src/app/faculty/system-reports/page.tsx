'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import type {
  ReportCategory,
  ReportSeverity,
  ReportStatus,
  SystemReport,
  SystemReportFilters,
  SystemReportStats,
} from '@polycheck/shared'
import { REPORT_CATEGORY_LABELS, REPORT_SEVERITY_LABELS, REPORT_STATUS_LABELS } from '@polycheck/shared'
import { canAccessItOperations } from '@polycheck/shared'
import { api, ApiHttpError, requestUserLogout } from '@/lib/api-client'
import { API_BASE } from '@/lib/api-config'
import { Sidebar } from '@/components/layout/sidebar'
import { useRemembered } from '@/lib/remembered'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { NoMatches, PageHeader, ResultsBar, SummaryStrip } from '@/components/list/ListParts'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { useNotifications } from '@/lib/notifications'
import { LoadingSpinner } from '@/lib/hooks'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { usePagedList, useSettled } from '@/lib/hooks/use-paged-list'
import { activeFilters, type FilterDefinition, type Option } from '@/lib/list-filters'
import { formatDateTime, formatDisplayDate } from '@polycheck/shared/utils'
import {
  CATEGORY_FILTER_OPTIONS,
  REPORT_STAT_CARDS,
  ROLE_FILTER_OPTIONS,
  SEVERITY_FILTER_OPTIONS,
  STATUS_FILTER_OPTIONS,
  describeTelemetry,
  severityBadgeClass,
  statusBadgeClass,
} from '@/components/reports/system-reports-helpers'
import { PageLoading } from '@/components/layout/PageLoading'
import { signedInAs } from '@/lib/signed-in'

const PAGE_SIZE = 25

const FILTER_SCHEMA = {
  q: { defaultValue: '' },
  status: { defaultValue: '' },
  category: { defaultValue: '' },
  severity: { defaultValue: '' },
  role: { defaultValue: '', allowed: ['student', 'teacher'] },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  page: { defaultValue: '' },
} as const

const choices = (options: readonly Option[]): Option[] => options.filter((option) => option.value !== '')

type CockpitUser = ReturnType<typeof api.getCurrentUser> & { scope?: string | null }

function SystemReportsContent() {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const [user, setUser] = useState<CockpitUser | null>(signedInAs<CockpitUser>(canAccessItOperations))
  const [stats, setStats] = useRemembered<SystemReportStats | null>('issue-reports:totals', null)
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { q, status, category, severity, role, from, to } = filters.values
  const pageNumber = Math.max(1, Number(filters.values.page) || 1)
  const search = useSettled(q)
  const [detail, setDetail] = useState<SystemReport | null>(null)
  const [nextStatus, setNextStatus] = useState<ReportStatus>('in_review')
  const [adminNotes, setAdminNotes] = useState('')
  const [savingStatus, setSavingStatus] = useState(false)

  useEffect(() => {
    const syncUser = () => {
      const current = api.getCurrentUser()
      if (!current || !canAccessItOperations(current)) {
        router.replace('/faculty')
        return
      }
      setUser(current)
    }
    syncUser()
    window.addEventListener('polycheck-auth-changed', syncUser)
    return () => window.removeEventListener('polycheck-auth-changed', syncUser)
  }, [router])

  const query: SystemReportFilters | null = user
    ? {
        search: search.trim() || undefined,
        status: (status || undefined) as ReportStatus | undefined,
        category: (category || undefined) as ReportCategory | undefined,
        severity: (severity || undefined) as ReportSeverity | undefined,
        role: (role || undefined) as SystemReportFilters['role'],
        startDate: from || undefined,
        endDate: to || undefined,
        limit: PAGE_SIZE,
        offset: (pageNumber - 1) * PAGE_SIZE,
      }
    : null
  const list = usePagedList(query, (next) => api.getSystemReports(next), 'Unable to load system reports.', 'issue-reports')
  const reports = list.data?.data ?? []
  const total = list.data?.total ?? 0

  const [statsKey, setStatsKey] = useState(0)
  useEffect(() => {
    if (!user) return
    let active = true
    Promise.resolve()
      .then(() => api.getSystemReportStats())
      .then((next) => active && setStats(next))
      // The list still works without the totals.
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [user, statsKey, setStats])

  const refresh = () => {
    list.reload()
    setStatsKey((key) => key + 1)
  }

  const choose = (patch: Partial<Record<keyof typeof FILTER_SCHEMA, string>>) =>
    filters.setFilters({ ...patch, page: patch.page ?? '' })

  const definitions: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'report-filter-status',
      label: 'Status',
      main: true,
      value: status,
      allLabel: 'All statuses',
      options: choices(STATUS_FILTER_OPTIONS),
      onChange: (value) => choose({ status: value }),
    },
    {
      kind: 'select',
      id: 'report-filter-category',
      label: 'Category',
      main: true,
      value: category,
      allLabel: 'All categories',
      options: choices(CATEGORY_FILTER_OPTIONS),
      onChange: (value) => choose({ category: value }),
    },
    { kind: 'date', id: 'report-filter-date', label: 'Date', main: true, from, to, onChange: (range) => choose(range) },
    {
      kind: 'select',
      id: 'report-filter-severity',
      label: 'Severity',
      value: severity,
      allLabel: 'All severities',
      options: choices(SEVERITY_FILTER_OPTIONS),
      onChange: (value) => choose({ severity: value }),
    },
    {
      kind: 'select',
      id: 'report-filter-role',
      label: 'Sent by',
      value: role,
      allLabel: 'Students and professors',
      options: choices(ROLE_FILTER_OPTIONS),
      onChange: (value) => choose({ role: value }),
    },
  ]
  const chips = activeFilters(definitions)

  const openDetail = (report: SystemReport) => {
    setDetail(report)
    setNextStatus(report.status)
    setAdminNotes(report.adminNotes ?? '')
  }

  const saveStatus = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!detail) return
    setSavingStatus(true)
    try {
      const updated = await api.updateSystemReportStatus(detail.id, {
        status: nextStatus,
        ...(adminNotes.trim() ? { adminNotes: adminNotes.trim() } : {}),
      })
      setDetail(updated)
      refresh()
      addNotification('success', 'Report updated', `${REPORT_STATUS_LABELS[updated.status]} — the submitter was notified when resolved.`)
    } catch (cause) {
      if (cause instanceof ApiHttpError) {
        addNotification('error', 'Update failed', cause.message)
      } else {
        addNotification('error', 'Update failed', 'Try again in a moment.')
      }
    } finally {
      setSavingStatus(false)
    }
  }

  const canManage = useMemo(() => user?.scope !== 'department', [user])

  if (!user) return <PageLoading />

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 md:flex-row dark:bg-brand-black">
      <Sidebar
        user={user}
        onLogout={() => {
          void requestUserLogout().then((outcome) => {
            if (outcome.loggedOut) router.push('/')
          })
        }}
      />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Issue Reports"
            description="Problems and feedback sent in by students and professors."
            actions={
              <Button variant="outline" className="gap-2" onClick={refresh} disabled={list.busy}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Refresh
              </Button>
            }
          />

          {!canManage ? (
            <p
              role="note"
              className="mb-4 border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300"
            >
              Administrators with a limited scope have read-only access. Institution administrators triage and resolve.
            </p>
          ) : null}

          {stats ? (
            <div className="mb-4" data-testid="report-stats">
              <SummaryStrip
                label="Report totals"
                figures={REPORT_STAT_CARDS.map((card) => ({
                  label: card.label,
                  value: <span data-testid={card.testId}>{card.value(stats)}</span>,
                }))}
              />
            </div>
          ) : null}

          <div data-testid="report-filters">
            <FilterToolbar
              label="Report filters"
              search={{ id: 'report-search', value: q, onChange: (value) => choose({ q: value }), placeholder: 'Title or description' }}
              filters={definitions}
              onClearAll={filters.clearAll}
            />
          </div>
          <ResultsBar shown={total} noun="report" busy={list.busy} />

          {list.error ? <p role="alert" className="mb-4 text-sm text-red-600 dark:text-red-400">{list.error}</p> : null}

          {list.loading ? (
            <div className="flex justify-center py-10">
              <LoadingSpinner />
            </div>
          ) : list.error ? null : reports.length === 0 ? (
            chips.length > 0 || q ? (
              <NoMatches things="reports" active={chips} search={q} onClearAll={filters.clearAll} />
            ) : (
              <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">No reports yet.</p>
            )
          ) : (
            <>
              <ul
                data-testid="report-table"
                className="divide-y divide-zinc-200 border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900"
              >
                {reports.map((report) => (
                  <li key={report.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="break-words text-sm font-bold text-foreground">{report.title}</p>
                      <p className="text-sm text-zinc-700 dark:text-zinc-300">
                        {report.user.fullName} · {report.user.role === 'teacher' ? 'Professor' : 'Student'}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {REPORT_CATEGORY_LABELS[report.category]} · {formatDisplayDate(report.createdAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-block border px-2 py-0.5 text-xs font-bold uppercase tracking-wider ${severityBadgeClass(report.severity)}`}>
                        {REPORT_SEVERITY_LABELS[report.severity]}
                      </span>
                      <span className={`inline-block border px-2 py-0.5 text-xs font-bold uppercase tracking-wider ${statusBadgeClass(report.status)}`}>
                        {REPORT_STATUS_LABELS[report.status]}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="max-md:min-h-11"
                        onClick={() => openDetail(report)}
                        aria-label={`View report ${report.title}`}
                      >
                        View
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <PaginationBar
                page={pageNumber}
                totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
                totalItems={total}
                pageSize={PAGE_SIZE}
                itemName="reports"
                onPageChange={(next) => choose({ page: next === 1 ? '' : String(next) })}
              />
            </>
          )}
        </div>
      </main>

      <Dialog
        open={detail !== null}
        onOpenChange={(open) => {
          if (!open) setDetail(null)
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          {detail ? (
            <>
              <DialogHeader>
                <DialogTitle className="font-heading text-xl">{detail.title}</DialogTitle>
                <DialogDescription>
                  {REPORT_CATEGORY_LABELS[detail.category]} · submitted{' '}
                  {formatDateTime(detail.createdAt)}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <p className="border border-zinc-200 bg-zinc-50 p-4 text-sm text-foreground dark:border-zinc-800 dark:bg-zinc-900">
                  {detail.description}
                </p>

                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border border-zinc-200 p-4 text-xs sm:grid-cols-2 dark:border-zinc-800">
                  {describeTelemetry(detail).map((row) => (
                    <div key={row.label}>
                      <dt className="text-xs font-bold uppercase tracking-wider text-zinc-400">{row.label}</dt>
                      <dd className="mt-0.5 text-foreground">{row.value}</dd>
                    </div>
                  ))}
                </dl>

                {detail.screenshotUrl ? (
                  <div className="space-y-1">
                    <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">Screenshot</p>
                    {/* evidence bytes stream with auth and bypass the optimizer */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`${API_BASE}${detail.screenshotUrl.replace(/^\/api/, '')}`}
                      alt={`Attachment for ${detail.title}`}
                      className="max-h-72 w-full border border-zinc-200 object-contain dark:border-zinc-800"
                    />
                  </div>
                ) : null}

                {canManage ? (
                  <form className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800" onSubmit={(event) => void saveStatus(event)}>
                    <div className="space-y-2">
                      <Label htmlFor="report-status">Status</Label>
                      <select
                        id="report-status"
                        className="flex h-10 w-full border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950"
                        value={nextStatus}
                        onChange={(event) => setNextStatus(event.target.value as ReportStatus)}
                      >
                        {STATUS_FILTER_OPTIONS.filter((option) => option.value !== '').map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="report-admin-notes">Admin notes</Label>
                      <textarea
                        id="report-admin-notes"
                        rows={3}
                        maxLength={2_000}
                        placeholder="Internal triage notes, e.g. “Calibrated Room 302 geofence from 30m to 45m; verified resolved”."
                        value={adminNotes}
                        onChange={(event) => setAdminNotes(event.target.value)}
                        className="w-full border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950"
                      />
                    </div>
                    <div className="flex justify-end gap-3">
                      <Button type="button" variant="outline" onClick={() => setDetail(null)}>
                        Close
                      </Button>
                      <Button type="submit" disabled={savingStatus} className="bg-maroon text-white hover:bg-maroon-dark">
                        {savingStatus ? 'Saving…' : 'Save changes'}
                      </Button>
                    </div>
                  </form>
                ) : detail.adminNotes ? (
                  <p className="bg-zinc-50 p-4 text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
                    <span className="font-bold uppercase tracking-widest text-zinc-400">Admin note:</span>{' '}
                    {detail.adminNotes}
                  </p>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function SystemReportsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <SystemReportsContent />
    </Suspense>
  )
}
