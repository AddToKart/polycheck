'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Activity, KeyRound, MonitorSmartphone, RefreshCw, ShieldOff, UserX, Users } from 'lucide-react'
import {
  CAMPUS_COURSES,
  IT_ACTIVITY_LABELS,
  canAccessItOperations,
  type ItAccountAction,
  type ItAccountPage,
  type ItAccountRow,
  type ItActivityKind,
  type ItActivityPage,
  type ItOverview,
  type ItSessionPage,
  type ItSessionRow,
  type User,
} from '@polycheck/shared'
import { api, requestUserLogout } from '@/lib/api-client'
import { Sidebar } from '@/components/layout/sidebar'
import { NoMatches, PageHeader, ResultsBar, StatusTabs, SummaryStrip, type SummaryFigure } from '@/components/list/ListParts'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { PageLoading } from '@/components/layout/PageLoading'
import { Button } from '@/components/ui/button'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { CredentialResultDialog, type CredentialSummary } from '@/components/admin/credential-result-dialog'
import { useItDiagnostics } from '@/components/it/OpsHealthPanel'
import { ItDiagnosticsView } from '@/components/it/ItDiagnosticsView'
import { ItAccountDrawer } from '@/components/it/ItAccountDrawer'
import { ItReasonDialog, type ReasonRequest } from '@/components/it/ItReasonDialog'
import { AccountRow, ActivityRow, SessionRow } from '@/components/it/ItConsoleParts'
import { EmptyState, FiguresSkeleton, RowsSkeleton } from '@/components/visual/visual'
import { activeFilters, type FilterDefinition } from '@/lib/list-filters'
import { IT_ACTION_COPY, IT_ROLE_LABELS, useMinuteClock } from '@/lib/it-console'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { usePagedList, useSettled } from '@/lib/hooks/use-paged-list'
import { signedInAs } from '@/lib/signed-in'
import { useNotifications } from '@/lib/notifications'

const PAGE_SIZE = 25
const FILTER_SCHEMA = {
  tab: { defaultValue: 'accounts', allowed: ['accounts', 'sessions', 'activity', 'diagnostics'] },
  q: { defaultValue: '' },
  role: { defaultValue: '', allowed: ['student', 'teacher', 'super_admin'] },
  status: { defaultValue: '', allowed: ['active', 'disabled'] },
  signedIn: { defaultValue: '', allowed: ['yes', 'no'] },
  twoStep: { defaultValue: '', allowed: ['on', 'off'] },
  setup: { defaultValue: '', allowed: ['must_change', 'invited'] },
  program: { defaultValue: '' },
  device: { defaultValue: '', allowed: ['mobile', 'web', 'unknown'] },
  since: { defaultValue: '', allowed: ['hour', 'day', 'week'] },
  activity: { defaultValue: '', allowed: ['recent', 'quiet'] },
  kind: { defaultValue: '', allowed: ['disabled', 'enabled', 'signed_out', 'password_reset', 'session_ended'] },
  mine: { defaultValue: '', allowed: ['true'] },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  sort: { defaultValue: '' },
  page: { defaultValue: '' },
  account: { defaultValue: '' },
} as const

type FilterKey = keyof typeof FILTER_SCHEMA
const LIST_KEYS: FilterKey[] = ['q', 'role', 'status', 'signedIn', 'twoStep', 'setup', 'program', 'device', 'since', 'activity', 'kind', 'mine', 'from', 'to', 'sort', 'page']
const cleared = Object.fromEntries(LIST_KEYS.map((key) => [key, ''])) as Partial<Record<FilterKey, string>>

const ACCOUNT_SORTS = [
  { value: '', label: 'Name (A–Z)' },
  { value: 'newest', label: 'Newest accounts' },
  { value: 'sessions', label: 'Most devices signed in' },
]
const SESSION_SORTS = [
  { value: '', label: 'Most recently used' },
  { value: 'newest', label: 'Newest sign-ins' },
  { value: 'oldest', label: 'Oldest sign-ins' },
  { value: 'expiring', label: 'Ending soonest' },
]

/** IT coordinators only. Super admins manage accounts from User Management and have no IT console. */
const canUseConsole = (user: User) => user.role === 'teacher' && canAccessItOperations(user)

function useOverview(enabled: boolean) {
  const [data, setData] = useState<ItOverview | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      setData(await api.getItOverview())
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The figures could not load.')
    }
  }, [])
  useEffect(() => {
    if (enabled) void load()
  }, [enabled, load])
  return { data, error, reload: load }
}

function ItConsoleContent() {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const [user, setUser] = useState<User | null>(signedInAs<User>(canUseConsole))
  const filters = useUrlFilters(FILTER_SCHEMA)
  const v = filters.values
  const tab = v.tab
  const page = Math.max(1, Number(v.page) || 1)
  const search = useSettled(v.q)
  const now = useMinuteClock()
  const diagnostics = useItDiagnostics()
  const overview = useOverview(user !== null)

  const [request, setRequest] = useState<ReasonRequest | null>(null)
  const [credentials, setCredentials] = useState<CredentialSummary | null>(null)
  const [drawerVersion, setDrawerVersion] = useState(0)

  useEffect(() => {
    const current = api.getCurrentUser()
    if (!current || !canUseConsole(current)) {
      router.replace('/faculty')
      return
    }
    setUser(current)
  }, [router])

  const set = (patch: Partial<Record<FilterKey, string>>) => filters.setFilters({ ...patch, page: patch.page ?? '' })

  const accountQuery =
    user && tab === 'accounts'
      ? {
          q: search.trim() || undefined,
          role: (v.role === 'student' || v.role === 'teacher' ? v.role : undefined) as 'student' | 'teacher' | undefined,
          status: (v.status || undefined) as 'active' | 'disabled' | undefined,
          signedIn: (v.signedIn || undefined) as 'yes' | 'no' | undefined,
          twoStep: (v.twoStep || undefined) as 'on' | 'off' | undefined,
          setup: (v.setup || undefined) as 'must_change' | 'invited' | undefined,
          program: v.program || undefined,
          sort: (v.sort || undefined) as 'newest' | 'sessions' | undefined,
          page,
          pageSize: PAGE_SIZE,
        }
      : null
  const accounts = usePagedList<NonNullable<typeof accountQuery>, ItAccountPage>(accountQuery, (next) => api.getItAccounts(next), 'Unable to load accounts', 'it-accounts')

  const sessionQuery =
    user && tab === 'sessions'
      ? {
          q: search.trim() || undefined,
          role: (v.role || undefined) as 'student' | 'teacher' | 'super_admin' | undefined,
          device: (v.device || undefined) as 'mobile' | 'web' | 'unknown' | undefined,
          since: (v.since || undefined) as 'hour' | 'day' | 'week' | undefined,
          activity: (v.activity || undefined) as 'recent' | 'quiet' | undefined,
          sort: (v.sort || undefined) as 'newest' | 'oldest' | 'expiring' | undefined,
          page,
          pageSize: PAGE_SIZE,
        }
      : null
  const sessions = usePagedList<NonNullable<typeof sessionQuery>, ItSessionPage>(sessionQuery, (next) => api.getItSessions(next), 'Unable to load sessions', 'it-sessions')

  const activityQuery =
    user && tab === 'activity'
      ? {
          kind: (v.kind || undefined) as ItActivityKind | undefined,
          mine: v.mine === 'true' ? true : undefined,
          from: v.from || undefined,
          to: v.to || undefined,
          page,
          pageSize: PAGE_SIZE,
        }
      : null
  const activity = usePagedList<NonNullable<typeof activityQuery>, ItActivityPage>(activityQuery, (next) => api.getItActivity(next), 'Unable to load IT activity', 'it-activity')

  const afterChange = () => {
    accounts.reload()
    sessions.reload()
    activity.reload()
    void overview.reload()
    setDrawerVersion((value) => value + 1)
  }

  const askAction = (account: ItAccountRow, action: ItAccountAction) => {
    const copy = IT_ACTION_COPY[action]
    setRequest({
      title: copy.title,
      verb: copy.verb,
      explain: copy.explain,
      when: copy.when,
      destructive: action === 'disable',
      person: {
        name: account.fullName,
        detail: [IT_ROLE_LABELS[account.role] ?? account.role, account.studentId ?? account.email].filter(Boolean).join(' · '),
      },
      run: async (reason) => {
        const result = await api.runItAccountAction(account.id, action, reason)
        const ended = result.sessionsEnded ? ` ${result.sessionsEnded} device${result.sessionsEnded === 1 ? '' : 's'} signed out.` : ''
        addNotification('success', copy.title, `${account.fullName}: done.${ended}`)
        if (result.temporaryPassword) {
          setCredentials({
            role: account.role === 'teacher' ? 'teacher' : 'student',
            name: account.fullName,
            identifier: account.studentId ?? account.email ?? account.id,
            password: result.temporaryPassword,
            expiresAt: result.temporaryPasswordExpiresAt,
          })
        }
        afterChange()
      },
    })
  }

  const askEnd = (session: ItSessionRow) =>
    setRequest({
      title: 'End this sign-in session',
      verb: 'End session',
      explain: `${session.userName} is signed out on this one device (${session.deviceLabel ?? 'unknown device'}). Their other devices stay signed in and the password does not change.`,
      when: 'Use it for one device you do not trust, such as a phone the person lost. To sign out every device, use Sign out everywhere on the account.',
      person: { name: session.userName, detail: [IT_ROLE_LABELS[session.userRole] ?? session.userRole, session.studentId].filter(Boolean).join(' · ') },
      run: async (reason) => {
        await api.endItSession(session.id, reason)
        addNotification('success', 'Session ended', `${session.userName} was signed out on that device.`)
        afterChange()
      },
    })

  if (!user) return <PageLoading />

  const o = overview.data
  const figures: SummaryFigure[] = o
    ? [
        {
          label: 'Signed in now',
          value: String(o.sessions.people),
          caption: `${o.sessions.total} sessions: ${o.sessions.mobile} on phones, ${o.sessions.web} in browsers`,
          icon: <MonitorSmartphone />,
          hero: true,
          meter: false,
          onSelect: () => set({ ...cleared, tab: 'sessions' }),
        },
        {
          label: 'Disabled accounts',
          value: String(o.accounts.disabled),
          caption: 'Cannot sign in until turned back on',
          icon: <UserX />,
          tone: o.accounts.disabled > 0 ? 'text-red-700 dark:text-red-300' : undefined,
          meter: false,
          onSelect: () => set({ ...cleared, tab: 'accounts', status: 'disabled' }),
        },
        {
          label: 'Waiting on a password',
          value: String(o.accounts.mustChangePassword + o.accounts.invited),
          caption: `${o.accounts.mustChangePassword} must change a temporary one · ${o.accounts.invited} not activated`,
          icon: <KeyRound />,
          meter: false,
          onSelect: () => set({ ...cleared, tab: 'accounts', setup: 'must_change' }),
        },
        {
          label: 'Staff without two-step',
          value: String(o.accounts.staffWithoutTwoStep),
          caption: 'Professors and administrators protected by a password only',
          icon: <ShieldOff />,
          meter: false,
          onSelect: () => set({ ...cleared, tab: 'accounts', role: 'teacher', twoStep: 'off' }),
        },
        {
          label: 'Two-step lockouts',
          value: String(o.twoStepLockouts24h),
          caption: 'Wrong sign-in codes, last 24 hours',
          icon: <ShieldOff />,
          tone: o.twoStepLockouts24h > 0 ? 'text-red-700 dark:text-red-300' : undefined,
          meter: false,
        },
        {
          label: 'IT changes this week',
          value: String(o.actionsLast7Days),
          caption: 'Every one has a reason in the audit log',
          icon: <Activity />,
          meter: false,
          onSelect: () => set({ ...cleared, tab: 'activity' }),
        },
      ]
    : []

  const accountFilters: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'it-role',
      label: 'Role',
      value: v.role === 'super_admin' ? '' : v.role,
      allLabel: 'Everyone',
      options: [
        { value: 'student', label: 'Students' },
        { value: 'teacher', label: 'Professors' },
      ],
      onChange: (value) => set({ role: value }),
      main: true,
    },
    {
      kind: 'select',
      id: 'it-status',
      label: 'Status',
      value: v.status,
      allLabel: 'Any status',
      options: [
        { value: 'active', label: 'Active' },
        { value: 'disabled', label: 'Disabled' },
      ],
      onChange: (value) => set({ status: value }),
      main: true,
    },
    {
      kind: 'select',
      id: 'it-signed-in',
      label: 'Signed in',
      value: v.signedIn,
      allLabel: 'Either',
      options: [
        { value: 'yes', label: 'Signed in somewhere' },
        { value: 'no', label: 'Not signed in' },
      ],
      onChange: (value) => set({ signedIn: value }),
      main: true,
    },
    {
      kind: 'select',
      id: 'it-two-step',
      label: 'Two-step sign-in',
      value: v.twoStep,
      allLabel: 'Either',
      options: [
        { value: 'on', label: 'On' },
        { value: 'off', label: 'Off' },
      ],
      onChange: (value) => set({ twoStep: value }),
    },
    {
      kind: 'select',
      id: 'it-setup',
      label: 'Password',
      value: v.setup,
      allLabel: 'Any',
      options: [
        { value: 'must_change', label: 'Must change a temporary password' },
        { value: 'invited', label: 'Invited, not activated yet' },
      ],
      onChange: (value) => set({ setup: value }),
    },
    {
      kind: 'select',
      id: 'it-program',
      label: 'Program',
      value: v.program,
      allLabel: 'All programs',
      options: CAMPUS_COURSES.map((course) => ({ value: course.code, label: `${course.code} · ${course.name}` })),
      onChange: (value) => set({ program: value }),
    },
  ]

  const sessionFilters: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'it-session-role',
      label: 'Role',
      value: v.role,
      allLabel: 'Everyone',
      options: [
        { value: 'student', label: 'Students' },
        { value: 'teacher', label: 'Professors' },
        { value: 'super_admin', label: 'Administrators' },
      ],
      onChange: (value) => set({ role: value }),
      main: true,
    },
    {
      kind: 'select',
      id: 'it-device',
      label: 'Device',
      value: v.device,
      allLabel: 'Any device',
      options: [
        { value: 'mobile', label: 'Phone app' },
        { value: 'web', label: 'Web browser' },
        { value: 'unknown', label: 'Unknown device' },
      ],
      onChange: (value) => set({ device: value }),
      main: true,
    },
    {
      kind: 'select',
      id: 'it-activity-level',
      label: 'Last used',
      value: v.activity,
      allLabel: 'Any time',
      options: [
        { value: 'recent', label: 'In the last 24 hours' },
        { value: 'quiet', label: 'Not for 7 days or more' },
      ],
      onChange: (value) => set({ activity: value }),
      main: true,
    },
    {
      kind: 'select',
      id: 'it-since',
      label: 'Signed in',
      value: v.since,
      allLabel: 'Any time',
      options: [
        { value: 'hour', label: 'In the last hour' },
        { value: 'day', label: 'In the last 24 hours' },
        { value: 'week', label: 'In the last 7 days' },
      ],
      onChange: (value) => set({ since: value }),
    },
  ]

  const activityFilters: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'it-kind',
      label: 'Change',
      value: v.kind,
      allLabel: 'Every change',
      options: (Object.keys(IT_ACTIVITY_LABELS) as ItActivityKind[]).map((key) => ({ value: key, label: IT_ACTIVITY_LABELS[key] })),
      onChange: (value) => set({ kind: value }),
      main: true,
    },
    {
      kind: 'select',
      id: 'it-mine',
      label: 'Made by',
      value: v.mine,
      allLabel: 'Any IT coordinator',
      options: [{ value: 'true', label: 'Me' }],
      onChange: (value) => set({ mine: value }),
      main: true,
    },
    {
      kind: 'date',
      id: 'it-date',
      label: 'Date',
      from: v.from,
      to: v.to,
      onChange: (range) => set({ from: range.from, to: range.to }),
      main: true,
    },
  ]

  const currentFilters = tab === 'accounts' ? accountFilters : tab === 'sessions' ? sessionFilters : activityFilters
  const clearList = () => set({ ...cleared })
  const openAccount = (id: string | null) => filters.setFilters({ account: id ?? '' })

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 md:flex-row dark:bg-brand-black">
      <Sidebar user={user} onLogout={() => { void requestUserLogout().then((outcome) => { if (outcome.loggedOut) router.push('/') }) }} />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            eyebrow="IT Operations Suite"
            title="IT Console"
            description="Help someone who is locked out, shut a door that should be closed, and check that email, storage and background jobs work. Every change asks why and is saved in the audit log."
            facts={
              o
                ? [
                    { label: 'Accounts', value: `${o.accounts.total.toLocaleString()} (${o.accounts.students.toLocaleString()} students · ${o.accounts.professors} professors)` },
                    { label: 'New sign-ins, 24 h', value: o.sessions.startedLast24h.toLocaleString() },
                    { label: 'You can change', value: 'Students and professors' },
                  ]
                : undefined
            }
            actions={
              <Button
                variant="outline"
                className="border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white"
                onClick={() => {
                  void overview.reload()
                  afterChange()
                  if (tab === 'diagnostics') void diagnostics.reload()
                }}
              >
                <RefreshCw aria-hidden="true" /> Refresh
              </Button>
            }
          />

          <div className="mb-5">
            {o ? <SummaryStrip label="IT figures" figures={figures} /> : overview.error ? (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">{overview.error}</p>
            ) : (
              <FiguresSkeleton figures={6} />
            )}
          </div>

          <StatusTabs
            label="IT console sections"
            className="mb-4"
            value={tab}
            onChange={(value) => filters.setFilters({ ...cleared, tab: value })}
            tabs={[
              { value: 'accounts', label: 'Accounts', count: o?.accounts.total },
              { value: 'sessions', label: 'Signed-in devices', count: o?.sessions.total },
              { value: 'activity', label: 'IT activity', count: o?.actionsLast7Days },
              { value: 'diagnostics', label: 'System checks' },
            ]}
          />

          {tab !== 'diagnostics' ? (
            <>
              <TabIntro tab={tab} />
              <FilterToolbar
                label={`${tab} filters`}
                search={
                  tab === 'activity'
                    ? undefined
                    : { id: 'it-search', value: v.q, onChange: (value) => set({ q: value }), placeholder: 'Name, student number or email' }
                }
                filters={currentFilters}
                onClearAll={clearList}
              />
            </>
          ) : null}

          {tab === 'accounts' ? (
            <ListBlock
              busy={accounts.busy}
              loading={accounts.loading}
              error={accounts.error}
              onRetry={accounts.reload}
              shown={accounts.data?.items.length ?? 0}
              total={accounts.data?.total}
              noun="account"
              sort={{ id: 'it-account-sort', value: v.sort, options: ACCOUNT_SORTS, onChange: (value) => set({ sort: value }) }}
              empty={<NoMatches things="accounts" active={activeFilters(accountFilters)} search={v.q} onClearAll={clearList} />}
              page={page}
              onPage={(next) => set({ page: next === 1 ? '' : String(next) })}
            >
              {(accounts.data?.items ?? []).map((account) => (
                <AccountRow key={account.id} account={account} now={now} onOpen={() => openAccount(account.id)} onAction={(action) => askAction(account, action)} />
              ))}
            </ListBlock>
          ) : null}

          {tab === 'sessions' ? (
            <ListBlock
              busy={sessions.busy}
              loading={sessions.loading}
              error={sessions.error}
              onRetry={sessions.reload}
              shown={sessions.data?.items.length ?? 0}
              total={sessions.data?.total}
              noun="signed-in device"
              sort={{ id: 'it-session-sort', value: v.sort, options: SESSION_SORTS, onChange: (value) => set({ sort: value }) }}
              empty={<NoMatches things="signed-in devices" active={activeFilters(sessionFilters)} search={v.q} onClearAll={clearList} />}
              page={page}
              onPage={(next) => set({ page: next === 1 ? '' : String(next) })}
            >
              {(sessions.data?.items ?? []).map((session) => (
                <SessionRow key={session.id} session={session} now={now} onEnd={() => askEnd(session)} onOpenPerson={() => openAccount(session.userId)} />
              ))}
            </ListBlock>
          ) : null}

          {tab === 'activity' ? (
            <ListBlock
              busy={activity.busy}
              loading={activity.loading}
              error={activity.error}
              onRetry={activity.reload}
              shown={activity.data?.items.length ?? 0}
              total={activity.data?.total}
              noun="change"
              empty={
                activeFilters(activityFilters).length > 0 ? (
                  <NoMatches things="changes" active={activeFilters(activityFilters)} onClearAll={clearList} />
                ) : (
                  <EmptyState icon={<Users />} title="No IT changes yet" message="When anyone disables an account, signs someone out or issues a temporary password, it is listed here with the reason they gave." />
                )
              }
              page={page}
              onPage={(next) => set({ page: next === 1 ? '' : String(next) })}
            >
              {(activity.data?.items ?? []).map((entry) => (
                <ActivityRow key={entry.id} entry={entry} now={now} onOpenPerson={entry.targetId ? () => openAccount(entry.targetId) : undefined} />
              ))}
            </ListBlock>
          ) : null}

          {tab === 'diagnostics' ? <ItDiagnosticsView diagnostics={diagnostics} /> : null}
        </div>
      </main>

      <ItAccountDrawer
        accountId={v.account || null}
        now={now}
        version={drawerVersion}
        onOpenChange={(open) => {
          if (!open) openAccount(null)
        }}
        onAction={(detail, action) => askAction(detail.account, action)}
        onEndSession={askEnd}
      />
      <ItReasonDialog request={request} onClose={() => setRequest(null)} />
      <CredentialResultDialog credentials={credentials} onOpenChange={(open) => { if (!open) setCredentials(null) }} />
    </div>
  )
}

const INTROS: Record<string, string> = {
  accounts:
    'Every account, with its state and where it is signed in. Open one for its devices and history. Administrator and IT coordinator accounts can be read here but are changed by a super admin.',
  sessions:
    'Every phone and browser signed in right now. End one device you do not trust; the person’s other devices stay signed in.',
  activity: 'Every change made from this console, by any IT coordinator, with the reason they gave.',
}

function TabIntro({ tab }: { tab: string }) {
  return INTROS[tab] ? <p className="mb-3 max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">{INTROS[tab]}</p> : null
}

function ListBlock(props: {
  busy: boolean
  loading: boolean
  error: string
  onRetry: () => void
  shown: number
  total?: number
  noun: string
  sort?: { id: string; value: string; options: Array<{ value: string; label: string }>; onChange: (value: string) => void }
  empty: React.ReactNode
  page: number
  onPage: (page: number) => void
  children: React.ReactNode
}) {
  const total = props.total ?? 0
  return (
    <section aria-label={`${props.noun} list`}>
      <ResultsBar shown={props.shown} total={props.total} noun={props.noun} busy={props.busy} sort={props.sort} />
      {props.error ? (
        <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {props.error}
          <Button size="sm" variant="outline" onClick={props.onRetry}>
            Try again
          </Button>
        </div>
      ) : null}
      {props.loading ? (
        <RowsSkeleton rows={6} />
      ) : props.shown === 0 && !props.error ? (
        props.empty
      ) : (
        <div className="border border-zinc-200 bg-white shadow-[0_1px_2px_rgba(74,10,11,0.05)] dark:border-zinc-800 dark:bg-zinc-900">
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">{props.children}</ul>
          <PaginationBar
            page={props.page}
            totalPages={Math.ceil(total / PAGE_SIZE)}
            totalItems={total}
            pageSize={PAGE_SIZE}
            itemName={`${props.noun}s`}
            onPageChange={props.onPage}
          />
        </div>
      )}
    </section>
  )
}

export default function ItConsolePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ItConsoleContent />
    </Suspense>
  )
}
