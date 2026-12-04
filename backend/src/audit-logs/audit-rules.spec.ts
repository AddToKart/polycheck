import { ROUTINE_ACTIONS, TWIN_ACTIONS, quietWhere, ruleFor, rulesWhere } from './audit-rules'
import { describeEntry, targetsOf, type AuditNames } from './audit-describe'

const noNames = (): AuditNames => ({
  session: new Map(),
  section: new Map(),
  record: new Map(),
  user: new Map(),
  subject: new Map(),
  room: new Map(),
})

describe('audit rules', () => {
  const entry = (action: string, outcome: 'succeeded' | 'failed' = 'succeeded', metadata = {}) => ({
    action,
    outcome,
    metadata,
  })

  it('marks overrides and off-campus class areas as rules broken', () => {
    for (const action of ['session.activation_override', 'session.geofence_off_campus']) {
      expect(ruleFor(entry(action))?.level).toBe('critical')
    }
  })

  it('shows a cancelled or moved class to the administrator, once, with its details', () => {
    expect(ruleFor(entry('session.cancelled'))?.flag).toBe('Class cancelled')
    expect(ruleFor(entry('session.rescheduled'))?.level).toBe('review')
    // The request behind each one is a twin of the named entry, so it is not listed twice.
    expect(TWIN_ACTIONS).toContain('POST /api/sessions/:id/cancel')
    expect(TWIN_ACTIONS).toContain('PATCH /api/sessions/:id')
    const cancelled = describeEntry(
      {
        action: 'session.cancelled',
        entityType: 'session',
        entityId: 'sess-1',
        metadata: { subject: 'Networks', date: '2099-03-02', startTime: '09:00', endTime: '10:30', reason: 'Seminar' },
      } as never,
      targetsOf({ action: 'session.cancelled', entityType: 'session', entityId: 'sess-1', metadata: {} } as never),
      noNames(),
    )
    expect(cancelled.detail).toContain('Reason: Seminar')
    expect(cancelled.detail).toContain('Networks')
  })

  it('highlights a failed integrity check but not a passing one', () => {
    expect(ruleFor(entry('ledger.verified', 'succeeded', { status: 'broken', verified: false }))?.level).toBe(
      'critical',
    )
    expect(ruleFor(entry('ledger.verified', 'succeeded', { status: 'verified', verified: true }))).toBeUndefined()
    // Nothing to check is not tampering.
    expect(
      ruleFor(entry('ledger.verified', 'succeeded', { status: 'insufficient_data', verified: false })),
    ).toBeUndefined()
    const describe = (metadata: Record<string, unknown>) =>
      describeEntry(
        { action: 'ledger.verified', entityType: 'audit', entityId: null, metadata } as never,
        targetsOf({ action: 'ledger.verified', entityType: 'audit', entityId: null, metadata: {} } as never),
        noNames(),
      ).detail
    expect(describe({ status: 'verified', verified: true, recordsChecked: 12 })).toContain('12 records intact')
    expect(describe({ status: 'insufficient_data', verified: false, recordsChecked: 0 })).toContain(
      'Nothing could be checked yet',
    )
    const broken = describe({
      status: 'broken',
      verified: false,
      recordsChecked: 3,
      brokenAt: { details: { subjectCode: 'IT 101', sessionDate: '2026-12-02', studentName: 'Juan Dela Cruz' } },
    })
    expect(broken).toContain('Found a changed or deleted attendance record')
    expect(broken).toContain('Juan Dela Cruz')
  })

  it('highlights a start refused for being off campus, and no other refusal', () => {
    const start = 'POST /api/sessions/:id/activate'
    expect(ruleFor(entry(start, 'failed', { errorCode: 'teacher_location_outside_geofence' }))?.level).toBe('critical')
    expect(ruleFor(entry(start, 'failed', { errorCode: 'something_else' }))).toBeUndefined()
    expect(ruleFor(entry(start))).toBeUndefined()
  })

  it('asks for review of changes made by hand, only when they went through', () => {
    expect(ruleFor(entry('attendance.status.changed'))?.level).toBe('review')
    expect(ruleFor(entry('PUT /api/settings/:key'))?.flag).toBe('Setting changed')
    expect(ruleFor(entry('PUT /api/settings/:key', 'failed'))).toBeUndefined()
  })

  it('treats everyday use as routine, and never a highlighted action', () => {
    expect(ROUTINE_ACTIONS).toEqual(
      expect.arrayContaining(['POST /api/auth/logout', 'POST /api/attendance/scan', 'ai.chat']),
    )
    const highlighted = JSON.stringify(rulesWhere(['critical', 'review']))
    for (const action of ROUTINE_ACTIONS) expect(highlighted).not.toContain(`"${action}"`)
  })

  it('keeps duplicates hidden when everyday use is asked for', () => {
    const everything = JSON.stringify(quietWhere(true))
    expect(everything).toContain('"POST /api/attendance/at-risk/referrals"')
    expect(everything).not.toContain('"POST /api/auth/logout"')
    expect(JSON.stringify(quietWhere())).toContain('"POST /api/auth/logout"')
  })

  it('hides only the successful request behind a named entry', () => {
    expect(TWIN_ACTIONS).toContain('POST /api/attendance/at-risk/referrals')
    expect(quietWhere()).toContainEqual({
      NOT: { action: { in: TWIN_ACTIONS }, metadata: { path: ['outcome'], equals: 'succeeded' } },
    })
  })
})

describe('audit descriptions', () => {
  it('names the student and class of a changed mark and says what changed', () => {
    const entry = {
      action: 'attendance.status.changed',
      entityType: 'attendance',
      entityId: 'rec-1',
      metadata: { from: 'absent', to: 'present' },
    }
    const targets = targetsOf(entry)
    expect(targets.record).toBe('rec-1')
    const names = noNames()
    names.record.set('rec-1', 'Sample Student · Computing')

    expect(describeEntry(entry, targets, names)).toMatchObject({
      summary: 'Changed an attendance mark',
      context: 'Sample Student · Computing',
      detail: 'From Absent to Present',
    })
  })

  it('says how far from the class area a class was started', () => {
    const entry = {
      action: 'session.activation_override',
      entityType: 'session',
      entityId: 'ses-1',
      metadata: { distanceMeters: 1240, allowedDistanceMeters: 150 },
    }
    const names = noNames()
    names.session.set('ses-1', 'Computing · Section A')

    expect(describeEntry(entry, targetsOf(entry), names)).toMatchObject({
      detail: '1.2 km from the class area (allowed 150 m)',
      href: '/faculty/sessions/ses-1',
    })
  })

  it('finds the student in older request entries from the address', () => {
    const targets = targetsOf({
      action: 'DELETE /api/sections/:id/students/:studentId',
      entityType: 'sections',
      entityId: 'sec-1',
      metadata: { path: '/api/sections/sec-1/students/stu-1' },
    })
    expect(targets).toMatchObject({ section: 'sec-1', user: 'stu-1' })
  })

  it('shows the new value of a known setting and the reason a request was refused', () => {
    const setting = {
      action: 'PUT /api/settings/:key',
      entityType: 'settings',
      entityId: 'admin_managed_schedules',
      metadata: { path: '/api/settings/admin_managed_schedules', changes: { value: 'true' } },
    }
    expect(describeEntry(setting, targetsOf(setting), noNames())).toMatchObject({
      context: 'Office manages class schedules',
      detail: 'Set to On',
    })
    const refused = {
      action: 'POST /api/sessions',
      entityType: 'sessions',
      entityId: null,
      metadata: { outcome: 'failed', errorMessage: 'The room is already reserved' },
    }
    expect(describeEntry(refused, targetsOf(refused), noNames()).detail).toBe('Refused: The room is already reserved')
  })
})
