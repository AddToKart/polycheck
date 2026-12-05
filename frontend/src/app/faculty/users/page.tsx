'use client'

import { Suspense, useEffect, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { NoMatches, PageHeader, StatusTabs } from '@/components/list/ListParts'
import { RowMenu, type RowAction } from '@/components/list/RowMenu'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { useSettled } from '@/lib/hooks/use-paged-list'
import { activeFilters, type FilterDefinition } from '@/lib/list-filters'
import { campusCourseCodes, type Section } from '@polycheck/shared'
import { formatSectionHeading } from '@polycheck/shared/utils'
import {
  FileUp,
  Info,
  KeyRound,
  Power,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  ShieldOff,
  ShieldPlus,
  UserCog,
} from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { canAccessUserAdmin } from '@polycheck/shared'
import type { AdminUserPage, User } from '@polycheck/shared'
import { Sidebar } from '@/components/layout/sidebar'
import { Monogram } from '@/components/visual/visual'
import { BulkImportDialog } from '@/components/import/BulkImportDialog'
import { CreateAdminDialog } from '@/components/admin/create-admin-dialog'
import { ProgramSelect } from '@/components/admin/ProgramSelect'
import { CredentialResultDialog, type CredentialSummary } from '@/components/admin/credential-result-dialog'
import { UserProfileDialog } from '@/components/admin/user-profile-dialog'
import { UserRoleDialog } from '@/components/admin/user-role-dialog'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useNotifications } from '@/lib/notifications'
import { LoadingSpinner } from '@/lib/hooks'
import {
  assignableRoleFor,
  buildUserFilters,
  canManageUser,
  emptyUserPage,
  isDepartmentScopedAdmin,
  isInstitutionAdmin,
  MAX_USER_PAGE_SIZE,
  roleLabel,
  roleTabLabel,
  USER_PAGE_SIZE,
  userPageCount,
  userPageNumber,
  userRangeLabel,
  userStatusLabel,
  activationMailLabel,
  type UserRoleTab,
  type UserStatusFilter,
} from '@/lib/admin-users'
import { recall, remember, useRemembered } from '@/lib/remembered'
import { PageLoading } from '@/components/layout/PageLoading'
import { signedInAs } from '@/lib/signed-in'
import { YearLevelSelect } from '@/components/sections/SectionNameField'

const FILTER_SCHEMA = {
  tab: { defaultValue: 'teacher', allowed: ['teacher', 'student', 'super_admin'] },
  q: { defaultValue: '' },
  status: { defaultValue: '', allowed: ['active', 'inactive', 'pending'] },
  course: { defaultValue: '' },
  year: { defaultValue: '', allowed: ['1', '2', '3', '4', '5'] },
  sectionId: { defaultValue: '' },
  page: { defaultValue: '' },
} as const

const DESKTOP_MEDIA_QUERY = '(min-width: 768px)'

function subscribeToDesktopLayout(onChange: () => void) {
  const query = window.matchMedia(DESKTOP_MEDIA_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/**
 * The desktop table and the phone card list carry the same names and actions.
 * Rendering both at once would duplicate every row in the accessibility tree
 * (and in text-based E2E locators), so only the layout for the current
 * breakpoint is mounted. `md` matches the CSS breakpoint used below.
 */
function useDesktopLayout() {
  return useSyncExternalStore(
    subscribeToDesktopLayout,
    () => window.matchMedia(DESKTOP_MEDIA_QUERY).matches,
    () => true,
  )
}

function UserRowActions({
  row,
  actorRole,
  busy,
  touchTarget = false,
  onEdit,
  onChangeRole,
  onResetPassword,
  onToggleStatus,
  onResendActivation,
  onResetMfa,
  actorId,
}: {
  row: User
  actorRole: User['role']
  busy: boolean
  touchTarget?: boolean
  onEdit: (target: User) => void
  onChangeRole: (target: User) => void
  onResetPassword: (target: User) => void
  onToggleStatus: (target: User) => void
  onResendActivation?: (target: User) => void
  /** Clears another staff account's two-step sign-in (lost phone). */
  onResetMfa?: (target: User) => void
  actorId?: string
}) {
  const canResetMfa = Boolean(onResetMfa && row.mfaEnabled && row.role !== 'student' && row.id !== actorId)
  if (!canManageUser(row)) {
    if (canResetMfa) {
      return (
        <div className={touchTarget ? 'flex items-center gap-2' : 'flex items-center justify-end gap-2'}>
          <Button variant="outline" size="sm" className={touchTarget ? 'min-h-11' : undefined} onClick={() => onResetMfa?.(row)}>
            <ShieldOff className="h-3.5 w-3.5" /> Reset two-step sign-in
          </Button>
        </div>
      )
    }
    return (
      <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
        Managed by operations
      </span>
    )
  }

  const touchClass = touchTarget ? 'min-h-11' : undefined
  const actions: RowAction[] = [
    ...(actorRole === 'super_admin' && assignableRoleFor(row)
      ? [{ label: 'Change role', icon: <UserCog />, onSelect: () => onChangeRole(row) }]
      : []),
    ...(row.activationPending && onResendActivation
      ? [{ label: 'Resend activation', icon: <Mail />, disabled: busy, onSelect: () => onResendActivation(row) }]
      : []),
    { label: 'Reset password', icon: <KeyRound />, onSelect: () => onResetPassword(row) },
    ...(canResetMfa
      ? [{ label: 'Reset two-step sign-in', icon: <ShieldOff />, onSelect: () => onResetMfa?.(row) }]
      : []),
    {
      label: row.isActive ? 'Disable' : 'Enable',
      icon: <Power />,
      disabled: busy,
      destructive: row.isActive,
      onSelect: () => onToggleStatus(row),
    },
  ]

  return (
    <div className={touchTarget ? 'flex items-center gap-2' : 'flex items-center justify-end gap-2'}>
      {busy ? <span className="text-xs text-zinc-500">Saving…</span> : null}
      <Button variant="outline" size="sm" className={touchClass} onClick={() => onEdit(row)}>
        <Pencil className="h-3.5 w-3.5" /> Edit
      </Button>
      <RowMenu label={`More actions for ${row.fullName}`} actions={actions} />
    </div>
  )
}

function UsersContent() {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const [user, setUser] = useState<User | null>(signedInAs<User>(canAccessUserAdmin))
  const urlFilters = useUrlFilters(FILTER_SCHEMA)
  const { q: searchInput, course, year, sectionId } = urlFilters.values
  const tab = urlFilters.values.tab as UserRoleTab
  const status = urlFilters.values.status as UserStatusFilter
  const offset = (Math.max(1, Number(urlFilters.values.page) || 1) - 1) * USER_PAGE_SIZE
  // Typing waits a moment before asking the server.
  const search = useSettled(searchInput)
  const [sections, setSections] = useRemembered<Section[]>('users:sections', [])
  // The rows on screen stay while another tab, filter or page is on its way.
  const [page, setPage] = useState<AdminUserPage>(emptyUserPage)
  const [pageKnown, setPageKnown] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshToken, setRefreshToken] = useState(0)
  const [inactiveStudents, setInactiveStudents] = useState(0)
  const [activatingAll, setActivatingAll] = useState(false)
  const [resendingAll, setResendingAll] = useState(false)
  const [busyUserId, setBusyUserId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [showCreateTeacher, setShowCreateTeacher] = useState(false)
  const [showCreateStudent, setShowCreateStudent] = useState(false)
  const [showCreateAdmin, setShowCreateAdmin] = useState(false)
  const [showImportStudents, setShowImportStudents] = useState(false)
  const [editTarget, setEditTarget] = useState<User | null>(null)
  const [roleTarget, setRoleTarget] = useState<User | null>(null)
  const [resetTarget, setResetTarget] = useState<User | null>(null)
  const [mfaTarget, setMfaTarget] = useState<User | null>(null)
  const [mfaReason, setMfaReason] = useState('')
  const [credentials, setCredentials] = useState<CredentialSummary | null>(null)
  const [teacherForm, setTeacherForm] = useState({ fullName: '', email: '' })
  const [studentForm, setStudentForm] = useState({
    fullName: '',
    studentId: '',
    email: '',
    program: '',
    yearLevel: '1',
  })
  const desktopLayout = useDesktopLayout()

  const institutionAdmin = user
    ? isInstitutionAdmin({ role: user.role, scope: (user as User & { scope?: string | null }).scope })
    : false
  const departmentScoped = user
    ? isDepartmentScopedAdmin({ role: user.role, scope: (user as User & { scope?: string | null }).scope })
    : false
  // Only an administrator who was already limited to one department stays inside it.
  const departmentPinned = departmentScoped
  const effectiveDepartment = departmentPinned ? (user?.department ?? '') : ''
  // WEB-13: the fetch effects key on the account id, not the profile object —
  // `polycheck-auth-changed` can hand back an equivalent profile (same id) and
  // must not refetch the paginated table.
  const userId = user?.id ?? null

  useEffect(() => {
    const syncUser = () => {
      const current = api.getCurrentUser()
      if (!current || !canAccessUserAdmin(current)) {
        router.replace('/faculty')
        return
      }
      // SessionGuard revalidates in the background; keep scope-derived UI
      // (Add Super Admin, role tabs) in sync with it.
      setUser(current)
    }
    syncUser()
    window.addEventListener('polycheck-auth-changed', syncUser)
    return () => window.removeEventListener('polycheck-auth-changed', syncUser)
  }, [router])

  // The choices behind the Section filter. Without them the list still works.
  useEffect(() => {
    if (!userId) return
    let active = true
    Promise.resolve()
      .then(() => api.getSections())
      .then((result) => active && setSections(result))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [userId, setSections])

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    let active = true
    setLoading(true)
    setError('')
    const asked = buildUserFilters(
      tab,
      {
        q: search,
        department: effectiveDepartment,
        status: tab !== 'student' && status === 'pending' ? '' : status,
        course,
        yearLevel: Number(year) || undefined,
        sectionId,
      },
      offset,
    )
    const slot = `users:page:${JSON.stringify(asked)}`
    const earlier = recall<AdminUserPage>(slot)
    if (earlier) {
      setPage(earlier.value)
      setPageKnown(true)
    }
    api
      .getUsers(asked, { signal: controller.signal })
      .then((nextPage) => {
        if (!active) return
        remember(slot, nextPage)
        setPage(nextPage)
        setPageKnown(true)
      })
      .catch((cause) => {
        if (!active || controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : 'Unable to load user accounts')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [course, effectiveDepartment, offset, refreshToken, search, sectionId, status, tab, userId, year])

  useEffect(() => {
    if (!userId) return
    let active = true
    api
      .getUsers({ role: 'student', status: 'inactive', limit: 1, offset: 0 })
      .then((result) => {
        if (active) setInactiveStudents(result.total)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [refreshToken, userId])

  if (!user) return <PageLoading />

  const refresh = () => setRefreshToken((value) => value + 1)

  const openResetPassword = (target: User) => {
    setError('')
    setResetTarget(target)
  }

  const openResetMfa = (target: User) => {
    setError('')
    setMfaReason('')
    setMfaTarget(target)
  }

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  const selectTab = (nextTab: UserRoleTab) => {
    // Course, year and section belong to one tab each.
    urlFilters.setFilters({ tab: nextTab, page: '', course: '', year: '', sectionId: '', status: '' })
    setError('')
  }

  /** A new choice starts again at the first page. */
  const choose = (patch: Partial<Record<keyof typeof FILTER_SCHEMA, string>>) =>
    urlFilters.setFilters({ ...patch, page: patch.page ?? '' })

  const clearFilters = () => choose({ q: '', status: '', course: '', year: '', sectionId: '' })

  const goToOffset = (next: number) => {
    const wanted = Math.floor(next / USER_PAGE_SIZE) + 1
    urlFilters.setFilter('page', wanted > 1 ? String(wanted) : '')
  }

  const studentTab = tab === 'student'
  const definitions: FilterDefinition[] = [
    ...(studentTab
      ? [
          {
            kind: 'select' as const,
            id: 'user-course',
            label: 'Course',
            main: true,
            value: course,
            allLabel: 'All courses',
            options: campusCourseCodes().map((value) => ({ value, label: value })),
            onChange: (value: string) => choose({ course: value }),
          },
        ]
      : []),
    {
      kind: 'select',
      id: 'user-status',
      label: 'Status',
      main: true,
      value: status,
      allLabel: 'All statuses',
      options: [
        { value: 'active', label: 'Active' },
        { value: 'inactive', label: 'Inactive (provisioned)' },
        ...(studentTab ? [{ value: 'pending', label: 'Awaiting activation' }] : []),
      ],
      onChange: (value) => choose({ status: value }),
    },
    ...(studentTab
      ? [
          {
            kind: 'select' as const,
            id: 'user-year',
            label: 'Year level',
            value: year,
            allLabel: 'All year levels',
            options: ['1', '2', '3', '4', '5'].map((value) => ({ value, label: `Year ${value}` })),
            onChange: (value: string) => choose({ year: value }),
          },
          {
            kind: 'select' as const,
            id: 'user-section',
            label: 'Enrolled in section',
            value: sectionId,
            allLabel: 'Any section',
            options: sections
              .map((section) => ({
                value: section.id,
                label: `${formatSectionHeading(section)} · ${section.teacherName} · ${section.semester}`,
              }))
              .sort((left, right) => left.label.localeCompare(right.label)),
            onChange: (value: string) => choose({ sectionId: value }),
          },
        ]
      : []),
  ]
  const chips = activeFilters(definitions)

  const handleCreateTeacher = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const created = await api.createTeacher({
        fullName: teacherForm.fullName,
        email: teacherForm.email,
        // A professor has no department. Only an administrator limited to one still creates inside it.
        department: departmentPinned ? (user?.department ?? undefined) : undefined,
      })
      setTeacherForm({ fullName: '', email: '' })
      setShowCreateTeacher(false)
      goToOffset(0)
      refresh()
      const suffix = created.temporaryPassword
        ? 'A temporary password was generated. Share it with the professor in person.'
        : 'The professor can sign in with the temporary password.'
      addNotification('success', 'Professor account created', suffix)
      if (created.temporaryPassword) {
        setCredentials({
          role: 'teacher',
          name: created.fullName,
          identifier: created.email ?? '',
          password: created.temporaryPassword,
          expiresAt: created.temporaryPasswordExpiresAt,
        })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create professor account')
    } finally {
      setSubmitting(false)
    }
  }

  const handleCreateStudent = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const created = await api.createStudent({
        fullName: studentForm.fullName,
        studentId: studentForm.studentId,
        email: studentForm.email.trim() || undefined,
        program: studentForm.program,
        yearLevel: Number(studentForm.yearLevel),
      })
      setStudentForm({ fullName: '', studentId: '', email: '', program: '', yearLevel: '1' })
      setShowCreateStudent(false)
      goToOffset(0)
      refresh()
      addNotification(
        'success',
        'Student account created',
        'A temporary password was generated. Share it with the student in person; they must change it at first sign-in.',
      )
      if (created.temporaryPassword) {
        setCredentials({
          role: 'student',
          name: created.fullName,
          identifier: created.studentId,
          password: created.temporaryPassword,
          expiresAt: created.temporaryPasswordExpiresAt,
        })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create student account')
    } finally {
      setSubmitting(false)
    }
  }

  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!resetTarget) return
    setSubmitting(true)
    setError('')
    try {
      const result = await api.resetUserPassword(resetTarget.id)
      setResetTarget(null)
      addNotification(
        'success',
        'Password reset',
        `A temporary password was issued for ${resetTarget.fullName}; existing sessions were revoked.`,
      )
      if (result.temporaryPassword) {
        setCredentials({
          role: resetTarget.role === 'teacher' ? 'teacher' : 'student',
          name: resetTarget.fullName,
          identifier: resetTarget.studentId ?? resetTarget.email ?? resetTarget.id,
          password: result.temporaryPassword,
          expiresAt: result.temporaryPasswordExpiresAt,
        })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reset password')
    } finally {
      setSubmitting(false)
    }
  }

  const handleResetMfa = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!mfaTarget) return
    if (mfaReason.trim().length < 5) {
      setError('Say why, in at least 5 characters (for example: lost phone, confirmed in person).')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await api.resetUserMfa(mfaTarget.id, mfaReason.trim())
      addNotification(
        'success',
        'Two-step sign-in reset',
        `${mfaTarget.fullName} was signed out and will set up two-step sign-in again at the next sign-in.`,
      )
      setMfaTarget(null)
      refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reset two-step sign-in')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSetStatus = async (target: User) => {
    setBusyUserId(target.id)
    setError('')
    try {
      await api.setUserStatus(target.id, !target.isActive)
      refresh()
      addNotification(
        'success',
        target.isActive ? 'Account disabled' : 'Account enabled',
        `${target.fullName} ${target.isActive ? 'can no longer sign in' : 'can sign in again'}.`,
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update account')
    } finally {
      setBusyUserId(null)
    }
  }

  const toggleStatus = (target: User) => {
    // Disabling signs the person out everywhere, so it is not a one-click action.
    if (
      target.isActive &&
      !window.confirm(`Disable ${target.fullName}'s account? They are signed out and cannot sign in until you enable it again.`)
    ) {
      return
    }
    void handleSetStatus(target)
  }

  const handleResendActivation = async (target: User) => {
    setBusyUserId(target.id)
    setError('')
    try {
      const result = await api.resendActivation(target.id)
      refresh()
      addNotification(
        'success',
        result.alreadyQueued ? 'Already queued' : 'Activation email queued',
        result.alreadyQueued
          ? `An activation email for ${target.fullName} is already on its way.`
          : `${target.fullName} will receive a new activation link shortly.`,
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to re-send the activation email')
    } finally {
      setBusyUserId(null)
    }
  }

  const handleResendAllPending = async () => {
    setResendingAll(true)
    setError('')
    try {
      const result = await api.resendPendingActivation()
      refresh()
      const parts = [
        `${result.queued} queued`,
        ...(result.alreadyQueued > 0 ? [`${result.alreadyQueued} already on the way`] : []),
        ...(result.noEmail > 0 ? [`${result.noEmail} have no email (reset their password instead)`] : []),
      ]
      addNotification('success', 'Activation emails', parts.join(' · '))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to re-send activation emails')
    } finally {
      setResendingAll(false)
    }
  }

  const fetchInactiveStudents = async () => {
    const collected: User[] = []
    let nextOffset = 0
    for (;;) {
      const result = await api.getUsers({
        role: 'student',
        status: 'inactive',
        limit: MAX_USER_PAGE_SIZE,
        offset: nextOffset,
      })
      collected.push(...result.data)
      if (!result.hasMore || result.data.length === 0) break
      nextOffset += result.limit
    }
    return collected
  }

  const handleActivateAllInactive = async () => {
    if (inactiveStudents === 0) return
    if (!window.confirm(`Activate ${inactiveStudents} provisioned/inactive student account(s)?`)) return
    setActivatingAll(true)
    setError('')
    let activated = 0
    try {
      const targets = await fetchInactiveStudents()
      for (const student of targets) {
        await api.setUserStatus(student.id, true)
        activated += 1
      }
      addNotification('success', 'Accounts activated', `${activated} student account(s) can now sign in.`)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `${cause.message} (${activated} activated before the failure)`
          : 'Unable to activate all accounts',
      )
    } finally {
      setActivatingAll(false)
      refresh()
    }
  }

  const openCreateDialog = () => {
    setError('')
    if (tab === 'teacher') {
      setShowCreateTeacher(true)
    } else if (tab === 'student') {
      setShowCreateStudent(true)
    }
  }

  const tabs: UserRoleTab[] = institutionAdmin ? ['teacher', 'student', 'super_admin'] : ['teacher', 'student']

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="User Management"
            description="Accounts for students, professors and administrators."
            actions={
              <>
                {tab === 'student' ? (
                  <Button variant="outline" onClick={() => setShowImportStudents(true)}>
                    <FileUp className="w-4 h-4" />
                    Import Students
                  </Button>
                ) : null}
                {institutionAdmin ? (
                  <Button variant="outline" onClick={() => setShowCreateAdmin(true)}>
                    <ShieldPlus className="w-4 h-4" />
                    Add Super Admin
                  </Button>
                ) : null}
                {tab !== 'super_admin' ? (
                  <Button onClick={openCreateDialog}>
                    <Plus className="w-4 h-4" />
                    Add {tab === 'teacher' ? 'Professor' : 'Student'}
                  </Button>
                ) : null}
              </>
            }
          />

          {departmentScoped ? (
            <div className="mb-4 flex items-start gap-3 border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                <span className="font-bold">Department scope</span> - this console only lists and manages accounts in{' '}
                {user.department ?? 'your department'}. Institution-wide actions are hidden.
              </p>
            </div>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="mb-4 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
            >
              {error}
            </p>
          ) : null}

          <StatusTabs
            className="mb-3"
            label="Filter accounts by role"
            value={tab}
            onChange={(value) => selectTab(value as UserRoleTab)}
            tabs={tabs.map((entry) => ({ value: entry, label: roleTabLabel(entry) }))}
          />

          <FilterToolbar
            label="Account filters"
            search={{
              id: 'user-search',
              label: 'Search accounts',
              value: searchInput,
              onChange: (value) => choose({ q: value }),
              placeholder: 'Name, email, or student number',
            }}
            filters={definitions}
            onClearAll={clearFilters}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 py-3">
            <p className="text-sm font-semibold text-foreground" role="status">
              {loading ? 'Loading accounts…' : userRangeLabel(page)}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {tab === 'student' && inactiveStudents > 0 ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={activatingAll}
                  onClick={() => void handleActivateAllInactive()}
                >
                  {activatingAll ? 'Activating…' : `Activate all inactive (${inactiveStudents})`}
                </Button>
              ) : null}
              {tab === 'student' && status === 'pending' && page.total > 0 ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={resendingAll}
                  onClick={() => void handleResendAllPending()}
                >
                  <Mail className="h-3.5 w-3.5" />
                  {resendingAll ? 'Queuing…' : `Resend to all pending (${page.total})`}
                </Button>
              ) : null}
              <Button size="sm" variant="outline" onClick={refresh} disabled={loading}>
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          </div>

          <Card>
            <CardContent className="p-0">
              {(loading && page.data.length === 0) || (!pageKnown && !error) ? (
                <div className="flex min-h-64 items-center justify-center">
                  <LoadingSpinner size="lg" />
                </div>
              ) : page.data.length === 0 ? (
                chips.length > 0 || searchInput ? (
                  <NoMatches things="accounts" active={chips} search={searchInput} onClearAll={clearFilters} />
                ) : (
                  <div className="p-12 text-center text-sm text-zinc-500 dark:text-zinc-400">No accounts here yet.</div>
                )
              ) : desktopLayout ? (
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-zinc-200 bg-zinc-50 text-left dark:border-zinc-800 dark:bg-zinc-800/50">
                        <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Name</th>
                        {tab === 'student' ? (
                          <>
                            <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Student ID</th>
                            <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Program</th>
                            <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Year</th>
                          </>
                        ) : (
                          <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Email</th>
                        )}
                        <th className="px-5 py-3 font-medium text-zinc-500 dark:text-zinc-400">Status</th>
                        <th className="px-5 py-3 text-right font-medium text-zinc-500 dark:text-zinc-400">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {page.data.map((row) => (
                        <tr
                          key={row.id}
                          className="border-b border-zinc-100 align-top hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/50"
                        >
                          <td className="px-5 py-3 font-medium text-zinc-900 dark:text-zinc-100">
                            <span className="flex items-center gap-3">
                              <Monogram name={row.fullName} size="sm" />
                              <span className="min-w-0 break-words">{row.fullName}</span>
                            </span>
                          </td>
                          {tab === 'student' ? (
                            <>
                              <td className="whitespace-nowrap px-5 py-3 font-mono text-xs text-zinc-600 dark:text-zinc-400">{row.studentId ?? '—'}</td>
                              <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{row.program ?? '—'}</td>
                              <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{row.yearLevel ?? '—'}</td>
                            </>
                          ) : (
                            <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{row.email ?? '—'}</td>
                          )}
                          <td className="px-5 py-3">
                            <Badge variant={row.activationPending ? 'pending' : row.isActive ? 'active' : 'inactive'}>
                              {userStatusLabel(row)}
                            </Badge>
                            {activationMailLabel(row) ? (
                              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{activationMailLabel(row)}</p>
                            ) : null}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <UserRowActions
                              row={row}
                              actorRole={user.role}
                              busy={busyUserId === row.id}
                              onEdit={setEditTarget}
                              onChangeRole={setRoleTarget}
                              onResetPassword={openResetPassword}
                              onToggleStatus={toggleStatus}
                              onResendActivation={(target) => void handleResendActivation(target)}
                              onResetMfa={openResetMfa}
                              actorId={user.id}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="divide-y divide-zinc-100 md:hidden dark:divide-zinc-800">
                  {page.data.map((row) => (
                    <div key={row.id} className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 basis-40 items-center gap-3">
                          <Monogram name={row.fullName} size="sm" />
                          <p className="min-w-0 break-words text-sm font-medium text-zinc-900 dark:text-zinc-100">{row.fullName}</p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-1.5">
                          <Badge variant="default">{roleLabel(row.role)}</Badge>
                          <Badge variant={row.activationPending ? 'pending' : row.isActive ? 'active' : 'inactive'}>
                            {userStatusLabel(row)}
                          </Badge>
                        </div>
                        {activationMailLabel(row) ? (
                          <p className="basis-full text-xs text-zinc-500 dark:text-zinc-400">{activationMailLabel(row)}</p>
                        ) : null}
                      </div>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                        {tab === 'student' ? (
                          <>
                            <div className="min-w-0">
                              <dt className="text-xs font-bold uppercase tracking-wider text-zinc-400">Student ID</dt>
                              <dd className="mt-0.5 break-all font-mono text-zinc-600 dark:text-zinc-400">{row.studentId ?? '—'}</dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="text-xs font-bold uppercase tracking-wider text-zinc-400">Program</dt>
                              <dd className="mt-0.5 break-words text-zinc-600 dark:text-zinc-400">{row.program ?? '—'}</dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="text-xs font-bold uppercase tracking-wider text-zinc-400">Year</dt>
                              <dd className="mt-0.5 text-zinc-600 dark:text-zinc-400">{row.yearLevel ? `Year ${row.yearLevel}` : '—'}</dd>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="col-span-2 min-w-0">
                              <dt className="text-xs font-bold uppercase tracking-wider text-zinc-400">Email</dt>
                              <dd className="mt-0.5 break-all text-zinc-600 dark:text-zinc-400">{row.email ?? '—'}</dd>
                            </div>
                          </>
                        )}
                      </dl>
                      <UserRowActions
                        row={row}
                        actorRole={user.role}
                        busy={busyUserId === row.id}
                        touchTarget
                        onEdit={setEditTarget}
                        onChangeRole={setRoleTarget}
                        onResetPassword={openResetPassword}
                        onToggleStatus={toggleStatus}
                        onResendActivation={(target) => void handleResendActivation(target)}
                        onResetMfa={openResetMfa}
                        actorId={user.id}
                      />
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-col gap-3 border-t border-zinc-200 px-5 py-4 text-sm sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800">
                <span className="text-zinc-500 dark:text-zinc-400">{pageKnown ? userRangeLabel(page) : 'Loading accounts…'}</span>
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={offset === 0 || loading}
                    onClick={() => goToOffset(Math.max(0, offset - USER_PAGE_SIZE))}
                  >
                    Previous
                  </Button>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    Page {userPageNumber(page)} of {userPageCount(page) || 1}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!page.hasMore || loading}
                    onClick={() => goToOffset(offset + USER_PAGE_SIZE)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </main>

      <Dialog open={showCreateTeacher} onOpenChange={setShowCreateTeacher}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create professor account</DialogTitle>
            <DialogDescription>
              A secure temporary password is generated automatically and shown once after creation.
            </DialogDescription>
          </DialogHeader>
          <form className="mt-5 space-y-4" onSubmit={handleCreateTeacher}>
            <div className="space-y-2">
              <Label htmlFor="teacher-name">Full name</Label>
              <Input id="teacher-name" value={teacherForm.fullName} onChange={(e) => setTeacherForm((form) => ({ ...form, fullName: e.target.value }))} minLength={2} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="teacher-email">Institutional email</Label>
              <Input id="teacher-email" type="email" value={teacherForm.email} onChange={(e) => setTeacherForm((form) => ({ ...form, email: e.target.value }))} required />
            </div>
            <p className="border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              The professor must change the temporary password on first sign-in.
            </p>
            {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowCreateTeacher(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting}>{submitting ? 'Creating…' : 'Create Professor'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showCreateStudent} onOpenChange={setShowCreateStudent}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create student account</DialogTitle>
            <DialogDescription>
              A secure temporary password is generated automatically and shown once after creation.
            </DialogDescription>
          </DialogHeader>
          <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={handleCreateStudent}>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="student-name">Full name</Label>
              <Input id="student-name" value={studentForm.fullName} onChange={(e) => setStudentForm((form) => ({ ...form, fullName: e.target.value }))} minLength={2} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-number">Student ID</Label>
              <Input id="student-number" value={studentForm.studentId} onChange={(e) => setStudentForm((form) => ({ ...form, studentId: e.target.value.toUpperCase() }))} pattern="[0-9]{4}-[0-9]{5}-[A-Z]{2}-[0-9]" placeholder="2024-00001-MN-0" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-email">Institutional email (optional)</Label>
              <Input id="student-email" type="email" value={studentForm.email} onChange={(e) => setStudentForm((form) => ({ ...form, email: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-program">Program</Label>
              <ProgramSelect id="student-program" value={studentForm.program} onChange={(program) => setStudentForm((form) => ({ ...form, program }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-year">Year level</Label>
              <YearLevelSelect id="student-year" value={studentForm.yearLevel} onChange={(yearLevel) => setStudentForm((form) => ({ ...form, yearLevel }))} required />
            </div>
            <p className="border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 sm:col-span-2 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              Share the generated temporary password in person. The student must change it on first sign-in.
            </p>
            {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400 sm:col-span-2">{error}</p>}
            <div className="flex justify-end gap-3 pt-2 sm:col-span-2">
              <Button type="button" variant="outline" onClick={() => setShowCreateStudent(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting}>{submitting ? 'Creating…' : 'Create Student'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={resetTarget !== null} onOpenChange={(open) => { if (!open) setResetTarget(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset password</DialogTitle>
            <DialogDescription>
              A new temporary password will be generated for {resetTarget?.fullName} and shown once. Every existing
              session for this account will be revoked immediately.
            </DialogDescription>
          </DialogHeader>
          <form className="mt-5 space-y-4" onSubmit={handleResetPassword}>
            <p className="border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              Copy the generated password to a secure channel and hand it to the account holder in person.
            </p>
            {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={submitting}>{submitting ? 'Resetting…' : 'Generate password'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={mfaTarget !== null} onOpenChange={(open) => { if (!open) setMfaTarget(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset two-step sign-in</DialogTitle>
            <DialogDescription>
              {mfaTarget?.fullName} will be signed out everywhere and must set up two-step sign-in again. Only do this
              after confirming who is asking, for example in person: anyone with the password could otherwise get in.
            </DialogDescription>
          </DialogHeader>
          <form className="mt-5 space-y-4" onSubmit={handleResetMfa}>
            <div className="space-y-2">
              <Label htmlFor="mfa-reset-reason">Reason (saved in the audit log)</Label>
              <Input
                id="mfa-reset-reason"
                value={mfaReason}
                maxLength={300}
                onChange={(event) => setMfaReason(event.target.value)}
                placeholder="Lost phone, confirmed in person"
              />
            </div>
            {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setMfaTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={submitting}>{submitting ? 'Resetting…' : 'Reset two-step sign-in'}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <CredentialResultDialog credentials={credentials} onOpenChange={(open) => { if (!open) setCredentials(null) }} />

      <UserProfileDialog
        open={editTarget !== null}
        onOpenChange={(open) => { if (!open) setEditTarget(null) }}
        target={editTarget}
        isSuperAdmin={user.role === 'super_admin'}
        onSaved={() => {
          setEditTarget(null)
          refresh()
        }}
      />

      <UserRoleDialog
        open={roleTarget !== null}
        onOpenChange={(open) => { if (!open) setRoleTarget(null) }}
        target={roleTarget}
        onChanged={() => {
          setRoleTarget(null)
          refresh()
        }}
      />

      <CreateAdminDialog
        open={showCreateAdmin}
        onOpenChange={setShowCreateAdmin}
        onCreated={() => {
          setShowCreateAdmin(false)
          selectTab('super_admin')
          refresh()
        }}
      />

      <BulkImportDialog
        open={showImportStudents}
        onOpenChange={setShowImportStudents}
        mode="students"
        onCompleted={refresh}
      />
    </div>
  )
}

export default function UsersPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <UsersContent />
    </Suspense>
  )
}
