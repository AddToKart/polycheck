import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import {
  ATTENDANCE_EDIT_WINDOW_SETTING,
  attendanceEditWindowHours,
  formatCampusDate,
  type AttendanceImportAnalysis,
  type AttendanceImportAnalyzeInput,
  type AttendanceImportCellResult,
  type AttendanceImportCommitResult,
  type AttendanceImportHistoryEntry,
  type AttendanceImportPlan,
  type AttendanceImportPreview,
  type AttendanceImportSource,
  type AttendanceImportUndoResult,
} from '@polycheck/shared'
import { ledgerDateOf } from '@polycheck/shared/ledger'
import type { RequestUser } from '../auth/authenticated-principal'
import { acquireSessionLedgerLock, LedgerService } from '../attendance/ledger.service'
import { LEDGER_RECORDS_REMOVED_ACTION } from '../common/constants/ledger'
import { RedisService } from '../infrastructure/redis.service'
import { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { analyzeTables } from './logic/analyze'
import { buildPreview, type PreviewContext, type PreviewMeeting, type PreviewWork } from './logic/preview'
import { SheetReadingService } from './sheet-reading.service'

const CAMPUS_OFFSET = '+08:00'
const TRANSACTION_OPTIONS = { timeout: 60_000, maxWait: 10_000 }
const LOCK_TTL_SECONDS = 120
const HISTORY_LIMIT = 50

type Db = Prisma.TransactionClient | PrismaService

const campusClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const campusInstant = (date: string, time: string) => new Date(`${date}T${time}:00${CAMPUS_OFFSET}`)

const WRITES = new Set<AttendanceImportCellResult['action']>(['create', 'fill', 'update'])

/** What the screens receive: the save step's private fields stay here. */
function publicPreview(work: PreviewWork): AttendanceImportPreview {
  return {
    ...work,
    meetings: work.meetings.map(
      ({ neverStarted: _neverStarted, recorded: _recorded, ...meeting }: PreviewMeeting) => meeting,
    ),
  }
}

@Injectable()
export class AttendanceImportService {
  private readonly logger = new Logger(AttendanceImportService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly ledger: LedgerService,
    private readonly sheets: SheetReadingService,
  ) {}

  /** Imports are for the professor who teaches the section, and nobody else. */
  async requireOwnSection(sectionId: string, user: RequestUser) {
    const section = await this.prisma.section.findUnique({
      where: { id: sectionId },
      select: {
        id: true,
        teacherId: true,
        room: true,
        subject: { select: { name: true } },
        schedule: { select: { day: true, startTime: true, endTime: true, room: true } },
      },
    })
    if (!section) throw new NotFoundException('Section not found')
    if (user.role !== 'teacher' || section.teacherId !== user.id) {
      throw new ForbiddenException('Only the professor of this section can import its attendance')
    }
    return section
  }

  async analyze(
    sectionId: string,
    input: AttendanceImportAnalyzeInput,
    user: RequestUser,
  ): Promise<AttendanceImportAnalysis> {
    const section = await this.requireOwnSection(sectionId, user)
    if (input.weekOneDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.weekOneDate)) {
      throw new BadRequestException('Give the week 1 date as YYYY-MM-DD')
    }
    return analyzeTables(input.tables, {
      today: formatCampusDate(),
      schedule: section.schedule,
      weekOneDate: input.weekOneDate,
      headerRows: input.headerRows,
      layouts: input.layouts,
    })
  }

  async preview(sectionId: string, plan: AttendanceImportPlan, user: RequestUser): Promise<AttendanceImportPreview> {
    await this.requireOwnSection(sectionId, user)
    return publicPreview(buildPreview(plan, await this.loadContext(this.prisma, sectionId)))
  }

  async save(
    sectionId: string,
    plan: AttendanceImportPlan,
    checksum: string,
    user: RequestUser,
  ): Promise<AttendanceImportCommitResult> {
    const section = await this.requireOwnSection(sectionId, user)
    const aiModel = plan.source === 'scan' ? await this.sheets.currentModel() : null

    return this.withSectionLock(sectionId, async () => {
      const planned = buildPreview(plan, await this.loadContext(this.prisma, sectionId))
      const lockedSessions = planned.meetings
        .flatMap((meeting) => (meeting.sessionId ? [meeting.sessionId] : []))
        .sort()

      try {
        return await this.prisma.$transaction(async (tx) => {
          // Ledger locks come before any row lock, in one order, like every other attendance writer.
          for (const sessionId of lockedSessions) await acquireSessionLedgerLock(tx, sessionId)
          // Read again under the locks: what is written must be what the teacher saw.
          const context = await this.loadContext(tx, sectionId)
          const work = buildPreview(plan, context)
          if (work.checksum !== checksum) throw this.changed()
          if (!work.canSave) {
            throw new BadRequestException({
              message: work.problems[0]?.message ?? 'Fix the problems in the preview first.',
              code: 'import_has_problems',
            })
          }
          return this.write(tx, { section, plan, work, context, user, aiModel })
        }, TRANSACTION_OPTIONS)
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw this.changed()
        throw error
      }
    })
  }

  private async write(
    tx: Prisma.TransactionClient,
    input: {
      section: Awaited<ReturnType<AttendanceImportService['requireOwnSection']>>
      plan: AttendanceImportPlan
      work: PreviewWork
      context: PreviewContext
      user: RequestUser
      aiModel: string | null
    },
  ): Promise<AttendanceImportCommitResult> {
    const { section, plan, work, context, user, aiModel } = input
    const now = new Date()
    const importId = randomUUID()
    const writes = work.cells.filter((cell) => WRITES.has(cell.action))
    const changes: Prisma.AttendanceImportChangeCreateManyInput[] = []

    await tx.attendanceImport.create({
      data: {
        id: importId,
        sectionId: section.id,
        createdById: user.id,
        fileName: plan.fileName,
        fileSha256: plan.fileSha256 ?? null,
        source: plan.source,
        aiModel,
      },
    })

    // Classes first: a missing one is created already finished, with no QR code and no location.
    const sessionIds = new Map<string, string>()
    let createdSessions = 0
    const needed = new Set(writes.map((cell) => cell.meetingKey))
    for (const meeting of work.meetings.filter((entry) => needed.has(entry.key))) {
      const scheduledEnd = campusInstant(meeting.date, meeting.endTime)
      const endedAt = scheduledEnd < now ? scheduledEnd : now
      if (meeting.action === 'create') {
        const weekday = new Date(`${meeting.date}T00:00:00Z`).toLocaleDateString('en-US', {
          weekday: 'short',
          timeZone: 'UTC',
        })
        const scheduled = section.schedule.find((slot) => slot.day === weekday)
        const created = await tx.session.create({
          data: {
            sectionId: section.id,
            teacherId: user.id,
            subjectName: section.subject.name,
            date: meeting.date,
            startTime: meeting.startTime,
            endTime: meeting.endTime,
            room: scheduled?.room ?? section.room ?? null,
            mode: 'in_person',
            qrValidityMinutes: 15,
            gracePeriodMinutes: 15,
            isActive: false,
            endedAt,
            importId,
          },
        })
        sessionIds.set(meeting.key, created.id)
        createdSessions += 1
        changes.push({ importId, kind: 'session_created', sessionId: created.id })
        continue
      }
      const sessionId = meeting.sessionId as string
      sessionIds.set(meeting.key, sessionId)
      if (meeting.neverStarted) {
        // Claimed in one statement, so a class started a moment ago is not closed under the teacher.
        const closed = await tx.session.updateMany({
          where: { id: sessionId, isActive: false, endedAt: null, qrToken: null, startQrToken: null, endQrToken: null },
          data: { endedAt },
        })
        if (closed.count !== 1) throw this.changed()
        changes.push({ importId, kind: 'session_closed', sessionId })
      }
    }

    const recordByKey = new Map(context.records.map((record) => [`${record.studentId}|${record.sessionId}`, record]))
    const students = await tx.enrollment.findMany({
      where: { sectionId: section.id },
      select: { studentId: true, student: { select: { fullName: true, program: true } } },
    })
    const studentById = new Map(students.map((entry) => [entry.studentId, entry.student]))

    let updatedRecords = 0
    const creations = new Map<string, AttendanceImportCellResult[]>()
    for (const cell of writes) {
      const sessionId = sessionIds.get(cell.meetingKey) as string
      if (cell.action === 'create') {
        const list = creations.get(sessionId) ?? []
        list.push(cell)
        creations.set(sessionId, list)
        continue
      }
      const record = recordByKey.get(`${cell.studentId}|${sessionId}`)!
      const updated = await tx.attendanceRecord.updateMany({
        where: { id: record.id, status: record.status as Prisma.AttendanceRecordWhereInput['status'] },
        data: { status: cell.mark, manuallySet: true, importId },
      })
      if (updated.count !== 1) throw this.changed()
      const stored = await tx.attendanceRecord.findUniqueOrThrow({
        where: { id: record.id },
        select: { id: true, sessionId: true, studentId: true, timestamp: true, recordHash: true },
      })
      // The timestamp is part of the hash and is never rewritten; a row not yet chained is chained now.
      if (!stored.recordHash) await this.ledger.appendLedger(tx, stored)
      updatedRecords += 1
      changes.push({
        importId,
        kind: 'record_updated',
        sessionId,
        recordId: record.id,
        studentId: cell.studentId,
        previousStatus: record.status,
        newStatus: cell.mark,
        previousManuallySet: record.manuallySet,
        previousImportId: record.importId,
      })
    }

    let createdRecords = 0
    const meetingBySession = new Map(
      work.meetings.flatMap((meeting) => {
        const id = sessionIds.get(meeting.key)
        return id ? [[id, meeting] as const] : []
      }),
    )
    // Strictly increasing, so the chain head is unambiguous for the next writer.
    let writeOrder = now.getTime()
    for (const [sessionId, cells] of [...creations.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const meeting = meetingBySession.get(sessionId)!
      // The class start, so date filters and reports place the mark in the right week.
      const timestamp = campusInstant(meeting.date, meeting.startTime)
      const links = await this.ledger.chainNewRows(
        tx,
        sessionId,
        cells.map((cell) => ({ studentId: cell.studentId, timestamp })),
      )
      const data = cells.map((cell, index) => {
        const student = studentById.get(cell.studentId)!
        const id = randomUUID()
        changes.push({
          importId,
          kind: 'record_created',
          sessionId,
          recordId: id,
          studentId: cell.studentId,
          newStatus: cell.mark,
        })
        writeOrder += 1
        return {
          id,
          sessionId,
          sectionId: section.id,
          studentId: cell.studentId,
          studentName: student.fullName,
          studentProgram: student.program,
          timestamp,
          status: cell.mark,
          // Nobody's phone was there, so there is no location to record.
          latitude: null,
          longitude: null,
          isSynced: true,
          syncedAt: now,
          manuallySet: true,
          importId,
          createdAt: new Date(writeOrder),
          ...links[index],
        }
      })
      await tx.attendanceRecord.createMany({ data })
      createdRecords += data.length
    }

    await tx.attendanceImportChange.createMany({ data: changes })
    await tx.attendanceImport.update({
      where: { id: importId },
      data: { createdRecords, updatedRecords, createdSessions },
    })
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        actorRole: user.role,
        action: 'attendance.import.saved',
        entityType: 'section',
        entityId: section.id,
        metadata: {
          importId,
          fileName: plan.fileName,
          fileSha256: plan.fileSha256 ?? null,
          source: plan.source,
          aiModel,
          createdRecords,
          updatedRecords,
          createdSessions,
          keptConflicts: work.summary.keptConflicts,
        },
      },
    })
    return { importId, createdRecords, updatedRecords, createdSessions }
  }

  async history(sectionId: string, user: RequestUser): Promise<AttendanceImportHistoryEntry[]> {
    await this.requireOwnSection(sectionId, user)
    const imports = await this.prisma.attendanceImport.findMany({
      where: { sectionId },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_LIMIT,
    })
    const people = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(imports.map((entry) => entry.createdById))] } },
      select: { id: true, fullName: true },
    })
    const names = new Map(people.map((person) => [person.id, person.fullName]))
    return imports.map((entry) => ({
      id: entry.id,
      fileName: entry.fileName,
      source: entry.source as AttendanceImportSource,
      aiModel: entry.aiModel,
      createdAt: entry.createdAt.toISOString(),
      createdByName: names.get(entry.createdById) ?? 'Unknown',
      createdRecords: entry.createdRecords,
      updatedRecords: entry.updatedRecords,
      createdSessions: entry.createdSessions,
      undoneAt: entry.undoneAt?.toISOString() ?? null,
    }))
  }

  async undo(sectionId: string, importId: string, user: RequestUser): Promise<AttendanceImportUndoResult> {
    await this.requireOwnSection(sectionId, user)
    return this.withSectionLock(sectionId, async () => {
      const entry = await this.prisma.attendanceImport.findFirst({
        where: { id: importId, sectionId },
        include: { changes: true },
      })
      if (!entry) throw new NotFoundException('Import not found')
      if (entry.undoneAt) throw new ConflictException('This import was already undone')
      const sessionIds = [...new Set(entry.changes.map((change) => change.sessionId))].sort()

      return this.prisma.$transaction(async (tx) => {
        for (const sessionId of sessionIds) await acquireSessionLedgerLock(tx, sessionId)
        const claimed = await tx.attendanceImport.updateMany({
          where: { id: importId, undoneAt: null },
          data: { undoneAt: new Date(), undoneById: user.id },
        })
        if (claimed.count !== 1) throw new ConflictException('This import was already undone')

        const recordIds = entry.changes.flatMap((change) => (change.recordId ? [change.recordId] : []))
        const records = await tx.attendanceRecord.findMany({
          where: { id: { in: recordIds } },
          select: {
            id: true,
            sessionId: true,
            status: true,
            importId: true,
            excuseStatus: true,
            disputeReason: true,
            timestamp: true,
            recordHash: true,
          },
        })
        const byId = new Map(records.map((record) => [record.id, record]))
        const result: AttendanceImportUndoResult = {
          removedRecords: 0,
          restoredRecords: 0,
          removedSessions: 0,
          keptRecords: 0,
        }
        const removable: typeof records = []

        for (const change of entry.changes) {
          if (!change.recordId) continue
          const record = byId.get(change.recordId)
          if (!record) continue
          // Anything touched since the import is somebody's later decision and stays.
          const untouched =
            record.status === change.newStatus && record.importId === importId && record.excuseStatus !== 'pending'
          if (change.kind === 'record_created') {
            if (untouched && !record.excuseStatus && !record.disputeReason) removable.push(record)
            else result.keptRecords += 1
            continue
          }
          if (!untouched) {
            result.keptRecords += 1
            continue
          }
          await tx.attendanceRecord.update({
            where: { id: record.id },
            data: {
              status: change.previousStatus as Prisma.AttendanceRecordUpdateInput['status'],
              manuallySet: change.previousManuallySet ?? false,
              importId: change.previousImportId,
            },
          })
          result.restoredRecords += 1
        }

        if (removable.length > 0) {
          await this.noteRemovedRows(tx, entry.id, sectionId, removable)
          await tx.attendanceRecord.deleteMany({ where: { id: { in: removable.map((record) => record.id) } } })
          result.removedRecords = removable.length
        }

        for (const change of entry.changes) {
          if (change.kind !== 'session_created' && change.kind !== 'session_closed') continue
          const session = await tx.session.findUnique({
            where: { id: change.sessionId },
            select: {
              isActive: true,
              _count: { select: { attendanceRecords: true, proofsOfClass: true, scanAttempts: true } },
            },
          })
          // A class that has gained anything since is a real class now.
          const empty =
            session &&
            !session.isActive &&
            session._count.attendanceRecords === 0 &&
            session._count.proofsOfClass === 0 &&
            session._count.scanAttempts === 0
          if (!empty) continue
          if (change.kind === 'session_created') {
            await tx.session.delete({ where: { id: change.sessionId } })
            result.removedSessions += 1
          } else {
            await tx.session.update({ where: { id: change.sessionId }, data: { endedAt: null } })
          }
        }

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorRole: user.role,
            action: 'attendance.import.undone',
            entityType: 'section',
            entityId: sectionId,
            metadata: { importId, fileName: entry.fileName, ...result },
          },
        })
        return result
      }, TRANSACTION_OPTIONS)
    })
  }

  /** Tells ledger verification which chained rows were removed on purpose. */
  private async noteRemovedRows(
    tx: Prisma.TransactionClient,
    importId: string,
    sectionId: string,
    records: ReadonlyArray<{ timestamp: Date; recordHash: string | null }>,
  ) {
    const chained = records.filter((record) => record.recordHash)
    if (chained.length === 0) return
    const anchors = await tx.auditLog.findMany({ where: { action: 'ledger.anchored' }, select: { metadata: true } })
    const anchored = new Set(
      anchors.map((anchor) => (anchor.metadata as { lastRecordHash?: string } | null)?.lastRecordHash),
    )
    const dates: Record<string, { count: number; anchoredHashes: string[] }> = {}
    for (const record of chained) {
      const day = (dates[ledgerDateOf(record.timestamp)] ??= { count: 0, anchoredHashes: [] })
      day.count += 1
      if (anchored.has(record.recordHash as string)) day.anchoredHashes.push(record.recordHash as string)
    }
    await tx.auditLog.create({
      data: {
        actorId: 'system',
        actorRole: 'system',
        action: LEDGER_RECORDS_REMOVED_ACTION,
        entityType: 'ledger',
        entityId: importId,
        metadata: {
          reason: 'attendance_import_undone',
          sectionId,
          dates,
          removedHashes: chained.map((record) => record.recordHash as string),
        },
      },
    })
  }

  private async loadContext(db: Db, sectionId: string): Promise<PreviewContext> {
    const [enrollments, sessions, records, editWindow] = await Promise.all([
      db.enrollment.findMany({
        where: { sectionId },
        select: { student: { select: { id: true, fullName: true, studentId: true, email: true } } },
      }),
      db.session.findMany({
        where: { sectionId },
        select: {
          id: true,
          date: true,
          startTime: true,
          endTime: true,
          isActive: true,
          endedAt: true,
          autoEndAt: true,
          qrToken: true,
          startQrToken: true,
          endQrToken: true,
        },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      }),
      db.attendanceRecord.findMany({
        where: { sectionId },
        select: {
          id: true,
          sessionId: true,
          studentId: true,
          status: true,
          manuallySet: true,
          importId: true,
          excuseStatus: true,
          disputeReason: true,
          checkInTime: true,
          checkInToken: true,
          checkOutToken: true,
          tokenSnapshot: true,
          acceptedScanAttemptId: true,
        },
      }),
      db.institutionSetting.findUnique({ where: { key: ATTENDANCE_EDIT_WINDOW_SETTING }, select: { value: true } }),
    ])
    const now = new Date()
    return {
      today: formatCampusDate(now),
      nowTime: campusClock.format(now),
      now,
      editWindowHours: attendanceEditWindowHours(editWindow?.value),
      roster: enrollments.map(({ student }) => ({
        studentId: student.id,
        fullName: student.fullName,
        studentNumber: student.studentId,
        email: student.email,
      })),
      sessions: sessions.map(({ qrToken, startQrToken, endQrToken, ...session }) => ({
        ...session,
        // A class holding a token that was never closed counts as still running.
        autoEndAt: session.autoEndAt ?? (qrToken || startQrToken || endQrToken ? now : null),
      })),
      records,
    }
  }

  private changed() {
    return new ConflictException({
      message: 'Attendance changed after your preview. Nothing was saved. Check the preview again.',
      code: 'import_changed',
    })
  }

  private async withSectionLock<T>(sectionId: string, work: () => Promise<T>): Promise<T> {
    const key = `attendance-import:section:${sectionId}`
    const token = await this.redis.acquireLock(key, LOCK_TTL_SECONDS)
    if (!token) throw new ConflictException('Another import for this section is being saved. Try again in a moment.')
    try {
      return await work()
    } finally {
      await this.redis.releaseLock(key, token).catch((error: unknown) => {
        this.logger.warn(`Could not release ${key}: ${error instanceof Error ? error.message : String(error)}`)
      })
    }
  }
}
