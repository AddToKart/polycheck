import { randomInt } from 'node:crypto'

/**
 * Temporary passwords: the ones an administrator, IT coordinator, professor or import hands out, which the person
 * must change at first sign-in (`User.mustChangePassword`). Both their length and how long they stay valid are super
 * admin settings.
 *
 * `User.temporaryPasswordIssuedAt` is stamped by a database trigger whenever a password is written with
 * `mustChangePassword` on (migration `20261205180000_temporary_password_expiry`) and cleared when it is turned off,
 * so every way of issuing one (single create, reset, IT console, imports) is covered without each remembering to.
 */
export const TEMPORARY_PASSWORD_LENGTH_SETTING = 'temporary_password_length'
export const TEMPORARY_PASSWORD_VALID_HOURS_SETTING = 'temporary_password_valid_hours'

export const TEMPORARY_PASSWORD_LENGTH_DEFAULT = 8
export const TEMPORARY_PASSWORD_LENGTH_RANGE = { min: 6, max: 16 } as const
export const TEMPORARY_PASSWORD_VALID_HOURS_DEFAULT = 24
/** 0 means a temporary password never expires. 720 hours is 30 days. */
export const TEMPORARY_PASSWORD_VALID_HOURS_RANGE = { min: 0, max: 720 } as const

// No look-alike characters (I, l, O, 0, 1) and no symbols: these are read aloud, written on slips and typed on phones.
const UPPER = 'ABCDEFGHJKMNPQRSTUVWXYZ'
const LOWER = 'abcdefghjkmnpqrstuvwxyz'
const DIGITS = '23456789'
const ALL = `${UPPER}${LOWER}${DIGITS}`

const pick = (alphabet: string) => alphabet[randomInt(0, alphabet.length)]

const clamp = (value: number, range: { min: number; max: number }) => Math.min(range.max, Math.max(range.min, value))

/** A short, readable temporary password with at least one capital, one small letter and one digit. */
export function generateTemporaryPassword(length: number = TEMPORARY_PASSWORD_LENGTH_DEFAULT): string {
  const target = clamp(
    Math.floor(Number.isFinite(length) ? length : TEMPORARY_PASSWORD_LENGTH_DEFAULT),
    TEMPORARY_PASSWORD_LENGTH_RANGE,
  )
  const characters = [pick(UPPER), pick(LOWER), pick(DIGITS)]
  while (characters.length < target) characters.push(pick(ALL))
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1)
    ;[characters[index], characters[swap]] = [characters[swap], characters[index]]
  }
  return characters.join('')
}

interface SettingReader {
  institutionSetting: {
    findUnique(args: { where: { key: string }; select: { value: true } }): Promise<{ value: string } | null>
  }
}

async function readInteger(db: SettingReader, key: string, fallback: number, range: { min: number; max: number }) {
  try {
    const row = await db.institutionSetting.findUnique({ where: { key }, select: { value: true } })
    const value = row?.value.trim() ?? ''
    if (!/^\d+$/.test(value)) return fallback
    return clamp(Number.parseInt(value, 10), range)
  } catch {
    return fallback
  }
}

export interface TemporaryPasswordPolicy {
  length: number
  /** 0 = never expires. */
  validHours: number
}

export async function readTemporaryPasswordPolicy(db: SettingReader): Promise<TemporaryPasswordPolicy> {
  const [length, validHours] = await Promise.all([
    readInteger(
      db,
      TEMPORARY_PASSWORD_LENGTH_SETTING,
      TEMPORARY_PASSWORD_LENGTH_DEFAULT,
      TEMPORARY_PASSWORD_LENGTH_RANGE,
    ),
    readInteger(
      db,
      TEMPORARY_PASSWORD_VALID_HOURS_SETTING,
      TEMPORARY_PASSWORD_VALID_HOURS_DEFAULT,
      TEMPORARY_PASSWORD_VALID_HOURS_RANGE,
    ),
  ])
  return { length, validHours }
}

/** Generates a temporary password with the school's length, plus when it stops working (null = never). */
export async function issueTemporaryPassword(
  db: SettingReader,
  now: Date = new Date(),
): Promise<{ password: string; expiresAt: string | null }> {
  const policy = await readTemporaryPasswordPolicy(db)
  return {
    password: generateTemporaryPassword(policy.length),
    expiresAt: temporaryPasswordExpiry(now, policy.validHours),
  }
}

export function temporaryPasswordExpiry(issuedAt: Date, validHours: number): string | null {
  return validHours > 0 ? new Date(issuedAt.getTime() + validHours * 3_600_000).toISOString() : null
}

/**
 * True when the account still holds a temporary password whose time is up. Super admins are exempt: nobody could
 * reset the only administrator, and the bootstrap account starts with a temporary password.
 */
export function temporaryPasswordExpired(
  user: { role: string; mustChangePassword: boolean; temporaryPasswordIssuedAt?: Date | null },
  validHours: number,
  now: Date = new Date(),
): boolean {
  if (user.role === 'super_admin' || !user.mustChangePassword || !user.temporaryPasswordIssuedAt) return false
  if (validHours <= 0) return false
  return now.getTime() > user.temporaryPasswordIssuedAt.getTime() + validHours * 3_600_000
}

export const TEMPORARY_PASSWORD_EXPIRED = {
  code: 'temporary_password_expired',
  message:
    'This temporary password has expired. Ask your professor or the administrator to reset it and give you a new one.',
}
