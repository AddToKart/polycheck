import { describe, expect, it } from 'vitest'
import { auditCategory, describeAuditAction } from './audit-activity'

describe('activity log wording', () => {
  it('describes routes in plain words, whatever the parameter names are', () => {
    expect(describeAuditAction('POST /api/attendance/scan')).toBe('Checked in to a class')
    expect(describeAuditAction('POST /api/sessions/:id/activate')).toBe('Started attendance for a class')
    expect(describeAuditAction('DELETE /api/sections/:id/students/:studentId')).toBe('Removed a student from a class')
    expect(describeAuditAction('PUT /api/settings/:key')).toBe('Changed a setting')
    expect(describeAuditAction('POST /api/disputes/')).toBe('Reported an attendance problem')
  })

  it('describes named actions, and stays readable for ones it does not know', () => {
    expect(describeAuditAction('ledger.verified')).toBe('Ran the attendance tamper check')
    expect(describeAuditAction('ai.tool.find_sections')).toBe('The assistant looked up information')
    expect(describeAuditAction('admin.user.created')).toBe('Created an account')
    expect(describeAuditAction('some.new_event')).toBe('Some new event')
    expect(describeAuditAction('PATCH /api/new-thing/:id')).toBe('Edited: new thing')
    expect(describeAuditAction('  ')).toBe('Unknown action')
  })

  it('groups actions into categories for filtering', () => {
    expect(auditCategory('schedules')?.patterns).toContain('schedule.')
    expect(auditCategory('nope')).toBeUndefined()
    expect(auditCategory(undefined)).toBeUndefined()
  })
})
