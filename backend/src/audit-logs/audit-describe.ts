/**
 * Adds the names an audit entry is about — the class, the student, the room — and a short line of
 * what changed. Nothing here is stored; it is looked up when the log is read.
 */
import { Logger } from '@nestjs/common'
import { describeAuditAction, formatDisplayDate, formatTimeRange } from '@polycheck/shared'
import type { PrismaService } from '../prisma/prisma.service'

const logger = new Logger('AuditLog')

export interface DescribedEntry {
  action: string
  entityType: string
  entityId: string | null
  metadata: Record<string, unknown>
}

export interface EntryDescription {
  summary: string
  context?: string
  detail?: string
  /** The page of the website where the thing can be looked at. */
  href?: string
}

type Kind = 'session' | 'section' | 'record' | 'user' | 'subject' | 'room'

export interface EntryTargets extends Partial<Record<Kind, string>> {
  setting?: string
}

const ENTITY_KINDS: Record<string, Kind> = {
  sessions: 'session',
  session: 'session',
  sections: 'section',
  section: 'section',
  'section-roles': 'section',
  'session-permissions': 'section',
  'attendance-import': 'section',
  users: 'user',
  user: 'user',
  subjects: 'subject',
  subject: 'subject',
  rooms: 'room',
  room: 'room',
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

/** What an entry points at, from its saved ids and, for older rows, from the address it was sent to. */
export function targetsOf({ action, entityType, entityId, metadata }: DescribedEntry): EntryTargets {
  const targets: EntryTargets = {}
  const segments = (text(metadata.path) ?? '').split('/').filter(Boolean)
  const after = (name: string) => {
    const index = segments.indexOf(name)
    return index >= 0 ? segments[index + 1] : undefined
  }
  const onRecord =
    action.startsWith('attendance.excuse.') ||
    action === 'attendance.status.changed' ||
    /\/api\/(attendance\/(:id\/status|records\/)|disputes\/:id)/.test(action) ||
    action === 'PATCH /api/attendance/:id/status'

  if (onRecord) targets.record = entityId ?? undefined
  else if (action === 'POST /api/attendance') targets.record = entityId ?? undefined
  else {
    const kind = ENTITY_KINDS[entityType]
    if (kind && entityId) targets[kind] = entityId
  }

  if (entityType === 'section-roles' || entityType === 'session-permissions') {
    targets.section = after(entityType) ?? targets.section
    targets.user = segments[segments.indexOf(entityType) + 2] ?? targets.user
  }
  if (action.includes('/students/:studentId')) targets.user = after('students')
  if (/users\/students\/:id\//.test(action)) targets.user = after('students') ?? targets.user
  if (action === 'PUT /api/settings/:key') targets.setting = after('settings') ?? entityId ?? undefined

  targets.session ??= text(metadata.sessionId)
  targets.section ??= text(metadata.sectionId)
  targets.user ??= text(metadata.studentId)
  return targets
}

export interface AuditNames {
  session: Map<string, string>
  section: Map<string, string>
  record: Map<string, string>
  user: Map<string, string>
  subject: Map<string, string>
  room: Map<string, string>
}

const ROLE_WORDS: Record<string, string> = { teacher: 'professor', student: 'student', super_admin: 'administrator' }

const sectionName = (section: { section: string; course: string | null }) =>
  [`Section ${section.section}`, section.course].filter(Boolean).join(' · ')

const classTime = (session: { date: string; startTime: string; endTime: string }) =>
  `${formatDisplayDate(session.date)}, ${formatTimeRange(session.startTime, session.endTime)}`

/** One query per kind of thing, for the whole page of entries. */
export async function lookupNames(prisma: PrismaService, entries: EntryTargets[]): Promise<AuditNames> {
  const ids = (kind: Kind) => [...new Set(entries.flatMap((entry) => entry[kind] ?? []))]
  const find = async <T extends { id: string }>(
    wanted: string[],
    query: (ids: string[]) => Promise<T[]>,
    name: (row: T) => string,
  ) => {
    if (wanted.length === 0) return new Map<string, string>()
    try {
      return new Map((await query(wanted)).map((row) => [row.id, name(row)]))
    } catch (error) {
      // Names are an extra; the log itself must still load.
      logger.warn(`Could not name audit entries: ${error instanceof Error ? error.message : String(error)}`)
      return new Map<string, string>()
    }
  }
  const sessionSelect = {
    id: true,
    subjectName: true,
    date: true,
    startTime: true,
    endTime: true,
    section: { select: { section: true, course: true } },
  } as const

  const [session, section, record, user, subject, room] = await Promise.all([
    find(
      ids('session'),
      (wanted) => prisma.session.findMany({ where: { id: { in: wanted } }, select: sessionSelect }),
      (row) => `${row.subjectName} · ${sectionName(row.section)} · ${classTime(row)}`,
    ),
    find(
      ids('section'),
      (wanted) =>
        prisma.section.findMany({
          where: { id: { in: wanted } },
          select: { id: true, section: true, course: true, subject: { select: { code: true } } },
        }),
      (row) => `${row.subject.code} · ${sectionName(row)}`,
    ),
    find(
      ids('record'),
      (wanted) =>
        prisma.attendanceRecord.findMany({
          where: { id: { in: wanted } },
          select: { id: true, studentName: true, session: { select: sessionSelect } },
        }),
      (row) => `${row.studentName} · ${row.session.subjectName} · ${classTime(row.session)}`,
    ),
    find(
      ids('user'),
      (wanted) =>
        prisma.user.findMany({ where: { id: { in: wanted } }, select: { id: true, fullName: true, role: true } }),
      (row) => `${row.fullName} (${ROLE_WORDS[row.role] ?? row.role})`,
    ),
    find(
      ids('subject'),
      (wanted) =>
        prisma.subject.findMany({ where: { id: { in: wanted } }, select: { id: true, code: true, name: true } }),
      (row) => `${row.code} · ${row.name}`,
    ),
    find(
      ids('room'),
      (wanted) => prisma.room.findMany({ where: { id: { in: wanted } }, select: { id: true, code: true } }),
      (row) => row.code,
    ),
  ])
  return { session, section, record, user, subject, room }
}

const MARKS: Record<string, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  incomplete: 'Incomplete',
  excused: 'Excused',
  pending: 'Pending',
  disputed: 'Disputed',
}

/** Settings an administrator may see the new value of. Anything else, keys included, is never shown. */
export const SETTING_LABELS: Record<string, string> = {
  attendance_min_rate_percent: 'Required attendance rate (%)',
  current_term: 'Current term',
  admin_managed_schedules: 'Office manages class schedules',
  maintenance_mode_enabled: 'Maintenance mode',
  maintenance_message: 'Maintenance message',
  maintenance_until: 'Maintenance expected until',
  maintenance_starts_at: 'Maintenance scheduled to start',
  maintenance_auto_end: 'Maintenance ends by itself',
  device_cooldown_hours: 'Hours before another phone may sign in',
  geolocation_retention_days: 'Days location data is kept',
  offline_sync_accept_hours: 'Hours after class an offline check-in still counts',
  attendance_edit_window_hours: 'Hours after class a professor may still change marks',
  request_window_days: 'Days after class a student may dispute or ask for an excuse',
  default_qr_validity_minutes: 'Face-to-face QR: minutes counted present',
  default_grace_period_minutes: 'Face-to-face QR: minutes counted late after that',
  default_online_checkpoint_minutes: 'Online class QR timer (minutes)',
  default_online_start_grace_minutes: 'Online class late window (minutes)',
  qr_timing_locked: 'Professors must use the school QR timing',
  temporary_password_length: 'Temporary password length',
  temporary_password_valid_hours: 'Hours a temporary password works',
  enrollment_code_expiry_days: 'Days a class code lasts',
  allow_teacher_student_provisioning: 'Professors may create student accounts',
  allow_teacher_password_reset: 'Professors may reset student passwords',
  allow_teacher_emergency_device_unbind: 'Professors may release student phones',
  mfa_required_professors: 'Professors must use two-step sign-in',
  activation_email_enabled: 'Activation emails',
  ai_assistant_enabled: 'Assistant',
  ai_assistant_teacher_enabled: 'Assistant for professors',
  ai_assistant_student_enabled: 'Assistant for students',
  ai_daily_limit_student: 'Assistant daily limit, students',
  ai_daily_limit_teacher: 'Assistant daily limit, professors',
  ai_daily_limit_super_admin: 'Assistant daily limit, administrators',
  ai_sheet_reading_enabled: 'Reading scanned attendance sheets',
  institution_name: 'Institution name',
  institution_short_name: 'Institution short name',
  institution_campus: 'Campus',
}

const readable = (value: string) => (value === 'true' ? 'On' : value === 'false' ? 'Off' : value || '(empty)')

export function distanceText(meters: number) {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`
}

const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

function detailOf({ action, metadata }: DescribedEntry, changes: Record<string, unknown>): string | undefined {
  const parts: string[] = []
  const mark = (value: unknown) => MARKS[String(value)] ?? String(value)

  if (action === 'session.cancelled') {
    if (text(metadata.subject)) parts.push(String(metadata.subject))
    if (text(metadata.date))
      parts.push(
        `${String(metadata.date)} ${String(metadata.startTime ?? '')}–${String(metadata.endTime ?? '')}`.trim(),
      )
    if (text(metadata.reason)) parts.push(`Reason: ${String(metadata.reason)}`)
  } else if (action === 'session.rooms_swapped') {
    const first = (metadata.first ?? {}) as Record<string, unknown>
    const second = (metadata.second ?? {}) as Record<string, unknown>
    const line = (side: Record<string, unknown>) =>
      `${String(side.subjectName ?? 'A class')} (${String(side.teacherName ?? '?')}) ${String(side.room ?? '?')} to ${String(side.toRoom ?? '?')}`
    parts.push(line(first), line(second))
    if (text(first.date))
      parts.push(`${String(first.date)} ${String(first.startTime ?? '')}–${String(first.endTime ?? '')}`)
  } else if (action === 'session.rescheduled') {
    const from = (metadata.from ?? {}) as Record<string, unknown>
    const to = (metadata.to ?? {}) as Record<string, unknown>
    if (text(metadata.subject)) parts.push(String(metadata.subject))
    parts.push(
      `From ${String(from.date ?? '?')} ${String(from.startTime ?? '')}–${String(from.endTime ?? '')}${text(from.room) ? ` in ${String(from.room)}` : ''}`,
    )
    parts.push(
      `to ${String(to.date ?? '?')} ${String(to.startTime ?? '')}–${String(to.endTime ?? '')}${text(to.room) ? ` in ${String(to.room)}` : ''}`,
    )
  } else if (action === 'session.room_overlap_acknowledged') {
    if (text(metadata.room)) parts.push(`Room ${String(metadata.room)}`)
    const clashes = number(metadata.clashes)
    if (clashes) parts.push(`${plural(clashes, 'class meeting')} shared`)
  } else if (action === 'ledger.verified') {
    const checked = number(metadata.recordsChecked) ?? 0
    const broken =
      metadata.status === 'broken' || (metadata.status === undefined && metadata.verified === false && checked > 0)
    if (broken) {
      const at = (metadata.brokenAt ?? {}) as Record<string, unknown>
      const details = (at.details ?? {}) as Record<string, unknown>
      parts.push('Found a changed or deleted attendance record')
      const where = [details.subjectCode ?? details.subjectName, details.sectionName, details.sessionDate]
        .filter(text)
        .map(String)
        .join(' · ')
      if (where) parts.push(where)
      if (text(details.studentName)) parts.push(String(details.studentName))
    } else if (metadata.status === 'insufficient_data' || (metadata.verified === false && checked === 0)) {
      parts.push('Nothing could be checked yet')
    } else {
      parts.push(`${plural(checked, 'record')} intact`)
    }
  } else if (action.startsWith('it.account.') || action === 'it.session.ended') {
    if (text(metadata.targetName)) parts.push(String(metadata.targetName))
    if (text(metadata.reason)) parts.push(`reason: ${String(metadata.reason)}`)
    const ended = number(metadata.sessionsEnded)
    if (ended) parts.push(`${plural(ended, 'session')} ended`)
  } else if (action === 'admin.user.mfa_reset') {
    if (text(metadata.targetName)) parts.push(String(metadata.targetName))
    if (text(metadata.reason)) parts.push(`reason: ${String(metadata.reason)}`)
  } else if (action === 'account.mfa_backup_code_used') {
    const remaining = number(metadata.remaining)
    if (remaining !== undefined) parts.push(`${plural(remaining, 'backup code')} left`)
  } else if (action === 'attendance.mock_location_detected') {
    if (text(metadata.studentName)) {
      parts.push(
        `${String(metadata.studentName)}${text(metadata.studentNumber) ? ` (${String(metadata.studentNumber)})` : ''}`,
      )
    }
    if (text(metadata.subjectName)) {
      parts.push(
        `${String(metadata.subjectName)}${text(metadata.classDate) ? ` · ${String(metadata.classDate)} ${String(metadata.startTime ?? '')}` : ''}`,
      )
    }
    parts.push(metadata.offline === true ? 'sent later from a saved offline scan' : 'refused at check-in')
  } else if (action === 'session.activation_override') {
    const distance = number(metadata.distanceMeters)
    const allowed = number(metadata.allowedDistanceMeters)
    if (distance !== undefined) {
      parts.push(`${distanceText(distance)} from the class area${allowed ? ` (allowed ${distanceText(allowed)})` : ''}`)
    }
  } else if (action === 'session.geofence_off_campus' || action === 'session.geofence_wide') {
    const distance = number(metadata.distanceMeters)
    const radius = number(metadata.radiusMeters)
    const meetings = number(metadata.meetings)
    if (distance !== undefined && action === 'session.geofence_off_campus') {
      parts.push(`Class area centred ${distanceText(distance)} from campus`)
    }
    if (radius !== undefined) parts.push(`radius ${distanceText(radius)}`)
    if (meetings && meetings > 1) parts.push(`${meetings} class meetings`)
  } else if (action === 'attendance.status.changed') {
    parts.push(`From ${mark(metadata.from)} to ${mark(metadata.to)}`)
  } else if (action === 'POST /api/attendance' && changes.status) {
    parts.push(`Marked ${mark(changes.status)}`)
  } else if (action === 'POST /api/disputes/:id/resolve' && changes.resolution) {
    const decisions: Record<string, string> = { accept: 'Accepted', reject: 'Rejected', override: 'Overridden' }
    parts.push(decisions[String(changes.resolution)] ?? String(changes.resolution))
    if (changes.newStatus) parts.push(`marked ${mark(changes.newStatus)}`)
  } else if (action === 'admin.user.role_changed') {
    parts.push(
      `From ${ROLE_WORDS[String(metadata.before)] ?? metadata.before} to ${ROLE_WORDS[String(metadata.after)] ?? metadata.after}`,
    )
  } else if (action === 'admin.user.updated' && Array.isArray(metadata.changedFields)) {
    const fields = metadata.changedFields.map((field) =>
      String(field)
        .replace(/([A-Z])/g, ' $1')
        .toLowerCase(),
    )
    if (fields.length > 0) parts.push(`Changed ${fields.join(', ')}`)
  } else if (action === 'attendance.import.saved') {
    const created = number(metadata.createdRecords) ?? 0
    const updated = number(metadata.updatedRecords) ?? 0
    parts.push(`${plural(created, 'mark')} added, ${updated} changed`)
    if (text(metadata.fileName)) parts.push(`from ${String(metadata.fileName)}`)
  } else if (action === 'attendance.referral_updated' && metadata.to) {
    parts.push(`Now ${String(metadata.to).replace(/_/g, ' ')}`)
  } else if (action === 'teacher.device_release' && metadata.reason) {
    parts.push(`Reason: ${String(metadata.reason).replace(/_/g, ' ')}`)
  } else if (action === 'admin.room.reservation_cancelled' && text(metadata.room)) {
    parts.push(`Room ${String(metadata.room)}`)
  } else if (action === 'PUT /api/settings/:key' && typeof changes.value === 'string') {
    parts.push(`Set to ${readable(changes.value)}`)
  } else if (action === 'PATCH /api/users/:id/status' && typeof changes.isActive === 'boolean') {
    parts.push(changes.isActive ? 'Account turned on' : 'Account turned off')
  }

  if (metadata.outcome === 'failed' && text(metadata.errorMessage))
    parts.push(`Refused: ${String(metadata.errorMessage)}`)
  return parts.length > 0 ? parts.join(' · ') : undefined
}

export function describeEntry(entry: DescribedEntry, targets: EntryTargets, names: AuditNames): EntryDescription {
  const changes =
    entry.metadata.changes && typeof entry.metadata.changes === 'object'
      ? (entry.metadata.changes as Record<string, unknown>)
      : {}
  const named = (kind: Kind) => (targets[kind] ? names[kind].get(targets[kind]) : undefined)
  const context = [
    named('record'),
    // A record's line already names the class and the student.
    named('record') ? undefined : named('user'),
    named('record') ? undefined : (named('session') ?? named('section')),
    named('subject'),
    named('room'),
    targets.setting ? (SETTING_LABELS[targets.setting] ?? 'Another setting') : undefined,
  ]
    .filter(Boolean)
    .join(' — ')
  const href = named('session')
    ? `/faculty/sessions/${targets.session}`
    : named('section')
      ? `/faculty/sections/${targets.section}`
      : undefined

  return {
    summary: describeAuditAction(entry.action),
    context: context || undefined,
    detail: detailOf(entry, changes),
    href,
  }
}
