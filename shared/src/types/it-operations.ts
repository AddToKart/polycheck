/**
 * IT coordinator operations: incident response on accounts, sign-in session visibility, diagnostics, server
 * instances and health alerts. Every route is gated by the `it_operations` designation; super admins pass too.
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
  /** True when IT may not change this account (super admins, other IT coordinators, yourself). */
  protected: boolean
}

export interface ItAccountPage {
  items: ItAccountRow[]
  total: number
  page: number
  pageSize: number
}

export interface ItAccountQuery {
  q?: string
  role?: ItAccountRole
  status?: 'active' | 'disabled'
  page?: number
  pageSize?: number
}

/** What IT can do to an account. Every action needs a reason, which is saved in the audit log. */
export type ItAccountAction = 'disable' | 'enable' | 'sign_out' | 'reset_password'

export interface ItAccountActionResult {
  account: ItAccountRow
  /** Shown once after `reset_password`. */
  temporaryPassword?: string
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

export interface ItSessionQuery {
  q?: string
  role?: ItAccountRole | 'super_admin'
  page?: number
  pageSize?: number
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
