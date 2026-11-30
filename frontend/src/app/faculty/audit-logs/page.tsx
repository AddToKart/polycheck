'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import type { AuditLogEntry, AuditLogFilters, AuditLogPage, AuditOutcome, LedgerVerifyResult, User } from '@polycheck/shared'
import { AUDIT_CATEGORIES, describeAuditAction, formatDateTime } from '@polycheck/shared/utils'
import { api, requestUserLogout } from '@/lib/api-client'
import { Sidebar } from '@/components/layout/sidebar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { NoMatches, PageHeader, ResultsBar } from '@/components/list/ListParts'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { usePagedList, useSettled } from '@/lib/hooks/use-paged-list'
import { activeFilters, type FilterDefinition } from '@/lib/list-filters'
import { LoadingSpinner } from '@/lib/hooks'

const PAGE_SIZE = 25
const emptyPage: AuditLogPage = { items: [], total: 0, page: 1, pageSize: PAGE_SIZE, totalPages: 0 }

const FILTER_SCHEMA = {
  q: { defaultValue: '' },
  category: { defaultValue: '', allowed: AUDIT_CATEGORIES.map((item) => item.key) },
  outcome: { defaultValue: '', allowed: ['succeeded', 'failed', 'initiated'] },
  role: { defaultValue: '', allowed: ['student', 'teacher', 'super_admin'] },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  page: { defaultValue: '' },
} as const

const ROLE_LABELS: Record<string, string> = { student: 'Student', teacher: 'Professor', super_admin: 'Administrator', system: 'System' }
const OUTCOME_LABELS: Record<AuditOutcome, string> = { succeeded: 'Succeeded', failed: 'Failed', initiated: 'Incomplete' }

const outcomeStyle: Record<AuditOutcome, string> = {
  succeeded: 'border-green-300 bg-green-50 text-green-700 dark:border-green-900 dark:bg-green-950/30 dark:text-green-300',
  failed: 'border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300',
  initiated: 'border-zinc-300 bg-zinc-50 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300',
}

// Copy for hash-chain break reasons (shared `LedgerBreakReason` wording).
const LEDGER_BREAK_REASONS: Record<
  NonNullable<LedgerVerifyResult['brokenAt']>['reason'],
  string
> = {
  hash_mismatch: 'stored hash no longer recomputes (row altered or removed)',
  link_mismatch: 'chain linkage broken (a predecessor hash is missing)',
  anchor_mismatch: 'published daily anchor no longer matches the chain',
}

/** The technical record behind a plain-language entry, kept for auditing. */
function Details({ entry }: { entry: AuditLogEntry }) {
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer font-semibold text-zinc-600 hover:text-maroon dark:text-zinc-400 dark:hover:text-golden">
        Details
      </summary>
      <dl className="mt-1 space-y-0.5 font-mono text-zinc-600 dark:text-zinc-400">
        {[
          ['Action', entry.action],
          ['Record', `${entry.entityType} ${entry.entityId ?? ''}`.trim()],
          ['Address', entry.ipAddress ?? '—'],
        ].map(([label, value]) => (
          <div key={label} className="flex gap-2">
            <dt className="shrink-0 font-sans font-semibold">{label}</dt>
            <dd className="min-w-0 break-all">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

function AuditLogsContent() {
  const router = useRouter()
  const [user, setUser] = useState<User | null>(null)
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { q, category, outcome, role, from, to } = filters.values
  const pageNumber = Math.max(1, Number(filters.values.page) || 1)
  const search = useSettled(q)

  // Ledger integrity verify (F9, WF-LD11) — read-only re-scan of the chains.
  const [verifying, setVerifying] = useState(false)
  const [ledgerResult, setLedgerResult] = useState<LedgerVerifyResult | null>(null)
  const [verifyError, setVerifyError] = useState('')

  useEffect(() => {
    const current = api.getCurrentUser()
    if (!current || current.role !== 'super_admin') {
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
      }
    : null
  const list = usePagedList(query, (next) => api.getAuditLogs(next), 'Unable to load the audit log')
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
      main: true,
      value: outcome,
      allLabel: 'Any result',
      options: Object.entries(OUTCOME_LABELS).map(([value, label]) => ({ value, label })),
      onChange: (value) => choose({ outcome: value }),
    },
    {
      kind: 'select',
      id: 'audit-role',
      label: 'Role of the person',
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

  if (!user) return null

  // Older payloads (or the read-only Android client's fixtures) may omit the
  // status; derive it from `verified` the same way those clients do.
  const ledgerStatus: NonNullable<LedgerVerifyResult['status']> | null = ledgerResult
    ? (ledgerResult.status ?? (ledgerResult.verified ? 'verified' : 'broken'))
    : null
  const unhashedRecords = ledgerResult?.unhashedRecords ?? 0

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={() => { void requestUserLogout().then((outcome) => { if (outcome.loggedOut) router.push('/') }) }} />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl p-4 sm:p-6">
          <PageHeader
            title="Audit Log"
            description="Who did what across accounts, classes and settings in your scope."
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

          <FilterToolbar
            label="Audit filters"
            search={{ id: 'audit-search', value: q, onChange: (value) => choose({ q: value }), placeholder: 'Person, action, or record ID' }}
            filters={definitions}
            onClearAll={filters.clearAll}
          />
          <ResultsBar shown={logs.total} noun="audited change" busy={list.busy} />

          {list.error ? <div role="alert" className="mb-5 border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{list.error}</div> : null}
          <Card>
            <CardContent className="p-0">
              {list.loading ? (
                <div className="flex min-h-64 items-center justify-center"><LoadingSpinner size="lg" /></div>
              ) : logs.items.length === 0 ? (
                chips.length > 0 || q ? (
                  <NoMatches things="changes" active={chips} search={q} onClearAll={filters.clearAll} />
                ) : (
                  <div className="p-12 text-center text-sm text-zinc-500">No audited changes yet.</div>
                )
              ) : (
                <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {logs.items.map((entry) => (
                    <li key={entry.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3">
                      <div className="min-w-0 flex-1 basis-64">
                        <p className="break-words text-sm font-semibold text-foreground">{describeAuditAction(entry.action)}</p>
                        <p className="text-sm text-zinc-700 dark:text-zinc-300">
                          {entry.actorName} · {ROLE_LABELS[entry.actorRole] ?? entry.actorRole}
                        </p>
                        <Details entry={entry} />
                      </div>
                      <div className="flex items-center gap-3">
                        <time dateTime={entry.createdAt} className="text-xs text-zinc-600 dark:text-zinc-400">{formatDateTime(entry.createdAt)}</time>
                        <Badge variant="outline" className={outcomeStyle[entry.outcome]}>{OUTCOME_LABELS[entry.outcome]}</Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <PaginationBar
                page={logs.page}
                totalPages={logs.totalPages}
                totalItems={logs.total}
                pageSize={PAGE_SIZE}
                itemName="changes"
                onPageChange={(next) => choose({ page: next === 1 ? '' : String(next) })}
              />
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  )
}

export default function AuditLogsPage() {
  return (
    <Suspense fallback={null}>
      <AuditLogsContent />
    </Suspense>
  )
}
