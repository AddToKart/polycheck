/**
 * IT coordinator operations: incident response on accounts, sign-in session visibility, diagnostics, server
 * instances and health alerts. Every route is gated by the `it_operations` designation. Super admins pass the
 * server check but have no IT console on screen: they manage accounts from User Management.
 *
 * IT coordinators can act on students and plain professors only. Super admins and other IT coordinators are
 * left to a super admin, so two coordinators can never lock each other out.
 */
import type { ServerStatusSnapshot } from './dashboard'

export type ItAccountRole = 'student' | 'teacher'

export interface ItAccountRow {
  id: string
  fullName: string
  role: ItAccountRole | 'super_admin'
  studentId?: string | null
  email?: string | null
  program?: string | null
  isActive: boolean
  mustChangePassword?: boolean
  mfaEnabled?: boolean
  isItCoordinator?: boolean
  /** Sign-in sessions that have not expired. */
  activeSessions: number
  lastActiveAt?: string | null
  /** Unexpired sessions by device kind. */
  devices?: { mobile: number; web: number; unknown: number }
  createdAt?: string
  /** Invited by email and has not set a password yet. */
  activationPending?: boolean
  /** A student account tied to one phone. */
  deviceBound?: boolean
  /** Until when only the phone that signed out may sign in (students). */
  deviceCooldownUntil?: string | null
  /** True when IT may not change this account (super admins, other IT coordinators, yourself). */
  protected: boolean
}

export interface ItAccountPage {
  items: ItAccountRow[]
  total: number
  page: number
  pageSize: number
}

export type ItAccountSort = 'name' | 'newest' | 'sessions'

export interface ItAccountQuery {
  q?: string
  role?: ItAccountRole
  status?: 'active' | 'disabled'
  /** `yes`: has at least one unexpired session. */
  signedIn?: 'yes' | 'no'
  twoStep?: 'on' | 'off'
  /** `must_change`: must choose a new password at next sign-in; `invited`: has not activated yet. */
  setup?: 'must_change' | 'invited'
  /** Program code, students only. */
  program?: string
  sort?: ItAccountSort
  page?: number
  pageSize?: number
}

/** What IT can do to an account. Every action needs a reason, which is saved in the audit log. */
export type ItAccountAction = 'disable' | 'enable' | 'sign_out' | 'reset_password'

export interface ItAccountActionResult {
  account: ItAccountRow
  /** Shown once after `reset_password`. */
  temporaryPassword?: string
  temporaryPasswordExpiresAt?: string | null
  sessionsEnded: number
}

export type ItSessionDeviceKind = 'mobile' | 'web' | 'unknown'

export interface ItSessionRow {
  id: string
  userId: string
  userName: string
  userRole: string
  studentId?: string | null
  deviceKind: ItSessionDeviceKind
  /** Plain description of the device, such as "Chrome on Windows" or "PolyCheck app on Android". */
  deviceLabel?: string
  ipAddress?: string | null
  userAgent?: string | null
  createdAt: string
  /** When the session was last refreshed (approximate: refreshed at most once a day). */
  lastActiveAt: string
  expiresAt: string
  /** The session making this request. It cannot be ended from here (sign out instead). */
  current: boolean
  /** True when IT may not end it (a super admin's or another IT coordinator's session). */
  protected: boolean
}

export interface ItSessionPage {
  items: ItSessionRow[]
  total: number
  page: number
  pageSize: number
}

export type ItSessionSort = 'recent' | 'newest' | 'oldest' | 'expiring'

export interface ItSessionQuery {
  q?: string
  role?: ItAccountRole | 'super_admin'
  device?: ItSessionDeviceKind
  /** Signed in within the last hour, day or week. */
  since?: 'hour' | 'day' | 'week'
  /** `recent`: used in the last 24 hours; `quiet`: not used for 7 days or more. */
  activity?: 'recent' | 'quiet'
  userId?: string
  sort?: ItSessionSort
  page?: number
  pageSize?: number
}

/** The figures at the top of the IT console. */
export interface ItOverview {
  generatedAt: string
  accounts: {
    total: number
    students: number
    professors: number
    administrators: number
    disabled: number
    mustChangePassword: number
    invited: number
    /** Professors and administrators with two-step sign-in off. */
    staffWithoutTwoStep: number
  }
  sessions: {
    total: number
    /** Distinct people signed in. */
    people: number
    mobile: number
    web: number
    unknown: number
    startedLast24h: number
  }
  /** Accounts locked for entering wrong two-step codes, last 24 hours. */
  twoStepLockouts24h: number
  /** IT console actions, last 7 days. */
  actionsLast7Days: number
}

/** One line of an account's history. */
export interface ItHistoryEntry {
  id: string
  action: string
  /** The action in plain words. */
  label: string
  at: string
  actorName: string | null
  /** The person did it themselves. */
  bySelf: boolean
  reason?: string | null
}

export interface ItAccountDetail {
  account: ItAccountRow
  sessions: ItSessionRow[]
  history: ItHistoryEntry[]
}

export type ItActivityKind = 'disabled' | 'enabled' | 'signed_out' | 'password_reset' | 'session_ended'

export const IT_ACTIVITY_ACTIONS: Record<ItActivityKind, string> = {
  disabled: 'it.account.disabled',
  enabled: 'it.account.enabled',
  signed_out: 'it.account.signed_out',
  password_reset: 'it.account.password_reset',
  session_ended: 'it.session.ended',
}

export const IT_ACTIVITY_LABELS: Record<ItActivityKind, string> = {
  disabled: 'Disabled an account',
  enabled: 'Turned an account back on',
  signed_out: 'Signed an account out everywhere',
  password_reset: 'Issued a temporary password',
  session_ended: 'Ended one sign-in session',
}

/** One change made from the IT console. */
export interface ItActivityEntry {
  id: string
  kind: ItActivityKind
  at: string
  actorId: string
  actorName: string | null
  targetId: string | null
  targetName: string | null
  targetRole: string | null
  reason: string | null
  sessionsEnded?: number | null
  deviceKind?: ItSessionDeviceKind | null
}

export interface ItActivityQuery {
  kind?: ItActivityKind
  /** Only changes made by the person asking. */
  mine?: boolean
  /** Campus dates, `YYYY-MM-DD`. */
  from?: string
  to?: string
  page?: number
  pageSize?: number
}

export interface ItActivityPage {
  items: ItActivityEntry[]
  total: number
  page: number
  pageSize: number
}

export interface ItQueueFailure {
  id: string
  jobName: string
  /** The error the job ended with (trimmed; never the job's data). */
  reason: string
  attempts: number
  failedAt?: string | null
}

export interface ItQueueDiagnostics {
  /** BullMQ queue name, e.g. `account-mail`. */
  name: string
  /** Plain name, e.g. "Account emails". */
  label: string
  available: boolean
  counts: { waiting: number; active: number; delayed: number; failed: number; completed: number }
  recentFailures: ItQueueFailure[]
}

export interface ItMailDiagnostics {
  configured: boolean
  driver: string
  dailyCap: number
  sentToday: number
  queued: number
  sending: number
  failedLast7Days: number
  lastSentAt?: string | null
  /** Delivery receipts from the provider are switched on. */
  webhookConfigured: boolean
  recentFailures: Array<{ kind: string; errorCode: string | null; at: string }>
}

export interface ItStorageDiagnostics {
  driver: 'local' | 's3'
  /** A small test file could be written and removed just now. */
  writable: boolean
  latencyMs?: number
  checkedAt: string
  error?: string
}

/** One backend process, as last reported to Redis (every 5 seconds). */
export interface ServerInstanceStatus {
  instanceId: string
  hostname: string
  startedAt: string
  lastSeenAt: string
  /** Missed its last few reports. */
  stale: boolean
  snapshot: ServerStatusSnapshot
}

export type SystemAlertCheck = 'database' | 'redis' | 'queue_failures' | 'mail_failures' | 'storage' | 'maintenance_overdue'

export interface SystemAlert {
  id: string
  check: SystemAlertCheck
  /** `down` while the problem lasts; `recovered` once it cleared. */
  state: 'down' | 'recovered'
  message: string
  startedAt: string
  endedAt?: string | null
}

export interface ItDiagnostics {
  generatedAt: string
  queues: ItQueueDiagnostics[]
  mail: ItMailDiagnostics
  storage: ItStorageDiagnostics
  instances: ServerInstanceStatus[]
  /** Newest first. Problems still going on have `state: 'down'`. */
  alerts: SystemAlert[]
}

export const SYSTEM_ALERT_LABELS: Record<SystemAlertCheck, string> = {
  database: 'Database',
  redis: 'Redis (cache and queues)',
  queue_failures: 'Background jobs failing',
  mail_failures: 'Emails failing',
  storage: 'File storage',
  maintenance_overdue: 'Maintenance left on',
}
