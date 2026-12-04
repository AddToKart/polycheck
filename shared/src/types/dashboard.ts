import type { AuditLogEntry } from './api'
import type { User } from './user'

export type AdminScopeKind = 'institution' | 'department'

export interface AdminOverviewHealth {
  status: 'ok' | 'unavailable'
  timestamp: string
  database: boolean
  redis: boolean
}

export interface AdminOverviewCounts {
  activeFaculty: number
  disabledFaculty: number
  activeStudents: number
  disabledStudents: number
  activeSessions: number
  pendingDisputes: number
}

/** A class that is running right now, as the administrator watches it. */
export interface AdminLiveClass {
  sessionId: string
  sectionId: string
  subjectName: string
  sectionName: string
  course?: string
  teacherName: string
  room?: string
  startTime: string
  endTime: string
  mode: 'in_person' | 'online'
  checkedIn: number
  classSize: number
  /** `YYYY-MM-DD`, only when a running class is dated another day than today. */
  otherDate?: string
}

export type AdminClassState = 'running' | 'ended' | 'not_started'

/** One of today's classes, whatever its state. */
export interface AdminTodayClass extends AdminLiveClass {
  state: AdminClassState
}

/** What is happening today. Every figure comes from classes and records that exist. */
export interface AdminMonitoring {
  /** Campus date, `YYYY-MM-DD`. */
  date: string
  /** The newest running classes; `counts.activeSessions` is the full number. */
  liveClasses: AdminLiveClass[]
  /** Today's classes, running ones first. Absent from older servers. */
  todayClasses?: AdminTodayClass[]
  classesToday: number
  /** Today's classes that are running or have ended. */
  classesHeldToday: number
  attendanceToday: {
    present: number
    late: number
    incomplete: number
    absent: number
    excused: number
    pending: number
    disputed: number
  }
  pendingExcuses: number
  subjectsAwaitingApproval: number
}

/** Contract shared by the web and Android super-admin dashboards (SA2). */
export interface AdminOverview {
  scope: AdminScopeKind
  department?: string
  counts: AdminOverviewCounts
  health: AdminOverviewHealth
  recentActivity: AuditLogEntry[]
  /** Absent from servers older than the monitoring home. */
  monitoring?: AdminMonitoring
}

export type AdminUserRoleFilter = 'super_admin' | 'teacher' | 'student'
export type AdminUserStatusFilter = 'active' | 'inactive'

/** Server-side filters for the super-admin user directory (SA3). */
export interface AdminUserFilters {
  role?: AdminUserRoleFilter
  q?: string
  department?: string
  status?: AdminUserStatusFilter
  /** `pending` lists students who have not yet activated their account. */
  activation?: 'pending'
  /** Students' program (course code), such as `BSIT`. */
  course?: string
  yearLevel?: number
  /** Students enrolled in this section. */
  sectionId?: string
  limit?: number
  offset?: number
}

export interface AdminUserPage {
  data: User[]
  total: number
  limit: number
  offset: number
  hasMore: boolean
}

/** Whitelisted profile fields (SA3 / Locked Decision 8). */
export interface UpdateUserInput {
  fullName?: string
  department?: string
  email?: string
  program?: string
  yearLevel?: number
  /** Teacher-only governance overrides; null clears the override and follows the institution setting. */
  canResetStudentPasswords?: boolean | null
  canEmergencyUnbindDevices?: boolean | null
  /**
   * Administrative designation assignment (teacher targets only).
   * Super-admin-only: other actors submitting any of these fields are rejected
   * before any part of the update is applied.
   */
  isItCoordinator?: boolean
  isDepartmentHead?: boolean
  /**
   * Course scope of a course head designee (catalog codes; super-admin-only, like the
   * designation flags). `managesAllCourses` wins over the list (Head of Academic Programs).
   */
  managedCourses?: string[]
  managesAllCourses?: boolean
}

/** Only student <-> teacher transitions are allowed (Locked Decision 6). */
export type AssignableRole = 'teacher' | 'student'

/**
 * Promote an existing teacher (`userId`) or create a fresh super admin
 * (fullName + email + password) — Open Question 2 default: both.
 */
export interface CreateAdminInput {
  userId?: string
  fullName?: string
  email?: string
  password?: string
  department?: string
}

/** One live server-status tick streamed over Socket.IO (SA7). */
export interface ServerStatusSnapshot {
  timestamp: string
  uptimeSeconds: number
  httpRequestsTotal: number
  httpErrorsTotal: number
  latencyP50Ms: number | null
  latencyP95Ms: number | null
  eventLoopLagMs: number | null
  memoryRssBytes: number
  cpuSecondsTotal: number
  applicationReady: boolean
  databaseReady: boolean
  redisReady: boolean
  queue: {
    wait: number
    active: number
    failed: number
  }
  /** Sockets connected to this backend instance (v1 single-instance view). */
  activeSockets: number
}

export const SERVER_METRICS_EVENT = 'server:metrics'
export const SERVER_SUBSCRIBE_EVENT = 'server:subscribe'
export const SERVER_SUBSCRIBED_EVENT = 'server:subscribed'
export const SERVER_UNSUBSCRIBE_EVENT = 'server:unsubscribe'
export const SERVER_METRICS_ROOM = 'server:metrics'
/** A system alert started or cleared (sent to the Server Status room). Payload: `SystemAlert`. */
export const SERVER_ALERT_EVENT = 'server:alert'
