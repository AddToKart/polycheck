/// Activity-log entries in plain words. The stored action stays as it is in the audit
/// log. Generated from `shared/src/utils/audit-activity.ts`.
library;

const Map<String, String> _routes = {
  'POST auth/mfa/setup': 'Started setting up two-step sign-in',
  'POST auth/mfa/enable': 'Turned on two-step sign-in',
  'POST auth/mfa/disable': 'Turned off two-step sign-in',
  'POST auth/mfa/backup-codes': 'Made new two-step backup codes',
  'POST auth/mfa/email-code': 'Asked for a sign-in code by email',
  'POST users/:id/mfa/reset': 'Reset an account’s two-step sign-in',
  'POST it/accounts/:id/:id': 'Changed an account from the IT console',
  'POST it/sessions/:id/end': 'Ended a sign-in session',
  'POST meeting-attendance/sessions/:id/upload':
      'Added a meeting attendance file to an online class',
  'POST meeting-attendance/sessions/:id/fetch':
      'Read meeting attendance from Google Meet or Teams',
  'DELETE meeting-attendance/reports/:id':
      'Removed a meeting attendance report',
  'POST meeting-attendance/connections/:id':
      'Started connecting a meeting account',
  'DELETE meeting-attendance/connections/:id': 'Disconnected a meeting account',
  'POST attendance/scan': 'Checked in to a class',
  'POST attendance/submit': 'Submitted attendance',
  'POST attendance/check': 'Checked a QR code',
  'POST attendance': 'Added an attendance record',
  'PATCH attendance/:id/status': 'Changed an attendance mark',
  'POST attendance/records/:id/excuse': 'Requested an excuse',
  'POST attendance/records/:id/excuse/decision': 'Decided an excuse request',
  'POST attendance/at-risk/referrals': 'Filed an at-risk notice',
  'PATCH attendance/at-risk/referrals/:id': 'Updated an at-risk notice',
  'POST disputes': 'Reported an attendance problem',
  'POST disputes/:id/resolve': 'Resolved a dispute',
  'POST sync/attendance': 'Sent offline check-ins',
  'POST sync/attendance/batches': 'Sent offline check-ins',
  'POST proofs': 'Uploaded a class photo',
  'DELETE proofs/:id': 'Deleted a class photo',
  'POST sessions': 'Created a class meeting',
  'POST sessions/bulk': 'Created recurring class meetings',
  'PATCH sessions/:id': 'Rescheduled a class meeting',
  'POST sessions/:id/activate': 'Started attendance for a class',
  'POST sessions/:id/end': 'Ended attendance for a class',
  'POST sessions/:id/host/start': 'Class president started attendance',
  'POST sessions/:id/host/end': 'Class president ended attendance',
  'PATCH sessions/:id/room-reservation': 'Changed a room reservation',
  'POST sessions/:id/cancel': 'Cancelled a class',
  'POST room-swaps': 'Asked another professor to swap rooms',
  'POST room-swaps/:id/accept': 'Accepted a room swap',
  'POST room-swaps/:id/decline': 'Declined a room swap',
  'POST room-swaps/:id/cancel': 'Withdrew a room swap request',
  'POST sections': 'Created a class section',
  'PATCH sections/:id': 'Edited a class section',
  'DELETE sections/:id': 'Removed a class section',
  'POST sections/enroll-by-code': 'Joined a class with a code',
  'POST sections/:id/enroll': 'Enrolled in a class',
  'POST sections/:id/enroll-student': 'Added a student to a class',
  'DELETE sections/:id/students/:id': 'Removed a student from a class',
  'POST sections/:id/enrollments/import': 'Imported a class list',
  'POST sections/:id/enrollment-code/reset': 'Renewed a class code',
  'POST sections/:id/enrollment-code/disable': 'Turned off a class code',
  'POST sections/:id/attendance-import': 'Imported an attendance sheet',
  'POST section-roles': 'Assigned a class officer',
  'DELETE section-roles/:id/:id/:id': 'Removed a class officer',
  'POST session-permissions': 'Allowed a class president to create sessions',
  'DELETE session-permissions/:id/:id': 'Withdrew a class president permission',
  'POST subjects': 'Added a subject',
  'PATCH subjects/:id': 'Edited a subject',
  'DELETE subjects/:id': 'Deleted a subject',
  'POST subjects/:id/approve': 'Approved a subject',
  'POST subjects/:id/archive': 'Archived a subject',
  'POST subjects/:id/restore': 'Restored a subject',
  'POST subjects/:id/delete-permanently': 'Permanently deleted a subject',
  'POST rooms': 'Added a room',
  'PATCH rooms/:id': 'Edited a room',
  'DELETE rooms/:id': 'Deleted a room',
  'POST class-schedules/preview': 'Checked a class schedule file',
  'POST class-schedules': 'Saved class schedules',
  'POST class-schedules/classes': 'Added a class to a professor',
  'PATCH class-schedules/classes/:id': 'Edited a professor’s class',
  'DELETE class-schedules/classes/:id': 'Removed a professor’s class',
  'PATCH monitoring-form/sections/:id': 'Edited monitoring form details',
  'PATCH monitoring-form/sessions/:id': 'Edited class details',
  'POST users/students': 'Created a student account',
  'POST users/teachers': 'Created a professor account',
  'POST users/admins': 'Added an administrator',
  'POST users/students/import': 'Imported student accounts',
  'PATCH users/:id': 'Edited an account',
  'PATCH users/:id/role': 'Changed an account role',
  'PATCH users/:id/status': 'Enabled or disabled an account',
  'PATCH users/:id/password': 'Reset a password',
  'PATCH users/me/contacts': 'Updated contact details',
  'POST users/students/:id/teacher-reset-password': 'Reset a student password',
  'POST users/students/:id/device-release': 'Released a student device',
  'POST users/me/device/unregister': 'Unregistered their device',
  'POST users/:id/activation/resend': 'Sent an activation link again',
  'POST users/activation/resend-pending': 'Sent pending activation links again',
  'POST auth/login/faculty': 'Signed in',
  'POST auth/login/student': 'Signed in',
  'POST auth/mobile/login/faculty': 'Signed in on the app',
  'POST auth/mobile/login/student': 'Signed in on the app',
  'POST auth/logout': 'Signed out',
  'POST auth/change-password': 'Changed their password',
  'POST auth/privacy-consent': 'Accepted the privacy notice',
  'POST auth/provision-key': 'Set up a device to sign QR codes',
  'POST auth/revoke-key': 'Removed a device signing key',
  'POST activation/complete': 'Activated their account',
  'POST activation/request-link': 'Asked for an activation link',
  'POST password-reset/request': 'Asked to reset a password',
  'POST password-reset/complete': 'Reset their password by email',
  'POST reports': 'Reported a system issue',
  'PATCH reports/:id/status': 'Updated an issue report',
  'PUT settings/:id': 'Changed a setting',
  'PUT branding/logo': 'Changed the institution logo',
  'DELETE branding/logo': 'Removed the institution logo',
  'PUT import-profiles': 'Saved an import column layout',
  'POST ai/chat': 'Asked the assistant',
  'POST ai/terms/accept': 'Accepted the assistant terms',
  'DELETE ai/threads/:id': 'Deleted an assistant chat',
  'POST audit-logs/ledger/verify': 'Ran the attendance tamper check',
};

const Map<String, String> _names = {
  'ledger.anchored': 'Saved the nightly attendance count',
  'ledger.verified': 'Ran the attendance tamper check',
  'ledger.records_removed': 'Recorded attendance rows removed on purpose',
  'session.activation_override':
      'Started a class from outside the classroom area',
  'session.room_overlap_acknowledged': 'Used a room another class already had',
  'session.cancelled': 'Cancelled a class',
  'session.rescheduled': 'Moved a class to another time',
  'session.rooms_swapped': 'Two professors swapped the rooms of their classes',
  'subject.created_by_teacher': 'A professor added a subject',
  'subject.force_deleted': 'Permanently deleted a subject',
  'system.maintenance_changed': 'Changed maintenance mode',
  'teacher.password_reset': 'A professor reset a student password',
  'teacher.device_release': 'A professor released a student device',
  'student.device_unregister': 'A student unregistered a device',
  'contact.updated': 'Updated contact details',
  'auth.key-revoked': 'Removed a device signing key',
  'ai.chat': 'Used the assistant',
  'ai.terms.accepted': 'Accepted the assistant terms',
  'ai.thread.delete': 'Deleted an assistant chat',
  'attendance.import.saved': 'Saved an imported attendance sheet',
  'attendance.import.undone': 'Undid an attendance import',
  'attendance.import.page_read': 'Read a scanned attendance page',
  'schedule.saved': 'Saved class schedules',
  'attendance.status.changed': 'Changed an attendance mark',
  'attendance.excuse.requested': 'Requested an excuse',
  'attendance.excuse.approved': 'Approved an excuse request',
  'attendance.excuse.rejected': 'Rejected an excuse request',
  'attendance.referral_created': 'Filed an at-risk notice',
  'attendance.referral_updated': 'Updated an at-risk notice',
  'session.geofence_off_campus': 'Set a class area away from campus',
  'attendance.mock_location_detected':
      'Tried to check in with a fake location (mock GPS)',
  'session.geofence_wide': 'Set an unusually wide class area',
  'admin.room.created': 'Added a room',
  'admin.room.updated': 'Edited a room',
  'admin.room.deleted': 'Deleted a room',
  'admin.room.reservation_cancelled': 'Cancelled a room reservation',
  'admin.subject.approved': 'Approved a subject',
  'subject.archived': 'Archived a subject',
  'subject.restored': 'Restored a subject',
  'subject.evidence_purged': 'Erased old evidence of an archived subject',
  'admin.user.created': 'Created an account',
  'admin.user.updated': 'Edited an account',
  'admin.user.role_changed': 'Changed an account role',
  'admin.user.promoted': 'Made an account an administrator',
  'admin.user.password_reset': 'Reset a password',
  'admin.user.designations_changed': 'Changed an account’s extra duties',
  'admin.user.activation_resent': 'Sent an activation link again',
  'admin.user.activation_resent_bulk': 'Sent pending activation links again',
  'admin.user.import_refused': 'An account import was refused',
  'admin.report.status_changed': 'Updated an issue report',
  'account.activation_completed': 'Activated their account',
  'account.activation_link_requested': 'Asked for an activation link',
  'account.password_reset_requested': 'Asked to reset a password',
  'account.password_reset_completed': 'Reset their password by email',
  'account.mfa_enabled': 'Turned on two-step sign-in',
  'account.mfa_disabled': 'Turned off two-step sign-in',
  'account.mfa_backup_codes_regenerated': 'Made new two-step backup codes',
  'account.mfa_backup_code_used': 'Signed in with a two-step backup code',
  'account.mfa_locked': 'Entered several wrong two-step codes',
  'admin.user.mfa_reset': 'Reset an account’s two-step sign-in',
  'it.account.disabled': 'IT disabled an account',
  'it.account.enabled': 'IT turned an account back on',
  'it.account.signed_out': 'IT signed an account out everywhere',
  'it.account.password_reset': 'IT issued a temporary password',
  'it.session.ended': 'IT ended a sign-in session',
  'meeting.attendance.imported':
      'Added a meeting attendance file to an online class',
  'meeting.attendance.fetched':
      'Read meeting attendance from Google Meet or Teams',
  'meeting.account.connected':
      'Connected a Google or Microsoft account for meeting attendance',
  'meeting.account.disconnected': 'Disconnected a meeting account',
  'student.device_cooldown_armed':
      'Started the wait before another phone may sign in',
};

const Map<String, String> _verbs = {
  'POST': 'Added or ran',
  'PUT': 'Saved',
  'PATCH': 'Edited',
  'DELETE': 'Removed',
  'GET': 'Viewed',
};

/// Route ids and named parameters (`:sectionId`) all read as `:id`.
({String method, String path})? _routeKey(String action) {
  final match = RegExp(
    r'^(GET|POST|PUT|PATCH|DELETE)\s+(\S+)$',
  ).firstMatch(action.trim());
  if (match == null) return null;
  final path = match
      .group(2)!
      .split('?')
      .first
      .replaceFirst(RegExp(r'^/?(api/)?'), '')
      .replaceFirst(RegExp(r'/+$'), '')
      .replaceAll(RegExp(r':[A-Za-z]+'), ':id');
  return (method: match.group(1)!, path: path);
}

String describeAuditAction(String action) {
  final name = action.trim();
  if (name.isEmpty) return 'Unknown action';
  final route = _routeKey(name);
  if (route != null) {
    final known = _routes['${route.method} ${route.path}'];
    if (known != null) return known;
    final words = route.path
        .split('/')
        .where((part) => part.isNotEmpty && !part.startsWith(':'))
        .join(' ')
        .replaceAll('-', ' ');
    return '${_verbs[route.method]}: $words';
  }
  final named = _names[name];
  if (named != null) return named;
  if (name.startsWith('ai.tool.')) return 'The assistant looked up information';
  final words = name.replaceAll(RegExp(r'[._-]+'), ' ').trim();
  return words.isEmpty
      ? 'Unknown action'
      : words[0].toUpperCase() + words.substring(1);
}

class AuditCategory {
  const AuditCategory(this.key, this.label);

  final String key;
  final String label;
}

/// The activity types the server can filter by.
const List<AuditCategory> auditCategories = [
  AuditCategory('attendance', 'Attendance and disputes'),
  AuditCategory('classes', 'Classes, subjects and rooms'),
  AuditCategory('schedules', 'Class schedules'),
  AuditCategory('accounts', 'Accounts and sign-in'),
  AuditCategory('system', 'Settings, reports and assistant'),
];
