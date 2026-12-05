import {
  generateTemporaryPassword,
  temporaryPasswordExpired,
  temporaryPasswordExpiry,
} from '../common/temporary-password'

describe('generateTemporaryPassword', () => {
  it('defaults to 8 readable characters with a capital, a small letter and a digit', () => {
    for (let index = 0; index < 200; index += 1) {
      const password = generateTemporaryPassword()
      expect(password).toHaveLength(8)
      expect(password).toMatch(/[A-Z]/)
      expect(password).toMatch(/[a-z]/)
      expect(password).toMatch(/[2-9]/)
      expect(password).not.toMatch(/[ILOlo01]/)
      expect(password).toMatch(/^[A-Za-z2-9]+$/)
    }
  })

  it('honours the configured length within 6-16', () => {
    expect(generateTemporaryPassword(12)).toHaveLength(12)
    expect(generateTemporaryPassword(3)).toHaveLength(6)
    expect(generateTemporaryPassword(40)).toHaveLength(16)
  })

  it('is effectively unique across a classroom-sized batch', () => {
    const sample = new Set(Array.from({ length: 200 }, () => generateTemporaryPassword()))
    expect(sample.size).toBeGreaterThan(190)
  })
})

describe('temporary password validity', () => {
  const issuedAt = new Date('2026-12-05T00:00:00Z')
  const student = { role: 'student', mustChangePassword: true, temporaryPasswordIssuedAt: issuedAt }

  it('expires after the configured hours', () => {
    expect(temporaryPasswordExpired(student, 24, new Date('2026-12-05T23:59:00Z'))).toBe(false)
    expect(temporaryPasswordExpired(student, 24, new Date('2026-12-06T00:01:00Z'))).toBe(true)
    expect(temporaryPasswordExpiry(issuedAt, 24)).toBe('2026-12-06T00:00:00.000Z')
  })

  it('never expires with 0 hours, after the password was changed, for older passwords or for super admins', () => {
    const later = new Date('2027-01-01T00:00:00Z')
    expect(temporaryPasswordExpired(student, 0, later)).toBe(false)
    expect(temporaryPasswordExpiry(issuedAt, 0)).toBeNull()
    expect(temporaryPasswordExpired({ ...student, mustChangePassword: false }, 24, later)).toBe(false)
    expect(temporaryPasswordExpired({ ...student, temporaryPasswordIssuedAt: null }, 24, later)).toBe(false)
    expect(temporaryPasswordExpired({ ...student, role: 'super_admin' }, 24, later)).toBe(false)
  })
})
