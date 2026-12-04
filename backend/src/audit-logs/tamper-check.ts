import {
  formatSectionHeading,
  type LedgerBreakDetails,
  type LedgerLastCheck,
  type LedgerVerifyResult,
} from '@polycheck/shared'
import type { Prisma } from '../prisma/client'
import type { PrismaService } from '../prisma/prisma.service'

/**
 * Turns a raw ledger re-scan into something an administrator can act on: when it ran, how long it took, and for a
 * failed record which class and student it belongs to. Also reads the latest run back from the audit log, so the
 * page can say when the records were last checked without running the check again.
 */

type Db = Pick<PrismaService, 'session' | 'attendanceRecord' | 'auditLog' | 'user'>

export async function finishCheck(db: Db, raw: LedgerVerifyResult, startedAt: number): Promise<LedgerVerifyResult> {
  const result: LedgerVerifyResult = {
    ...raw,
    status: raw.status ?? (raw.verified ? 'verified' : 'broken'),
    checkedAt: new Date().toISOString(),
    durationMs: Math.max(0, Date.now() - startedAt),
  }
  if (result.brokenAt) {
    const details = await describeBreak(db, result.brokenAt.sessionId, result.brokenAt.recordId)
    if (details) result.brokenAt = { ...result.brokenAt, details }
  }
  return result
}

/** Best effort: a record that was deleted, or an anchor id, simply has no details. */
export async function describeBreak(db: Db, sessionId: string, recordId: string): Promise<LedgerBreakDetails | null> {
  try {
    const [session, record] = await Promise.all([
      sessionId
        ? db.session.findUnique({
            where: { id: sessionId },
            select: {
              subjectName: true,
              date: true,
              startTime: true,
              section: { select: { section: true, course: true, subject: { select: { code: true, name: true } } } },
            },
          })
        : null,
      recordId
        ? db.attendanceRecord.findUnique({
            where: { id: recordId },
            select: { student: { select: { fullName: true, studentId: true } } },
          })
        : null,
    ])
    if (!session && !record) return null
    const details: LedgerBreakDetails = {}
    if (session) {
      details.subjectCode = session.section?.subject?.code ?? undefined
      details.subjectName = session.section?.subject?.name ?? session.subjectName
      if (session.section)
        details.sectionName = formatSectionHeading({
          section: session.section.section,
          course: session.section.course ?? undefined,
        })
      details.sessionDate = session.date
      details.startTime = session.startTime
    }
    if (record?.student) {
      details.studentName = record.student.fullName
      details.studentNumber = record.student.studentId ?? undefined
    }
    return details
  } catch {
    return null
  }
}

/** What the `ledger.verified` audit row keeps: enough to show the last run again. */
export function checkMetadata(result: LedgerVerifyResult): Prisma.InputJsonObject {
  const metadata: Record<string, Prisma.InputJsonValue> = {
    status: result.status ?? (result.verified ? 'verified' : 'broken'),
    verified: result.verified,
    recordsChecked: result.recordsChecked,
    sessionsChecked: result.sessionsChecked,
  }
  if (result.unhashedRecords !== undefined) metadata.unhashedRecords = result.unhashedRecords
  if (result.lastAnchorDate) metadata.lastAnchorDate = result.lastAnchorDate
  if (result.durationMs !== undefined) metadata.durationMs = result.durationMs
  if (result.brokenAt) {
    const brokenAt: Record<string, Prisma.InputJsonValue> = {
      sessionId: result.brokenAt.sessionId,
      recordId: result.brokenAt.recordId,
      reason: result.brokenAt.reason,
    }
    if (result.brokenAt.details) brokenAt.details = result.brokenAt.details as Prisma.InputJsonObject
    metadata.brokenAt = brokenAt
  }
  return metadata
}

/**
 * Rows written before 2026-12-04 hold only `verified`, `recordsChecked` and `sessionsChecked`. Back then "nothing
 * to check" also wrote `verified: false`, so a failed row with nothing checked and no break is read as that.
 */
export function resultFromMetadata(raw: Prisma.JsonValue | null, checkedAt: Date): LedgerVerifyResult {
  const meta = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
  const verified = meta.verified === true
  const recordsChecked = count(meta.recordsChecked)
  const brokenAt = meta.brokenAt as LedgerVerifyResult['brokenAt'] | undefined
  const status =
    meta.status === 'verified' || meta.status === 'broken' || meta.status === 'insufficient_data'
      ? meta.status
      : verified
        ? 'verified'
        : recordsChecked === 0 && !brokenAt
          ? 'insufficient_data'
          : 'broken'
  const result: LedgerVerifyResult = {
    status,
    verified,
    recordsChecked,
    sessionsChecked: count(meta.sessionsChecked),
    checkedAt: checkedAt.toISOString(),
  }
  if (typeof meta.unhashedRecords === 'number') result.unhashedRecords = meta.unhashedRecords
  if (typeof meta.lastAnchorDate === 'string') result.lastAnchorDate = meta.lastAnchorDate
  if (typeof meta.durationMs === 'number') result.durationMs = meta.durationMs
  if (brokenAt && typeof brokenAt === 'object') result.brokenAt = brokenAt
  return result
}

export async function lastCheck(db: Db): Promise<LedgerLastCheck | null> {
  const row = await db.auditLog.findFirst({
    where: { action: 'ledger.verified' },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { createdAt: true, actorId: true, actorRole: true, metadata: true },
  })
  if (!row) return null
  const actor = row.actorId
    ? await db.user.findUnique({ where: { id: row.actorId }, select: { fullName: true } }).catch(() => null)
    : null
  return {
    checkedAt: row.createdAt.toISOString(),
    checkedBy: row.actorId
      ? { id: row.actorId, name: actor?.fullName ?? 'Unknown account', role: row.actorRole }
      : null,
    result: resultFromMetadata(row.metadata, row.createdAt),
  }
}
