'use client'

import { Suspense, createElement, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  DoorOpen,
  Eye,
  FileText,
  History,
  KeyRound,
  Loader2,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCog,
  type LucideIcon,
} from 'lucide-react'
import { canAccessItOperations, formatCampusDate } from '@polycheck/shared'
import type { AuditLogEntry, AuditLogFilters, AuditLogPage, AuditOutcome, AuditSeverity, LedgerVerifyResult, User } from '@polycheck/shared'
import { AUDIT_CATEGORIES, describeAuditAction, formatDateTime, formatDisplayDate } from '@polycheck/shared/utils'
import { api, requestUserLogout } from '@/lib/api-client'
import { Sidebar } from '@/components/layout/sidebar'
import { EmptyState, Monogram } from '@/components/visual/visual'
import { Button } from '@/components/ui/button'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { NoMatches, PageHeader, ResultsBar, StatusTabs } from '@/components/list/ListParts'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { usePagedList, useSettled } from '@/lib/hooks/use-paged-list'
import { activeFilters, type FilterDefinition } from '@/lib/list-filters'
import { LoadingSpinner } from '@/lib/hooks'
import { signedInAs } from '@/lib/signed-in'
import { AuditEntryDrawer } from '@/components/audit/AuditEntryDrawer'
import { PageLoading } from '@/components/layout/PageLoading'

const PAGE_SIZE = 25
const emptyPage: AuditLogPage = { items: [], total: 0, page: 1, pageSize: PAGE_SIZE, totalPages: 0 }

const FILTER_SCHEMA = {
  q: { defaultValue: '' },
  category: { defaultValue: '', allowed: AUDIT_CATEGORIES.map((item) => item.key) },
  outcome: { defaultValue: '', allowed: ['succeeded', 'failed', 'initiated'] },
  role: { defaultValue: '', allowed: ['student', 'teacher', 'super_admin'] },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  highlight: { defaultValue: '', allowed: ['flagged', 'critical'] },
  routine: { defaultValue: '', allowed: ['show'] },
  page: { defaultValue: '' },
} as const

const ROLE_LABELS: Record<string, string> = { student: 'Student', teacher: 'Professor', super_admin: 'Administrator', system: 'System' }
const OUTCOME_LABELS: Record<AuditOutcome, string> = { succeeded: 'Succeeded', failed: 'Failed or refused', initiated: 'Unfinished' }

// Copy for hash-chain break reasons (shared `LedgerBreakReason` wording).
const LEDGER_BREAK_REASONS: Record<
  NonNullable<LedgerVerifyResult['brokenAt']>['reason'],
  string
> = {
  hash_mismatch: 'stored hash no longer recomputes (row altered or removed)',
  link_mismatch: 'chain linkage broken (a predecessor hash is missing)',
  anchor_mismatch: 'published daily anchor no longer matches the chain',
}

const SEVERITY_BAR: Record<AuditSeverity, string> = {
  critical: 'border-l-red-700 bg-red-50/70 dark:border-l-red-500 dark:bg-red-950/25',
  review: 'border-l-amber-500 bg-amber-50/50 dark:bg-amber-950/15',
  normal: 'border-l-transparent',
}

/** The campus day of an entry, such as `2026-11-30`. */
const dayOf = (entry: AuditLogEntry) => formatCampusDate(new Date(entry.createdAt))

function groupByDay(entries: AuditLogEntry[]) {
  const days: Array<{ day: string; entries: AuditLogEntry[] }> = []
  for (const entry of entries) {
    const day = dayOf(entry)
    const last = days.at(-1)
    if (last?.day === day) last.entries.push(entry)
    else days.push({ day, entries: [entry] })
  }
  return days
}

/** A picture of what was touched, so a long day can be scanned without reading every line. */
const ACTION_ICONS: Array<[RegExp, LucideIcon]> = [
  [/auth|login|logout|password|device|key|activation/i, KeyRound],
  [/attendance|dispute|excuse|check-?in|scan|referral|at-risk/i, ClipboardCheck],
  [/session|proof|schedule|calendar/i, CalendarCheck],
  [/user|account|student|teacher|enroll|role|designation/i, UserCog],
  [/room/i, DoorOpen],
  [/subject|section/i, BookOpen],
  [/setting|branding|maintenance/i, Settings],
  [/\bai\b|ai\./i, Sparkles],
]

const actionIcon = (action: string): LucideIcon => ACTION_ICONS.find(([pattern]) => pattern.test(action))?.[1] ?? FileText

/** Super admins and IT coordinators (read-only for the coordinators: the server refuses every change here). */
const canReadAuditLog = (user: User) => canAccessItOperations(user)

/**
 * One row. Clicking the row (a single button over time, person and summary) opens the details panel; the
 * separate Open link goes to the class, student or account it was about. The two never share a click.
 */
function Entry({ entry, onInspect }: { entry: AuditLogEntry; onInspect: (entry: AuditLogEntry) => void }) {
  const actionPicture = createElement(actionIcon(entry.action), { className: 'h-4 w-4' })
  const severity = entry.severity ?? 'normal'
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' }).format(
    new Date(entry.createdAt),
  )
  return (
    <li className={`lift-row flex flex-col gap-2 border-l-4 md:flex-row md:items-start ${SEVERITY_BAR[severity]}`}>
      <button
        type="button"
        onClick={() => onInspect(entry)}
        aria-label={`Inspect: ${entry.summary ?? describeAuditAction(entry.action)}, by ${entry.actorName}`}
        aria-haspopup="dialog"
        data-testid="audit-entry-inspect"
        className="grid min-w-0 flex-1 cursor-pointer gap-x-4 gap-y-1 px-4 pt-3 text-left hover:bg-zinc-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-maroon md:grid-cols-[5.5rem_minmax(0,15rem)_minmax(0,1fr)] md:py-3 dark:hover:bg-zinc-800/50 dark:focus-visible:outline-golden"
      >
      <time dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)} className="text-sm font-semibold tabular-nums text-zinc-600 dark:text-zinc-400">
        {time}
      </time>
      <div className="flex min-w-0 items-start gap-3">
        <Monogram name={entry.actorName || 'System'} size="sm" />
        <p className="min-w-0">
          <span className="block break-words text-sm font-bold text-foreground">{entry.actorName}</span>
          <span className="block text-xs text-zinc-600 dark:text-zinc-400">{ROLE_LABELS[entry.actorRole] ?? entry.actorRole}</span>
        </p>
      </div>
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden="true"
          className={`flex h-8 w-8 shrink-0 items-center justify-center max-sm:hidden ${
            severity === 'critical'
              ? 'bg-red-700 text-white'
              : severity === 'review'
                ? 'bg-golden text-maroon-dark'
                : 'bg-maroon/[0.07] text-maroon dark:bg-golden/10 dark:text-golden'
          }`}
        >
          {actionPicture}
        </span>
        <div className="min-w-0">
        {entry.flag ? (
          <p className="mb-1">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-bold ${
                severity === 'critical' ? 'bg-red-700 text-white' : 'bg-golden text-maroon-dark'
              }`}
            >
              {severity === 'critical' ? <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
              {severity === 'critical' ? 'Rule broken' : 'Review'}: {entry.flag}
            </span>
          </p>
        ) : null}
        <p className="break-words text-sm font-semibold text-foreground">{entry.summary ?? describeAuditAction(entry.action)}</p>
        {entry.context ? <p className="break-words text-sm text-zinc-700 dark:text-zinc-300">{entry.context}</p> : null}
        {entry.detail ? <p className="break-words text-sm text-zinc-600 dark:text-zinc-400">{entry.detail}</p> : null}
        </div>
      </div>
      </button>
      <div className="flex flex-wrap items-start gap-2 px-4 pb-3 md:justify-end md:py-3">
        {entry.outcome !== 'succeeded' ? (
          <span
            className={`border px-2 py-0.5 text-xs font-bold ${
              entry.outcome === 'failed'
                ? 'border-red-300 text-red-700 dark:border-red-900 dark:text-red-300'
                : 'border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300'
            }`}
          >
            {entry.outcome === 'failed' ? 'Refused' : 'Unfinished'}
          </span>
        ) : null}
        {entry.href ? (
          <Button asChild variant="outline" size="sm">
            <Link href={entry.href} aria-label={`Open ${entry.context ?? entry.summary}`}>
              Open
            </Link>
          </Button>
        ) : null}
      </div>
    </li>
  )
}

function AuditLogsContent() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(signedInAs<User>(canReadAuditLog))
  const [inspecting, setInspecting] = useState<AuditLogEntry | null>(null)
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { q, category, outcome, role, from, to, highlight, routine } = filters.values
  const pageNumber = Math.max(1, Number(filters.values.page) || 1)
  const search = useSettled(q)

  // Ledger integrity verify (F9, WF-LD11) — read-only re-scan of the chains.
  const [verifying, setVerifying] = useState(false)
  const [ledgerResult, setLedgerResult] = useState<LedgerVerifyResult | null>(null)
  const [verifyError, setVerifyError] = useState('')

  useEffect(() => {
    const current = api.getCurrentUser()
    if (!current || !canReadAuditLog(current)) {
      router.replace('/faculty')
      return
    }
    setUser(current)
  }, [router])

  const query: AuditLogFilters | null = user
    ? {
        page: pageNumber,
        pageSize: PAGE_SIZE,
        search: search.trim() || undefined,
        category: category || undefined,
        outcome: (outcome || undefined) as AuditOutcome | undefined,
        actorRole: (role || undefined) as AuditLogFilters['actorRole'],
        startDate: from || undefined,
        endDate: to || undefined,
        highlight: (highlight || undefined) as AuditLogFilters['highlight'],
        includeRoutine: routine === 'show' || undefined,
      }
    : null
  const list = usePagedList(query, (next) => api.getAuditLogs(next), 'Unable to load the audit log', 'audit-log')
  const logs = list.data ?? emptyPage

  const choose = (patch: Partial<Record<keyof typeof FILTER_SCHEMA, string>>) =>
    filters.setFilters({ ...patch, page: patch.page ?? '' })

  const definitions: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'audit-category',
      label: 'Type',
      main: true,
      value: category,
      allLabel: 'All activity',
      options: AUDIT_CATEGORIES.map((item) => ({ value: item.key, label: item.label })),
      onChange: (value) => choose({ category: value }),
    },
    { kind: 'date', id: 'audit-date', label: 'Date', main: true, from, to, onChange: (range) => choose(range) },
    {
      kind: 'select',
      id: 'audit-outcome',
      label: 'Result',
      value: outcome,
      allLabel: 'Any result',
      options: Object.entries(OUTCOME_LABELS).map(([value, label]) => ({ value, label })),
      onChange: (value) => choose({ outcome: value }),
    },
    {
      kind: 'select',
      id: 'audit-role',
      label: 'Who did it',
      main: true,
      value: role,
      allLabel: 'Anyone',
      options: (['student', 'teacher', 'super_admin'] as const).map((value) => ({ value, label: ROLE_LABELS[value] })),
      onChange: (value) => choose({ role: value }),
    },
  ]
  const chips = activeFilters(definitions)

  const runLedgerVerify = useCallback(async () => {
    setVerifying(true)
    setLedgerResult(null)
    setVerifyError('')
    try {
      setLedgerResult(await api.verifyLedger())
    } catch (cause) {
      setVerifyError(cause instanceof Error ? cause.message : 'Unable to verify the attendance ledger')
    } finally {
      setVerifying(false)
    }
  }, [])

  if (!user) return <PageLoading />

  // Older payloads (or the read-only Android client's fixtures) may omit the
  // status; derive it from `verified` the same way those clients do.
  const ledgerStatus: NonNullable<LedgerVerifyResult['status']> | null = ledgerResult
    ? (ledgerResult.status ?? (ledgerResult.verified ? 'verified' : 'broken'))
    : null
  const unhashedRecords = ledgerResult?.unhashedRecords ?? 0

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={() => { void requestUserLogout().then((outcome) => { if (outcome.loggedOut) router.push('/') }) }} />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Audit Log"
            description={
              user.role === 'super_admin'
                ? 'What people are doing with accounts, classes, attendance and settings. Broken rules and changes made by hand are highlighted. Select an entry for its full record.'
                : 'Read-only for IT coordinators: what people are doing with accounts, classes, attendance and settings. Select an entry for its full record.'
            }
            actions={
              <>
                <Button
                  variant="outline"
                  onClick={() => void runLedgerVerify()}
                  disabled={verifying}
                  data-testid="verify-ledger-button"
                  className="border-maroon/50 text-maroon hover:bg-maroon/10 dark:border-golden/50 dark:text-golden dark:hover:bg-golden/10"
                >
                  {verifying ? (
                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  {verifying ? 'Scanning…' : 'Verify Ledger Integrity'}
                </Button>
                <Button variant="outline" onClick={list.reload} disabled={list.busy}>
                  <RefreshCw className={`h-4 w-4 ${list.busy ? 'animate-spin' : ''}`} /> Refresh
                </Button>
              </>
            }
          />

          {ledgerResult ? (
            ledgerStatus === 'verified' ? (
              <div data-testid="ledger-verify-result" role="status" className="mb-5 rounded-none border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
                <p>✓ Ledger intact — <span className="font-semibold tabular-nums">{ledgerResult.recordsChecked.toLocaleString()}</span> records across <span className="font-semibold tabular-nums">{ledgerResult.sessionsChecked.toLocaleString()}</span> sessions verified</p>
                {ledgerResult.lastAnchorDate ? (
                  <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">Daily chain heads are published to the audit trail. Last anchor: {ledgerResult.lastAnchorDate}</p>
                ) : null}
              </div>
            ) : ledgerStatus === 'insufficient_data' ? (
              <div data-testid="ledger-verify-result" role="status" className="mb-5 rounded-none border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                <p>
                  ⚠ Ledger not anchored —{' '}
                  <span className="font-semibold tabular-nums">{unhashedRecords.toLocaleString()}</span>{' '}
                  {unhashedRecords === 1 ? 'record has' : 'records have'} no chain entry
                </p>
                <p className="mt-1 text-xs text-amber-800 dark:text-amber-400">
                  Nothing could be verified, so integrity is unproven. Run the ledger backfill (or re-run the seed) to chain the
                  historical attendance rows.
                </p>
              </div>
            ) : (
              <div data-testid="ledger-verify-result" role="status" className="mb-5 rounded-none border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                <p>✗ Chain broken at <span className="break-all font-semibold">{ledgerResult.brokenAt?.recordId ?? 'unknown record'}</span> — investigate session <span className="break-all font-semibold">{ledgerResult.brokenAt?.sessionId ?? 'unknown'}</span></p>
                {ledgerResult.brokenAt ? (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">Reason: {LEDGER_BREAK_REASONS[ledgerResult.brokenAt.reason]}</p>
                ) : null}
              </div>
            )
          ) : null}
          {verifyError ? (
            <div role="alert" className="mb-5 rounded-none border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              <p>{verifyError}</p>
              <Button variant="outline" size="sm" className="mt-2 border-red-300 text-red-700 hover:bg-red-100 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/50" onClick={() => void runLedgerVerify()}>Retry verification</Button>
            </div>
          ) : null}

          <StatusTabs
            label="Highlights"
            className="mb-3"
            value={highlight}
            onChange={(value) => choose({ highlight: value })}
            tabs={[
              { value: '', label: 'All activity' },
              {
                value: 'flagged',
                label: 'Highlighted',
                count: logs.attention ? logs.attention.critical + logs.attention.review : undefined,
              },
              { value: 'critical', label: 'Rules broken', count: logs.attention?.critical },
            ]}
          />

          <FilterToolbar
            label="Audit filters"
            search={{ id: 'audit-search', value: q, onChange: (value) => choose({ q: value }), placeholder: 'Name of the person who did it' }}
            filters={definitions}
            onClearAll={filters.clearAll}
          />
          <ResultsBar
            shown={logs.total}
            noun="entry"
            plural="entries"
            busy={list.busy}
            actions={
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-maroon"
                  checked={routine === 'show'}
                  onChange={(event) => choose({ routine: event.target.checked ? 'show' : '' })}
                />
                Include routine activity (sign-ins, student check-ins, assistant)
              </label>
            }
          />

          {list.error ? <div role="alert" className="mb-5 border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{list.error}</div> : null}
          <div className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {list.error && !list.data ? null : list.loading ? (
              <div className="flex min-h-64 items-center justify-center"><LoadingSpinner size="lg" /></div>
            ) : logs.items.length === 0 ? (
              chips.length > 0 || q || highlight ? (
                <NoMatches
                  things="entries"
                  active={chips}
                  search={q}
                  onClearAll={filters.clearAll}
                />
              ) : (
                <EmptyState icon={<History />} title="Nothing to show yet." message="Activity appears here as people use PolyCheck." />
              )
            ) : (
              groupByDay(logs.items).map((group) => (
                <section key={group.day} aria-label={formatDisplayDate(group.day, { weekday: true })}>
                  <h2 className="border-b-2 border-golden bg-maroon-dark px-4 py-2 font-heading text-sm font-bold text-golden">
                    {formatDisplayDate(group.day, { weekday: true })}
                  </h2>
                  <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {group.entries.map((entry) => (
                      <Entry key={entry.id} entry={entry} onInspect={setInspecting} />
                    ))}
                  </ul>
                </section>
              ))
            )}
            <PaginationBar
              page={logs.page}
              totalPages={logs.totalPages}
              totalItems={logs.total}
              pageSize={PAGE_SIZE}
              itemName="entries"
              onPageChange={(next) => choose({ page: next === 1 ? '' : String(next) })}
            />
          </div>
        </div>
      </main>
      <AuditEntryDrawer entry={inspecting} onOpenChange={(open) => { if (!open) setInspecting(null) }} />
    </div>
  )
}

export default function AuditLogsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <AuditLogsContent />
    </Suspense>
  )
}
