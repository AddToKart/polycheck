/**
 * What the Audit Log shows and what it highlights. The same table builds the database filter and
 * labels each row, so a filtered list and its highlights can never disagree.
 *
 * Every action is still saved. "Routine" entries are left out of the list unless asked for. The plain
 * request entry behind a detailed one is always left out, so one action shows once.
 */
import type { AuditSeverity } from '@polycheck/shared'
import type { Prisma } from '../prisma/client'

const route = (method: string, path: string) => `${method} /api/${path}`

/** A plain request entry (`POST /api/…`) rather than a named one (`session.activation_override`). */
export const isRequestAction = (action: string) => action.includes(' ')

/** Everyday use: sign-ins, students checking in, the assistant and background bookkeeping. */
export const ROUTINE_ACTIONS: string[] = [
  route('POST', 'auth/login/student'),
  route('POST', 'auth/login/faculty'),
  route('POST', 'auth/mobile/login/student'),
  route('POST', 'auth/mobile/login/faculty'),
  route('POST', 'auth/logout'),
  route('POST', 'auth/privacy-consent'),
  route('POST', 'auth/provision-key'),
  route('POST', 'auth/mfa/setup'),
  route('POST', 'auth/mfa/email-code'),
  route('POST', 'attendance/scan'),
  route('POST', 'attendance/submit'),
  route('POST', 'attendance/check'),
  route('POST', 'sync/attendance'),
  route('POST', 'sync/attendance/batches'),
  route('POST', 'notifications/read'),
  route('POST', 'notifications/push-token'),
  route('POST', 'rooms/availability'),
  route('PUT', 'import-profiles'),
  route('POST', 'attendance-import/:sectionId/file'),
  route('POST', 'attendance-import/:sectionId/read-page'),
  route('POST', 'attendance-import/:sectionId/analyze'),
  route('POST', 'attendance-import/:sectionId/preview'),
  route('POST', 'class-schedules/preview'),
  route('POST', 'ai/chat'),
  route('DELETE', 'ai/threads/:id'),
  route('POST', 'ai/terms/accept'),
  'ai.chat',
  'ai.terms.accepted',
  'ai.thread.delete',
  'attendance.import.page_read',
  'ledger.anchored',
  'student.device_cooldown_armed',
]
export const ROUTINE_PREFIXES = ['ai.tool.']

/**
 * Requests that also save a named entry with more in it. The successful request is left out so one
 * action shows once; a refused request stays, because it saved no named entry.
 */
export const TWIN_ACTIONS: string[] = [
  route('POST', 'attendance/at-risk/referrals'),
  route('PATCH', 'attendance/at-risk/referrals/:id'),
  route('POST', 'attendance/records/:id/excuse'),
  route('POST', 'attendance/records/:id/excuse/decision'),
  route('PATCH', 'attendance/:id/status'),
  route('POST', 'attendance-import/:sectionId/save'),
  route('POST', 'attendance-import/:sectionId/:importId/undo'),
  route('POST', 'audit-logs/ledger/verify'),
  route('POST', 'meeting-attendance/sessions/:sessionId/upload'),
  route('POST', 'meeting-attendance/sessions/:sessionId/fetch'),
  route('DELETE', 'meeting-attendance/connections/:provider'),
  route('POST', 'class-schedules'),
  route('POST', 'rooms'),
  route('PATCH', 'rooms/:id'),
  route('DELETE', 'rooms/:id'),
  route('PATCH', 'sessions/:id'),
  route('POST', 'sessions/:id/cancel'),
  route('POST', 'room-swaps/:id/accept'),
  route('PATCH', 'reports/:id/status'),
  route('POST', 'subjects/:id/approve'),
  route('POST', 'subjects/:id/archive'),
  route('POST', 'subjects/:id/restore'),
  route('POST', 'subjects/:id/delete-permanently'),
  route('POST', 'users/students'),
  route('POST', 'users/teachers'),
  route('POST', 'users/admins'),
  route('PATCH', 'users/:id'),
  route('PATCH', 'users/:id/role'),
  route('PATCH', 'users/:id/password'),
  route('POST', 'users/:id/activation/resend'),
  route('POST', 'users/activation/resend-pending'),
  route('POST', 'users/students/:id/teacher-reset-password'),
  route('POST', 'users/students/:id/device-release'),
  route('POST', 'users/me/device/unregister'),
  route('PATCH', 'users/me/contacts'),
  route('POST', 'auth/mfa/enable'),
  route('POST', 'auth/mfa/disable'),
  route('POST', 'auth/mfa/backup-codes'),
  route('POST', 'users/:id/mfa/reset'),
  route('POST', 'it/accounts/:id/:action'),
  route('POST', 'it/sessions/:id/end'),
]

export interface AuditRule {
  level: Exclude<AuditSeverity, 'normal'>
  /** Why the entry is highlighted, in a few words. */
  flag: string
  actions: string[]
  /** For request entries: which result is highlighted. Named entries record only what happened. */
  outcome?: 'succeeded' | 'failed'
  /** Only entries whose saved details hold this value. */
  when?: { key: string; equals: string | boolean }
}

const done = (level: AuditRule['level'], flag: string, ...actions: string[]): AuditRule => ({
  level,
  flag,
  actions,
  outcome: 'succeeded',
})

/** The first matching rule wins. Critical rules are rules broken or safeguards overridden. */
export const AUDIT_RULES: AuditRule[] = [
  { level: 'critical', flag: 'Started from outside the class area', actions: ['session.activation_override'] },
  { level: 'critical', flag: 'Class area set away from campus', actions: ['session.geofence_off_campus'] },
  { level: 'critical', flag: 'Fake GPS (mock location) at check-in', actions: ['attendance.mock_location_detected'] },
  { level: 'critical', flag: 'Several wrong two-step sign-in codes', actions: ['account.mfa_locked'] },
  { level: 'review', flag: 'Shared a room another class had', actions: ['session.room_overlap_acknowledged'] },
  {
    level: 'critical',
    flag: 'Tamper check found a changed or deleted attendance record',
    actions: ['ledger.verified'],
    when: { key: 'status', equals: 'broken' },
  },
  { level: 'critical', flag: 'An account without permission tried to import', actions: ['admin.user.import_refused'] },
  {
    level: 'critical',
    flag: 'Tried to start a class from outside the class area',
    actions: [route('POST', 'sessions/:id/activate')],
    outcome: 'failed',
    when: { key: 'errorCode', equals: 'teacher_location_outside_geofence' },
  },
  { level: 'review', flag: 'Wider class area than usual', actions: ['session.geofence_wide'] },
  { level: 'review', flag: 'Attendance changed by hand', actions: ['attendance.status.changed'] },
  done('review', 'Attendance added by hand', route('POST', 'attendance')),
  done('review', 'Dispute decided', route('POST', 'disputes/:id/resolve')),
  { level: 'review', flag: 'Absence excused', actions: ['attendance.excuse.approved'] },
  { level: 'review', flag: 'Attendance imported from a sheet', actions: ['attendance.import.saved'] },
  { level: 'review', flag: 'Imported attendance removed', actions: ['attendance.import.undone'] },
  { level: 'review', flag: 'Attendance rows removed', actions: ['ledger.records_removed'] },
  { level: 'review', flag: 'Class moved to another time', actions: ['session.rescheduled'] },
  { level: 'review', flag: 'Class cancelled', actions: ['session.cancelled'] },
  { level: 'review', flag: 'Two classes swapped rooms', actions: ['session.rooms_swapped'] },
  done('review', 'Class photo deleted', route('DELETE', 'proofs/:id')),
  done('review', 'Student removed from a class', route('DELETE', 'sections/:id/students/:studentId')),
  done('review', 'Class section deleted', route('DELETE', 'sections/:id')),
  done('review', 'Subject deleted', route('DELETE', 'subjects/:id')),
  { level: 'review', flag: 'Subject deleted for good', actions: ['subject.force_deleted'] },
  { level: 'review', flag: 'Room deleted', actions: ['admin.room.deleted'] },
  { level: 'review', flag: 'Room reservation cancelled', actions: ['admin.room.reservation_cancelled'] },
  { level: 'review', flag: 'Student password reset', actions: ['teacher.password_reset', 'admin.user.password_reset'] },
  { level: 'review', flag: 'Student phone released', actions: ['teacher.device_release'] },
  { level: 'review', flag: 'Account role changed', actions: ['admin.user.role_changed', 'admin.user.promoted'] },
  { level: 'review', flag: 'Two-step sign-in reset by an administrator', actions: ['admin.user.mfa_reset'] },
  { level: 'review', flag: 'Account disabled by IT', actions: ['it.account.disabled'] },
  { level: 'review', flag: 'Password reset by IT', actions: ['it.account.password_reset'] },
  { level: 'review', flag: 'Signed out by IT', actions: ['it.account.signed_out', 'it.session.ended'] },
  { level: 'review', flag: 'Account turned back on by IT', actions: ['it.account.enabled'] },
  { level: 'review', flag: 'Two-step sign-in turned off', actions: ['account.mfa_disabled'] },
  { level: 'review', flag: 'Signed in with a backup code', actions: ['account.mfa_backup_code_used'] },
  done('review', 'Account turned on or off', route('PATCH', 'users/:id/status')),
  done('review', 'Setting changed', route('PUT', 'settings/:key')),
  { level: 'review', flag: 'Maintenance mode changed', actions: ['system.maintenance_changed'] },
]

export interface RuleSubject {
  action: string
  outcome: 'initiated' | 'succeeded' | 'failed'
  metadata: Record<string, unknown>
}

export function ruleFor({ action, outcome, metadata }: RuleSubject): AuditRule | undefined {
  return AUDIT_RULES.find(
    (rule) =>
      rule.actions.includes(action) &&
      (!rule.outcome || outcome === rule.outcome) &&
      (!rule.when || metadata[rule.when.key] === rule.when.equals),
  )
}

const detail = (key: string, equals: string | boolean): Prisma.AuditLogWhereInput => ({
  metadata: { path: [key], equals },
})

export function rulesWhere(levels: Array<AuditRule['level']>): Prisma.AuditLogWhereInput {
  return {
    OR: AUDIT_RULES.filter((rule) => levels.includes(rule.level)).map((rule) => ({
      action: { in: rule.actions },
      ...(rule.outcome || rule.when
        ? {
            AND: [
              ...(rule.outcome ? [detail('outcome', rule.outcome)] : []),
              ...(rule.when ? [detail(rule.when.key, rule.when.equals)] : []),
            ],
          }
        : {}),
    })),
  }
}

/** Leaves out the plain entry behind a detailed one and, unless asked for, everyday use. */
export function quietWhere(includeRoutine = false): Prisma.AuditLogWhereInput[] {
  const routine: Prisma.AuditLogWhereInput = {
    NOT: {
      OR: [
        { action: { in: ROUTINE_ACTIONS } },
        ...ROUTINE_PREFIXES.map((prefix) => ({ action: { startsWith: prefix } })),
      ],
    },
  }
  return [
    ...(includeRoutine ? [] : [routine]),
    // Request entries always carry a result, so this never hides a named entry.
    { NOT: { action: { in: TWIN_ACTIONS }, metadata: { path: ['outcome'], equals: 'succeeded' } } },
    // A professor adding a subject saves "A professor added a subject" as well.
    {
      NOT: {
        action: route('POST', 'subjects'),
        actorRole: 'teacher',
        metadata: { path: ['outcome'], equals: 'succeeded' },
      },
    },
  ]
}
