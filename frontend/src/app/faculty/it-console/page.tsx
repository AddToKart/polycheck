'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { KeyRound, LifeBuoy, LogOut, Monitor, Power, Smartphone, Unplug } from 'lucide-react'
import {
  canAccessItOperations,
  formatDateTime,
  type ItAccountAction,
  type ItAccountPage,
  type ItAccountRow,
  type ItSessionPage,
  type ItSessionRow,
  type User,
} from '@polycheck/shared'
import { api, requestUserLogout } from '@/lib/api-client'
import { Sidebar } from '@/components/layout/sidebar'
import { PageHeader, StatusTabs } from '@/components/list/ListParts'
import { PageLoading } from '@/components/layout/PageLoading'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { CredentialResultDialog, type CredentialSummary } from '@/components/admin/credential-result-dialog'
import { OpsHealthPanel, useItDiagnostics } from '@/components/it/OpsHealthPanel'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { usePagedList, useSettled } from '@/lib/hooks/use-paged-list'
import { signedInAs } from '@/lib/signed-in'
import { useNotifications } from '@/lib/notifications'

const PAGE_SIZE = 25
const FILTER_SCHEMA = {
  tab: { defaultValue: 'accounts', allowed: ['accounts', 'sessions', 'diagnostics'] },
  q: { defaultValue: '' },
  role: { defaultValue: '', allowed: ['student', 'teacher', 'super_admin'] },
  status: { defaultValue: '', allowed: ['active', 'disabled'] },
  page: { defaultValue: '' },
} as const

const ROLE_LABELS: Record<string, string> = { student: 'Student', teacher: 'Professor', super_admin: 'Administrator' }

const ACTION_COPY: Record<ItAccountAction, { title: string; verb: string; explain: string }> = {
  disable: {
    title: 'Disable account',
    verb: 'Disable',
    explain: 'The person is signed out everywhere and cannot sign in until the account is turned back on.',
  },
  enable: { title: 'Turn account back on', verb: 'Turn on', explain: 'The person can sign in again with their password.' },
  sign_out: {
    title: 'Sign out everywhere',
    verb: 'Sign out',
    explain: 'Every phone and browser signed in to this account is signed out. The password stays the same.',
  },
  reset_password: {
    title: 'Issue a temporary password',
    verb: 'Issue password',
    explain:
      'A new temporary password is shown once. The person is signed out everywhere and must choose a new password at sign-in.',
  },
}

const canUseConsole = (user: User) => canAccessItOperations(user)

function ItConsoleContent() {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const [user, setUser] = useState<User | null>(signedInAs<User>(canUseConsole))
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { tab, q, role, status } = filters.values
  const page = Math.max(1, Number(filters.values.page) || 1)
  const search = useSettled(q)
  const diagnostics = useItDiagnostics()

  const [pending, setPending] = useState<{ account: ItAccountRow; action: ItAccountAction } | null>(null)
  const [ending, setEnding] = useState<ItSessionRow | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [credentials, setCredentials] = useState<CredentialSummary | null>(null)

  useEffect(() => {
    const current = api.getCurrentUser()
    if (!current || !canUseConsole(current)) {
      router.replace('/faculty')
      return
    }
    setUser(current)
  }, [router])

  const accountQuery =
    user && tab === 'accounts'
      ? {
          q: search.trim() || undefined,
          role: (role === 'student' || role === 'teacher' ? role : undefined) as 'student' | 'teacher' | undefined,
          status: (status || undefined) as 'active' | 'disabled' | undefined,
          page,
          pageSize: PAGE_SIZE,
        }
      : null
  const accounts = usePagedList<NonNullable<typeof accountQuery>, ItAccountPage>(
    accountQuery,
    (next) => api.getItAccounts(next),
    'Unable to load accounts',
    'it-accounts',
  )
  const sessionQuery =
    user && tab === 'sessions'
      ? {
          q: search.trim() || undefined,
          role: (role || undefined) as 'student' | 'teacher' | 'super_admin' | undefined,
          page,
          pageSize: PAGE_SIZE,
        }
      : null
  const sessions = usePagedList<NonNullable<typeof sessionQuery>, ItSessionPage>(
    sessionQuery,
    (next) => api.getItSessions(next),
    'Unable to load sessions',
    'it-sessions',
  )

  const choose = (patch: Partial<Record<keyof typeof FILTER_SCHEMA, string>>) =>
    filters.setFilters({ ...patch, page: patch.page ?? '' })

  const openAction = (account: ItAccountRow, action: ItAccountAction) => {
    setReason('')
    setError('')
    setPending({ account, action })
  }

  const confirmAction = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!pending) return
    if (reason.trim().length < 5) {
      setError('Say why, in at least 5 characters. It is saved in the audit log.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await api.runItAccountAction(pending.account.id, pending.action, reason.trim())
      addNotification('success', ACTION_COPY[pending.action].title, `${pending.account.fullName}: done${result.sessionsEnded ? `, ${result.sessionsEnded} session(s) ended` : ''}.`)
      if (result.temporaryPassword) {
        setCredentials({
          role: pending.account.role === 'teacher' ? 'teacher' : 'student',
          name: pending.account.fullName,
          identifier: pending.account.studentId ?? pending.account.email ?? pending.account.id,
          password: result.temporaryPassword,
        })
      }
      setPending(null)
      accounts.reload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That did not work')
    } finally {
      setBusy(false)
    }
  }

  const confirmEnd = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!ending) return
    if (reason.trim().length < 5) {
      setError('Say why, in at least 5 characters. It is saved in the audit log.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await api.endItSession(ending.id, reason.trim())
      addNotification('success', 'Session ended', `${ending.userName} was signed out on that device.`)
      setEnding(null)
      sessions.reload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That did not work')
    } finally {
      setBusy(false)
    }
  }

  if (!user) return <PageLoading />

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 md:flex-row dark:bg-brand-black">
      <Sidebar user={user} onLogout={() => { void requestUserLogout().then((outcome) => { if (outcome.loggedOut) router.push('/') }) }} />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="IT Console"
            description="Lock down an account, see who is signed in, and check background jobs, email and storage. Every change needs a reason and is saved in the audit log."
          />
          <StatusTabs
            label="IT console sections"
            className="mb-4"
            value={tab}
            onChange={(value) => filters.setFilters({ tab: value, page: '', q: '', role: '', status: '' })}
            tabs={[
              { value: 'accounts', label: 'Accounts' },
              { value: 'sessions', label: 'Sign-in sessions' },
              { value: 'diagnostics', label: 'Diagnostics' },
            ]}
          />

          {tab !== 'diagnostics' ? (
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <div className="min-w-[14rem] flex-1">
                <Label htmlFor="it-search">Search</Label>
                <Input
                  id="it-search"
                  value={q}
                  onChange={(event) => choose({ q: event.target.value })}
                  placeholder="Name, student number or email"
                />
              </div>
              <div>
                <Label htmlFor="it-role">Role</Label>
                <select
                  id="it-role"
                  value={role}
                  onChange={(event) => choose({ role: event.target.value })}
                  className="h-10 border border-zinc-300 bg-white px-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                >
                  <option value="">Everyone</option>
                  <option value="student">Students</option>
                  <option value="teacher">Professors</option>
                  {tab === 'sessions' ? <option value="super_admin">Administrators</option> : null}
                </select>
              </div>
              {tab === 'accounts' ? (
                <div>
                  <Label htmlFor="it-status">Status</Label>
                  <select
                    id="it-status"
                    value={status}
                    onChange={(event) => choose({ status: event.target.value })}
                    className="h-10 border border-zinc-300 bg-white px-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    <option value="">Any</option>
                    <option value="active">Active</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === 'accounts' ? (
            <section className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900" aria-label="Accounts">
              {accounts.error ? <p role="alert" className="p-4 text-sm text-red-700 dark:text-red-300">{accounts.error}</p> : null}
              {accounts.loading && !accounts.data ? <p className="p-6 text-sm text-zinc-500" role="status">Loading…</p> : null}
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {(accounts.data?.items ?? []).map((account) => (
                  <li key={account.id} className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center" data-testid="it-account-row">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-foreground">
                        {account.fullName}{' '}
                        {!account.isActive ? (
                          <span className="ml-1 bg-red-700 px-1.5 py-0.5 text-xs font-bold text-white">Disabled</span>
                        ) : null}
                      </p>
                      <p className="text-sm text-zinc-600 dark:text-zinc-400">
                        {ROLE_LABELS[account.role] ?? account.role}
                        {account.isItCoordinator ? ' · IT coordinator' : ''}
                        {account.studentId ? ` · ${account.studentId}` : ''}
                        {account.email ? ` · ${account.email}` : ''}
                      </p>
                      <p className="text-xs text-zinc-500">
                        {account.activeSessions} active session{account.activeSessions === 1 ? '' : 's'}
                        {account.lastActiveAt ? ` · last active ${formatDateTime(account.lastActiveAt)}` : ''}
                        {account.mfaEnabled ? ' · two-step sign-in on' : ''}
                      </p>
                    </div>
                    {account.protected ? (
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">Managed by a super admin</span>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {account.isActive ? (
                          <Button variant="outline" size="sm" onClick={() => openAction(account, 'disable')}>
                            <Power aria-hidden="true" /> Disable
                          </Button>
                        ) : (
                          <Button variant="outline" size="sm" onClick={() => openAction(account, 'enable')}>
                            <Power aria-hidden="true" /> Turn on
                          </Button>
                        )}
                        <Button variant="outline" size="sm" onClick={() => openAction(account, 'sign_out')} disabled={account.activeSessions === 0}>
                          <LogOut aria-hidden="true" /> Sign out everywhere
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => openAction(account, 'reset_password')}>
                          <KeyRound aria-hidden="true" /> Temporary password
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {accounts.data && accounts.data.items.length === 0 ? (
                <p className="p-6 text-sm text-zinc-500">No accounts match.</p>
              ) : null}
              <PaginationBar
                page={page}
                totalPages={Math.ceil((accounts.data?.total ?? 0) / PAGE_SIZE)}
                totalItems={accounts.data?.total ?? 0}
                pageSize={PAGE_SIZE}
                itemName="accounts"
                onPageChange={(next) => choose({ page: next === 1 ? '' : String(next) })}
              />
            </section>
          ) : null}

          {tab === 'sessions' ? (
            <section className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900" aria-label="Sign-in sessions">
              {sessions.error ? <p role="alert" className="p-4 text-sm text-red-700 dark:text-red-300">{sessions.error}</p> : null}
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {(sessions.data?.items ?? []).map((session) => (
                  <li key={session.id} className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center" data-testid="it-session-row">
                    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center bg-maroon/[0.07] text-maroon dark:bg-golden/10 dark:text-golden">
                      {session.deviceKind === 'mobile' ? <Smartphone className="h-4 w-4" /> : <Monitor className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-foreground">
                        {session.userName}
                        {session.current ? <span className="ml-2 bg-golden px-1.5 py-0.5 text-xs font-bold text-maroon-dark">This session</span> : null}
                      </p>
                      <p className="text-sm text-zinc-600 dark:text-zinc-400">
                        {ROLE_LABELS[session.userRole] ?? session.userRole}
                        {session.studentId ? ` · ${session.studentId}` : ''} ·{' '}
                        {session.deviceKind === 'mobile' ? 'Phone app' : session.deviceKind === 'web' ? 'Web browser' : 'Unknown device'}
                        {session.ipAddress ? ` · ${session.ipAddress}` : ''}
                      </p>
                      <p className="text-xs text-zinc-500">
                        Signed in {formatDateTime(session.createdAt)} · last refreshed {formatDateTime(session.lastActiveAt)} · ends{' '}
                        {formatDateTime(session.expiresAt)}
                      </p>
                      {session.userAgent ? <p className="truncate text-xs text-zinc-400" title={session.userAgent}>{session.userAgent}</p> : null}
                    </div>
                    {session.current ? null : session.protected ? (
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">Managed by a super admin</span>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setReason('')
                          setError('')
                          setEnding(session)
                        }}
                      >
                        <Unplug aria-hidden="true" /> End session
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {sessions.data && sessions.data.items.length === 0 ? <p className="p-6 text-sm text-zinc-500">No sessions match.</p> : null}
              <PaginationBar
                page={page}
                totalPages={Math.ceil((sessions.data?.total ?? 0) / PAGE_SIZE)}
                totalItems={sessions.data?.total ?? 0}
                pageSize={PAGE_SIZE}
                itemName="sessions"
                onPageChange={(next) => choose({ page: next === 1 ? '' : String(next) })}
              />
            </section>
          ) : null}

          {tab === 'diagnostics' ? <DiagnosticsView diagnostics={diagnostics} /> : null}
        </div>
      </main>

      <Dialog open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pending ? ACTION_COPY[pending.action].title : ''}</DialogTitle>
            <DialogDescription>
              {pending ? `${pending.account.fullName}. ${ACTION_COPY[pending.action].explain}` : ''}
            </DialogDescription>
          </DialogHeader>
          <ReasonForm
            reason={reason}
            setReason={setReason}
            error={error}
            busy={busy}
            verb={pending ? ACTION_COPY[pending.action].verb : 'Confirm'}
            onSubmit={confirmAction}
            onCancel={() => setPending(null)}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={ending !== null} onOpenChange={(open) => { if (!open) setEnding(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>End this session</DialogTitle>
            <DialogDescription>
              {ending ? `${ending.userName} is signed out on this one device. Their other devices stay signed in.` : ''}
            </DialogDescription>
          </DialogHeader>
          <ReasonForm
            reason={reason}
            setReason={setReason}
            error={error}
            busy={busy}
            verb="End session"
            onSubmit={confirmEnd}
            onCancel={() => setEnding(null)}
          />
        </DialogContent>
      </Dialog>

      <CredentialResultDialog credentials={credentials} onOpenChange={(open) => { if (!open) setCredentials(null) }} />
    </div>
  )
}

function ReasonForm(props: {
  reason: string
  setReason: (value: string) => void
  error: string
  busy: boolean
  verb: string
  onSubmit: (event: React.FormEvent) => void
  onCancel: () => void
}) {
  return (
    <form className="mt-4 space-y-3" onSubmit={props.onSubmit}>
      <Label htmlFor="it-reason">Reason (saved in the audit log)</Label>
      <Input
        id="it-reason"
        value={props.reason}
        maxLength={300}
        onChange={(event) => props.setReason(event.target.value)}
        placeholder="For example: phone stolen, reported by the student in person"
      />
      {props.error ? <p role="alert" className="text-sm text-red-600 dark:text-red-400">{props.error}</p> : null}
      <div className="flex justify-end gap-3 pt-2">
        <Button type="button" variant="outline" onClick={props.onCancel}>Cancel</Button>
        <Button type="submit" disabled={props.busy}>{props.busy ? 'Working…' : props.verb}</Button>
      </div>
    </form>
  )
}

function DiagnosticsView({ diagnostics }: { diagnostics: ReturnType<typeof useItDiagnostics> }) {
  const data = diagnostics.data
  return (
    <div className="space-y-5">
      <OpsHealthPanel diagnostics={diagnostics} />
      <section className="border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900" aria-labelledby="it-queues-title">
        <h2 id="it-queues-title" className="mb-3 font-heading text-base font-bold">Background jobs</h2>
        <div className="grid gap-4 lg:grid-cols-3">
          {(data?.queues ?? []).map((queue) => (
            <div key={queue.name} className="border border-zinc-200 p-3 dark:border-zinc-800" data-testid="it-queue">
              <p className="font-semibold">{queue.label}</p>
              <p className="font-mono text-xs text-zinc-500">{queue.name}</p>
              {queue.available ? (
                <>
                  <p className="mt-2 text-sm tabular-nums">
                    Waiting {queue.counts.waiting} · running {queue.counts.active} · delayed {queue.counts.delayed} ·{' '}
                    <span className={queue.counts.failed > 0 ? 'font-bold text-red-700 dark:text-red-300' : ''}>failed {queue.counts.failed}</span>
                  </p>
                  {queue.recentFailures.length > 0 ? (
                    <ul className="mt-2 space-y-1.5 text-xs">
                      {queue.recentFailures.map((failure) => (
                        <li key={failure.id} className="border-l-2 border-red-400 pl-2">
                          <span className="font-semibold">{failure.jobName}</span> · {failure.attempts} tries
                          {failure.failedAt ? ` · ${formatDateTime(failure.failedAt)}` : ''}
                          <span className="block break-words text-zinc-600 dark:text-zinc-400">{failure.reason}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : (
                <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">Not reachable (Redis is not configured or not answering).</p>
              )}
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900" aria-labelledby="it-mail-title">
          <h2 id="it-mail-title" className="mb-3 font-heading text-base font-bold">Email</h2>
          {data ? (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-zinc-500">Sending</dt>
              <dd className={data.mail.configured ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-amber-700 dark:text-amber-400'}>
                {data.mail.configured ? `On (${data.mail.driver})` : 'Off: no provider set up'}
              </dd>
              <dt className="text-zinc-500">Sent today</dt>
              <dd className="tabular-nums">{data.mail.sentToday} of {data.mail.dailyCap}</dd>
              <dt className="text-zinc-500">Waiting / sending</dt>
              <dd className="tabular-nums">{data.mail.queued} / {data.mail.sending}</dd>
              <dt className="text-zinc-500">Failed, last 7 days</dt>
              <dd className="tabular-nums">{data.mail.failedLast7Days}</dd>
              <dt className="text-zinc-500">Last sent</dt>
              <dd>{data.mail.lastSentAt ? formatDateTime(data.mail.lastSentAt) : 'Never'}</dd>
              <dt className="text-zinc-500">Delivery receipts</dt>
              <dd>{data.mail.webhookConfigured ? 'On' : 'Off'}</dd>
            </dl>
          ) : null}
          {data && data.mail.recentFailures.length > 0 ? (
            <ul className="mt-3 space-y-1 text-xs">
              {data.mail.recentFailures.map((failure, index) => (
                <li key={`${failure.at}-${index}`} className="border-l-2 border-red-400 pl-2">
                  {failure.kind} · {failure.errorCode ?? 'unknown error'} · {formatDateTime(failure.at)}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
        <section className="border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900" aria-labelledby="it-storage-title">
          <h2 id="it-storage-title" className="mb-3 font-heading text-base font-bold">File storage</h2>
          {data ? (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-zinc-500">Where</dt>
              <dd>{data.storage.driver === 's3' ? 'S3 bucket' : 'Server disk'}</dd>
              <dt className="text-zinc-500">Test write</dt>
              <dd className={data.storage.writable ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-red-700 dark:text-red-300'}>
                {data.storage.writable ? `Worked (${data.storage.latencyMs ?? 0} ms)` : 'Failed'}
              </dd>
              {data.storage.error ? (
                <>
                  <dt className="text-zinc-500">Error</dt>
                  <dd className="break-words">{data.storage.error}</dd>
                </>
              ) : null}
              <dt className="text-zinc-500">Checked</dt>
              <dd>{formatDateTime(data.storage.checkedAt)}</dd>
            </dl>
          ) : null}
        </section>
      </div>
      <p className="flex items-center gap-2 text-xs text-zinc-500">
        <LifeBuoy className="h-4 w-4" aria-hidden="true" />
        Job data and email contents are never shown here, only counts and error reasons.
      </p>
    </div>
  )
}

export default function ItConsolePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ItConsoleContent />
    </Suspense>
  )
}
