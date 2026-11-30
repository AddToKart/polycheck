import type { Prisma } from '../prisma/client'

/** A catalog code or name as it is stored: no stray, leading, trailing or doubled spaces. */
export function catalogText(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

/**
 * A class nothing has happened to yet. Renaming a subject or a room updates the names saved on these; classes
 * already held keep the names they were taught under.
 */
export const NOT_STARTED_SESSION = {
  isActive: false,
  endedAt: null,
  qrToken: null,
  startQrToken: null,
  endQrToken: null,
  attendanceRecords: { none: {} },
} satisfies Prisma.SessionWhereInput
