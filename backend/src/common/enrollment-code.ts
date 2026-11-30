import { randomInt } from 'node:crypto'

export const DEFAULT_ENROLLMENT_CODE_EXPIRY_DAYS = 14
const MS_PER_DAY = 24 * 60 * 60 * 1000
// No 0/O or 1/I, so a code read aloud or from a board is not mistyped.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const LENGTH = 7

export function generateEnrollmentCode(): string {
  return Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
}

export const enrollmentCodeExpiryAfter = (days: number, now = Date.now()) => new Date(now + days * MS_PER_DAY)
