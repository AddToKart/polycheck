import {
  base32Decode,
  base32Encode,
  generateBackupCodes,
  generateTotpSecret,
  groupSecret,
  hashBackupCode,
  maskEmail,
  matchTotp,
  normalizeBackupCode,
  otpauthUrl,
  totpCodeAt,
  totpStep,
} from './totp'

describe('TOTP', () => {
  // RFC 6238 appendix B test secret ("12345678901234567890" as ASCII), SHA-1, truncated to 6 digits.
  const rfcSecret = base32Encode(Buffer.from('12345678901234567890'))

  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('matches the RFC 6238 vector at %i s', (seconds, code) => {
    expect(totpCodeAt(rfcSecret, totpStep(seconds * 1000))).toBe(code)
  })

  it('round-trips base32', () => {
    const bytes = Buffer.from('polycheck two-step')
    expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true)
    expect(base32Decode(groupSecret(base32Encode(bytes))).equals(bytes)).toBe(true)
  })

  it('generates 160-bit secrets', () => {
    const secret = generateTotpSecret()
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)
    expect(base32Decode(secret)).toHaveLength(20)
  })

  it('accepts the current step and one step either side, and nothing further', () => {
    const secret = generateTotpSecret()
    const now = 1_800_000_000_000
    const step = totpStep(now)
    expect(matchTotp(secret, totpCodeAt(secret, step), now)).toBe(step)
    expect(matchTotp(secret, totpCodeAt(secret, step - 1), now)).toBe(step - 1)
    expect(matchTotp(secret, totpCodeAt(secret, step + 1), now)).toBe(step + 1)
    const far = totpCodeAt(secret, step + 3)
    const neighbours = [step - 1, step, step + 1].map((s) => totpCodeAt(secret, s))
    if (!neighbours.includes(far)) expect(matchTotp(secret, far, now)).toBeNull()
  })

  it('rejects anything that is not six digits', () => {
    const secret = generateTotpSecret()
    expect(matchTotp(secret, '12345')).toBeNull()
    expect(matchTotp(secret, 'abcdef')).toBeNull()
    expect(matchTotp(secret, '1234567')).toBeNull()
  })

  it('builds an otpauth link authenticator apps understand', () => {
    const url = otpauthUrl('JBSWY3DPEHPK3PXP', 'admin@example.edu.ph')
    expect(url.startsWith('otpauth://totp/PolyCheck%3Aadmin%40example.edu.ph?')).toBe(true)
    const params = new URL(url).searchParams
    expect(params.get('secret')).toBe('JBSWY3DPEHPK3PXP')
    expect(params.get('issuer')).toBe('PolyCheck')
    expect(params.get('digits')).toBe('6')
    expect(params.get('period')).toBe('30')
  })
})

describe('backup codes', () => {
  it('issues distinct XXXX-XXXX codes without look-alike characters', () => {
    const codes = generateBackupCodes(10)
    expect(new Set(codes).size).toBe(10)
    for (const code of codes) {
      expect(code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/)
      expect(code).not.toMatch(/[01ILO]/)
    }
  })

  it('accepts the code however it is typed', () => {
    expect(normalizeBackupCode('abcd-efgh')).toBe('ABCDEFGH')
    expect(normalizeBackupCode(' ABCD EFGH ')).toBe('ABCDEFGH')
    expect(normalizeBackupCode('ABCDEFG')).toBeNull()
    expect(normalizeBackupCode('ABCD-EFG0')).toBeNull()
  })

  it('hashes the normalised form', () => {
    expect(hashBackupCode('ABCDEFGH')).toBe(hashBackupCode(normalizeBackupCode('abcd-efgh')!))
    expect(hashBackupCode('ABCDEFGH')).not.toBe(hashBackupCode('ABCDEFGJ'))
  })
})

describe('maskEmail', () => {
  it('keeps only the first letter and the domain', () => {
    expect(maskEmail('juan.delacruz@example.edu.ph')).toBe('j***@example.edu.ph')
    expect(maskEmail('broken')).toBe('***')
  })
})
