import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

/**
 * Time-based one-time passwords (RFC 6238, the scheme Google and Microsoft Authenticator use):
 * HMAC-SHA1, 30-second steps, 6 digits. Written here rather than pulled from a package so the whole
 * check is a few auditable lines.
 */
export const TOTP_PERIOD_SECONDS = 30
export const TOTP_DIGITS = 6
/** Codes from one step before or after are accepted, for phone clocks that are a little off. */
export const TOTP_WINDOW = 1

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Encode(bytes: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=-]/g, '').toUpperCase()
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char)
    if (index < 0) throw new Error('Invalid base32 character')
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/** A new 160-bit secret, base32 (the length RFC 4226 recommends). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20))
}

/** `ABCD EFGH ...` for typing into an app by hand. */
export function groupSecret(secret: string): string {
  return secret.replace(/(.{4})/g, '$1 ').trim()
}

export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS)
}

export function totpCodeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0')
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

/**
 * The time step a correct code belongs to, or null. Every candidate is compared (no early exit) so the
 * timing does not reveal which window matched.
 */
export function matchTotp(secret: string, code: string, nowMs = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null
  const current = totpStep(nowMs)
  let matched: number | null = null
  for (let offset = -TOTP_WINDOW; offset <= TOTP_WINDOW; offset += 1) {
    const step = current + offset
    if (safeEqual(totpCodeAt(secret, step), code) && matched === null) matched = step
  }
  return matched
}

export function otpauthUrl(secret: string, accountLabel: string, issuer = 'PolyCheck'): string {
  const label = encodeURIComponent(`${issuer}:${accountLabel}`)
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  })
  return `otpauth://totp/${label}?${params.toString()}`
}

// ── Backup codes ──
// 8 characters from an alphabet without look-alikes (no 0/O, 1/I/L), shown as XXXX-XXXX. About 40 bits each;
// they are single-use and also count against the wrong-code lockout.
const BACKUP_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export function generateBackupCodes(count: number): string[] {
  const codes = new Set<string>()
  while (codes.size < count) {
    let raw = ''
    for (let i = 0; i < 8; i += 1) raw += BACKUP_ALPHABET[randomInt(BACKUP_ALPHABET.length)]
    codes.add(`${raw.slice(0, 4)}-${raw.slice(4)}`)
  }
  return [...codes]
}

/** `abcd efgh`, `ABCD-EFGH` and `ABCDEFGH` are the same code. */
export function normalizeBackupCode(raw: string): string | null {
  const clean = raw.replace(/[\s-]/g, '').toUpperCase()
  if (clean.length !== 8) return null
  for (const char of clean) if (!BACKUP_ALPHABET.includes(char)) return null
  return clean
}

export function hashBackupCode(normalized: string): string {
  return createHash('sha256').update(`polycheck-mfa-backup:${normalized}`).digest('hex')
}

// ── Email codes ──
export function generateEmailCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

export function hashEmailCode(userId: string, code: string): string {
  return createHash('sha256').update(`polycheck-mfa-email:${userId}:${code}`).digest('hex')
}

export function sameHash(a: string, b: string): boolean {
  return safeEqual(a, b)
}

/** `juan.delacruz@example.edu.ph` → `j***@example.edu.ph`. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@')
  if (!local || !domain) return '***'
  return `${local[0]}***@${domain}`
}
