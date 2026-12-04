import { createHash } from 'node:crypto'
import {
  ATTENDANCE_IMPORT_LIMITS as LIMITS,
  ATTENDANCE_IMPORT_UNCLEAR,
  attendanceImportRowKey,
  attendanceImportSymbol,
  isAttendanceRecorded,
  sessionTimeIssue,
  type AttendanceImportCellResult,
  type AttendanceImportMark,
  type AttendanceImportMeetingResult,
  type AttendanceImportPlan,
  type AttendanceImportPlanTable,
  type AttendanceImportPreview,
  type AttendanceImportProblem,
  type AttendanceImportRowResult,
  type AttendanceImportSlot,
  type AttendanceImportSummary,
} from '@polycheck/shared'
import { extractStudentNumber, matchRow, withoutStudentNumber, type RosterEntry, type RowIdentity } from './matching'

/**
 * Works out exactly what saving a plan would do. It is run for the preview and again inside the save
 * transaction, so what the teacher approved is what gets written. Pure.
 */

export interface PreviewSession {
  id: string
  date: string
  startTime: string
  endTime: string
  isActive: boolean
  endedAt: Date | null
  /** Set while an online class still has an open checkpoint window. */
  autoEndAt: Date | null
}

export interface PreviewRecord {
  id: string
  sessionId: string
  studentId: string
  status: string
  manuallySet: boolean
  importId: string | null
  excuseStatus: string | null
  disputeReason: string | null
  checkInTime: Date | null
  checkInToken: string | null
  checkOutToken: string | null
  tokenSnapshot: string | null
  acceptedScanAttemptId: string | null
}

export interface PreviewContext {
  /** Campus calendar day and clock time. */
  today: string
  nowTime: string
  roster: RosterEntry[]
  sessions: PreviewSession[]
  records: PreviewRecord[]
  /**
   * The super admin's window for hand edits after a class (`attendance_edit_window_hours`). Past it a class is
   * recorded: the import may still fill students who never checked in, but changes no other mark.
   */
  editWindowHours?: number
  now?: Date
}

/** The save step needs more than the screens do. */
export interface PreviewMeeting extends AttendanceImportMeetingResult {
  neverStarted?: boolean
  /** Past the hand-edit window: only students who never checked in may be filled. */
  recorded?: boolean
}

export interface PreviewWork extends AttendanceImportPreview {
  meetings: PreviewMeeting[]
}

const OLDEST_DAYS = 400
/** Keys come from the sheet, so inherited names such as "CONSTRUCTOR" must not count. */
const own = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key)

function realDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

const neverStarted = (session: PreviewSession) => !session.isActive && !session.endedAt && !session.autoEndAt

interface ResolvedColumn {
  tableId: string
  column: number
  meetings: Array<PreviewMeeting | null>
}

class Problems {
  readonly list: AttendanceImportProblem[] = []
  private readonly seen = new Set<string>()

  add(problem: AttendanceImportProblem, once?: string) {
    if (once) {
      if (this.seen.has(once)) return
      this.seen.add(once)
    }
    // A badly read page can raise thousands; the first few hundred are enough to act on.
    if (this.list.length < 300) this.list.push(problem)
  }
}

function resolveMeeting(
  slot: AttendanceImportSlot,
  context: PreviewContext,
  slotsOnDate: number,
): { meeting: PreviewMeeting } | { problem: Pick<AttendanceImportProblem, 'code' | 'message'> } {
  const { date } = slot
  if (!realDate(date)) {
    return { problem: { code: 'invalid_date', message: 'Give every attendance column the date of its class.' } }
  }
  if (date > context.today) {
    return { problem: { code: 'future_date', message: `${date} has not happened yet.` } }
  }
  if (daysBetween(date, context.today) > OLDEST_DAYS) {
    return { problem: { code: 'invalid_date', message: `${date} is more than a year ago. Check the year.` } }
  }

  const onDate = context.sessions.filter((session) => session.date === date)
  let session: PreviewSession | undefined
  if (slot.sessionId) {
    session = onDate.find((entry) => entry.id === slot.sessionId)
    if (!session) {
      return { problem: { code: 'choose_session', message: `Choose the class for ${date} again.` } }
    }
  } else {
    session = onDate.find((entry) => entry.startTime === slot.startTime && entry.endTime === slot.endTime)
    // One class that day and one column for it: they are the same meeting, whatever time was typed.
    if (!session && onDate.length === 1 && slotsOnDate === 1) session = onDate[0]
  }

  if (!session) {
    const timeIssue = sessionTimeIssue(slot.startTime, slot.endTime)
    if (timeIssue) return { problem: { code: 'invalid_time', message: `${date}: ${timeIssue}` } }
    if (onDate.length > 1) {
      return {
        problem: { code: 'choose_session', message: `${date} has more than one class. Choose which one.` },
      }
    }
    const key = `new:${date}:${slot.startTime}:${slot.endTime}`
    const base = { key, date, startTime: slot.startTime, endTime: slot.endTime }
    if (date === context.today && slot.startTime > context.nowTime) {
      return { meeting: { ...base, action: 'blocked', reason: 'This class has not happened yet.' } }
    }
    return { meeting: { ...base, action: 'create' } }
  }

  const base = {
    key: session.id,
    sessionId: session.id,
    date,
    startTime: session.startTime,
    endTime: session.endTime,
  }
  if (session.isActive || (session.autoEndAt && !session.endedAt)) {
    return {
      meeting: { ...base, action: 'blocked', reason: 'This class is still running. End it, then import.' },
    }
  }
  if (neverStarted(session) && date === context.today && session.startTime > context.nowTime) {
    return { meeting: { ...base, action: 'blocked', reason: 'This class has not happened yet.' } }
  }
  const recorded =
    context.editWindowHours !== undefined &&
    isAttendanceRecorded(session, context.editWindowHours, context.now ?? new Date())
  return {
    meeting: { ...base, action: 'existing', neverStarted: neverStarted(session), ...(recorded ? { recorded } : {}) },
  }
}

function identityOf(table: AttendanceImportPlanTable, row: string[]): RowIdentity {
  const { layout } = table
  const at = (column: number | undefined) => (column === undefined ? '' : (row[column] ?? '').trim())
  const parts = layout.nameColumns.map(at).filter(Boolean)
  // Split columns arrive as last, first, middle.
  const joined = parts.length > 1 ? `${parts[0]}, ${parts.slice(1).join(' ')}` : (parts[0] ?? '')
  const rawNumber = at(layout.studentNumberColumn)
  return {
    studentNumber: extractStudentNumber(rawNumber) || rawNumber || extractStudentNumber(joined),
    name: withoutStudentNumber(joined),
    email: at(layout.emailColumn),
  }
}

/** Whether a record is only the system's "absent" for someone who never checked in. */
function isNoCheckIn(record: PreviewRecord): boolean {
  return (
    record.status === 'absent' &&
    !record.manuallySet &&
    !record.importId &&
    !record.checkInTime &&
    !record.checkInToken &&
    !record.checkOutToken &&
    !record.tokenSnapshot &&
    !record.acceptedScanAttemptId &&
    !record.disputeReason &&
    !record.excuseStatus
  )
}

type CountedMark = Exclude<AttendanceImportMark, 'skip'>

function actionFor(
  mark: CountedMark,
  record: PreviewRecord | undefined,
  recorded = false,
): Pick<AttendanceImportCellResult, 'action' | 'currentStatus' | 'noCheckIn' | 'reason'> {
  if (!record) return { action: 'create' }
  const currentStatus = record.status
  if (currentStatus === mark) return { action: 'same', currentStatus }
  if (currentStatus === 'disputed' || currentStatus === 'excused' || record.excuseStatus === 'pending') {
    const reason =
      currentStatus === 'disputed'
        ? 'Under dispute. Settle it in Disputes.'
        : record.excuseStatus === 'pending'
          ? 'An excuse is waiting for your decision.'
          : 'Already excused.'
    return { action: 'locked', currentStatus, reason }
  }
  if (currentStatus === 'pending') return { action: 'fill', currentStatus }
  const noCheckIn = isNoCheckIn(record)
  if (recorded && !noCheckIn) {
    return {
      action: 'locked',
      currentStatus,
      reason: 'Attendance for this class is already recorded. The student can file a dispute.',
    }
  }
  return { action: 'conflict', currentStatus, noCheckIn }
}

export function buildPreview(plan: AttendanceImportPlan, context: PreviewContext): PreviewWork {
  const problems = new Problems()
  const warnings = new Set<string>()
  const meetings = new Map<string, PreviewMeeting>()
  const columnsByTable = new Map<string, ResolvedColumn[]>()

  // 1. Columns become class meetings.
  const slotsPerDate = new Map<string, Set<string>>()
  for (const table of plan.tables) {
    for (const { slots } of table.layout.meetingColumns) {
      for (const slot of slots) {
        const set = slotsPerDate.get(slot.date) ?? new Set<string>()
        set.add(`${slot.startTime}-${slot.endTime}-${slot.sessionId ?? ''}`)
        slotsPerDate.set(slot.date, set)
      }
    }
  }

  const identified = plan.tables.filter((table) => {
    const { layout } = table
    return layout.studentNumberColumn !== undefined || layout.emailColumn !== undefined || layout.nameColumns.length > 0
  })
  for (const table of plan.tables) {
    if (!identified.includes(table)) {
      problems.add({
        code: 'no_identity_column',
        tableId: table.id,
        message: `${table.label}: choose the column with the student number, name or school email.`,
      })
    }
    if (table.layout.meetingColumns.length === 0) {
      problems.add({
        code: 'no_meeting_columns',
        tableId: table.id,
        message: `${table.label}: choose at least one attendance column, or leave this sheet or page out.`,
      })
    }
    const claimed = new Set<string>()
    const resolved: ResolvedColumn[] = table.layout.meetingColumns.map(({ column, slots }) => ({
      tableId: table.id,
      column,
      meetings: slots.map((slot) => {
        const outcome = resolveMeeting(slot, context, slotsPerDate.get(slot.date)?.size ?? 1)
        if ('problem' in outcome) {
          const choices =
            outcome.problem.code === 'choose_session'
              ? context.sessions.filter((session) => session.date === slot.date)
              : []
          problems.add({ ...outcome.problem, tableId: table.id, column })
          if (choices.length > 0) {
            const key = `choose:${slot.date}`
            meetings.set(key, {
              key,
              date: slot.date,
              startTime: slot.startTime,
              endTime: slot.endTime,
              action: 'blocked',
              reason: outcome.problem.message,
              choices: choices.map((session) => ({
                sessionId: session.id,
                startTime: session.startTime,
                endTime: session.endTime,
              })),
            })
          }
          return null
        }
        const meeting = outcome.meeting
        if (claimed.has(meeting.key)) {
          problems.add({
            code: 'duplicate_meeting',
            tableId: table.id,
            column,
            message: `${table.label}: two columns are set to the class on ${meeting.date}.`,
          })
          return null
        }
        claimed.add(meeting.key)
        const known = meetings.get(meeting.key)
        if (known) return known
        meetings.set(meeting.key, meeting)
        return meeting
      }),
    }))
    columnsByTable.set(table.id, resolved)
  }
  if (meetings.size > LIMITS.meetings) {
    problems.add({
      code: 'too_large',
      message: `One import can cover at most ${LIMITS.meetings} class meetings. Import fewer weeks at a time.`,
    })
  }

  // 2. Rows become students.
  const rosterById = new Map(context.roster.map((student) => [student.studentId, student]))
  const publicRef = ({ studentId, fullName, studentNumber }: RosterEntry) => ({ studentId, fullName, studentNumber })
  const rows: AttendanceImportRowResult[] = []
  const marksByStudentMeeting = new Map<string, { mark: CountedMark; meetingKey: string; studentId: string }>()
  const mentioned = new Set<string>()
  let skippedRows = 0

  for (const table of identified) {
    const columns = columnsByTable.get(table.id) ?? []
    const seenInTable = new Map<string, number>()
    for (let rowIndex = table.layout.headerRow + 1; rowIndex < table.rows.length; rowIndex += 1) {
      const row = table.rows[rowIndex]
      const identity = identityOf(table, row)
      const written = columns.some(({ column }) => {
        const raw = (row[column] ?? '').trim()
        return raw !== '' && plan.symbols[attendanceImportSymbol(raw)] !== 'skip'
      })
      const hasIdentity = Boolean(identity.studentNumber || identity.name || identity.email)
      if (!hasIdentity && !written) continue

      const key = attendanceImportRowKey(table.id, rowIndex)
      const choice = plan.studentChoices[key]
      const match = matchRow(identity, context.roster)
      const base = {
        key,
        tableId: table.id,
        rowIndex,
        fileStudentNumber: identity.studentNumber,
        fileName: identity.name,
        fileEmail: identity.email,
        candidates: match.candidates.map(publicRef),
      }

      let result: AttendanceImportRowResult
      if (choice === 'skip') {
        result = { ...base, status: 'skipped' }
      } else if (choice && rosterById.has(choice)) {
        result = { ...base, status: 'matched', matchedBy: 'teacher', student: publicRef(rosterById.get(choice)!) }
      } else {
        // Footers such as "Prepared by" name nobody and carry no marks.
        if (!written && match.status !== 'matched') continue
        result = {
          ...base,
          status: match.status,
          ...(match.matchedBy ? { matchedBy: match.matchedBy } : {}),
          ...(match.student ? { student: publicRef(match.student) } : {}),
        }
      }
      rows.push(result)

      if (result.status === 'skipped') {
        skippedRows += 1
        if (match.student) mentioned.add(match.student.studentId)
        continue
      }
      const unclearIdentity = [identity.studentNumber, identity.name, identity.email].some((value) =>
        value.includes(ATTENDANCE_IMPORT_UNCLEAR),
      )
      if (unclearIdentity && result.matchedBy !== 'teacher') {
        problems.add({
          code: 'unclear_cell',
          tableId: table.id,
          rowIndex,
          message: `${table.label}, row ${rowIndex + 1}: the student's number or name is unclear. Fix it or pick the student.`,
        })
      }

      const student = result.status === 'matched' ? result.student : undefined
      if (!student && written) {
        problems.add({
          code: 'row_needs_student',
          tableId: table.id,
          rowIndex,
          message:
            match.note ??
            `${table.label}, row ${rowIndex + 1} (${identity.name || identity.studentNumber || identity.email || 'no name'}): ${
              result.status === 'confirm'
                ? 'confirm the student.'
                : result.status === 'ambiguous'
                  ? 'more than one student has this name. Pick one.'
                  : 'no enrolled student matches. Pick one or skip the row.'
            }`,
        })
      }
      if (student) {
        mentioned.add(student.studentId)
        const earlier = seenInTable.get(student.studentId)
        if (earlier !== undefined) {
          warnings.add(
            `${table.label}: rows ${earlier + 1} and ${rowIndex + 1} are both ${student.fullName}. Check that no row was repeated.`,
          )
        }
        seenInTable.set(student.studentId, rowIndex)
      }

      // 3. Cells become marks.
      const counts: Record<string, number> = {}
      let countable = true
      for (const { column, meetings: slots } of columns) {
        const raw = (row[column] ?? '').trim()
        if (!raw) continue
        if (raw.includes(ATTENDANCE_IMPORT_UNCLEAR)) {
          countable = false
          problems.add({
            code: 'unclear_cell',
            tableId: table.id,
            rowIndex,
            column,
            message: `${table.label}, row ${rowIndex + 1}: a mark is unclear. Type what the sheet shows, or clear the cell to skip it.`,
          })
          continue
        }
        const parts = slots.length > 1 ? raw.split('/').map((part) => part.trim()) : [raw]
        if (parts.length !== slots.length) {
          if (plan.symbols[attendanceImportSymbol(raw)] === 'skip') continue
          countable = false
          problems.add({
            code: 'cell_split_mismatch',
            tableId: table.id,
            rowIndex,
            column,
            message: `${table.label}, row ${rowIndex + 1}: "${raw}" should hold ${slots.length} marks separated by "/".`,
          })
          continue
        }
        parts.forEach((part, index) => {
          const symbol = attendanceImportSymbol(part)
          if (!symbol) return
          const mark = own(plan.symbols, symbol) ? plan.symbols[symbol] : undefined
          if (!mark) {
            countable = false
            problems.add(
              { code: 'unmapped_symbol', tableId: table.id, message: `Choose what "${symbol}" means.` },
              `symbol:${symbol}`,
            )
            return
          }
          if (mark === 'skip') return
          counts[mark] = (counts[mark] ?? 0) + 1
          const meeting = slots[index]
          if (!meeting || !student) return
          const cellKey = `${student.studentId}|${meeting.key}`
          const existing = marksByStudentMeeting.get(cellKey)
          if (existing && existing.mark !== mark) {
            problems.add(
              {
                code: 'conflicting_rows',
                tableId: table.id,
                rowIndex,
                message: `The file gives ${student.fullName} two different marks for ${meeting.date}. Skip or fix one row.`,
              },
              `conflict:${cellKey}`,
            )
            return
          }
          marksByStudentMeeting.set(cellKey, { mark, meetingKey: meeting.key, studentId: student.studentId })
        })
      }

      // The sheet's own totals catch a row read wrongly.
      if (countable) {
        for (const total of table.layout.totalColumns) {
          const stated = (row[total.column] ?? '').trim()
          if (!/^\d{1,3}$/.test(stated)) continue
          const counted = counts[total.mark] ?? 0
          if (Number(stated) !== counted) {
            warnings.add(
              `${table.label}, row ${rowIndex + 1}: the sheet's total says ${stated} ${total.mark}, but the chosen columns hold ${counted}.`,
            )
          }
        }
      }
    }
  }

  // 4. Marks are compared with what the system already holds.
  const records = new Map(context.records.map((record) => [`${record.studentId}|${record.sessionId}`, record]))
  const cells: AttendanceImportCellResult[] = []
  const summary: AttendanceImportSummary = {
    newClasses: 0,
    create: 0,
    fill: 0,
    update: 0,
    same: 0,
    keptConflicts: 0,
    openConflicts: 0,
    noCheckInConflicts: 0,
    locked: 0,
    blocked: 0,
    skippedRows,
  }

  for (const [key, entry] of marksByStudentMeeting) {
    const meeting = meetings.get(entry.meetingKey)!
    let outcome: Pick<AttendanceImportCellResult, 'action' | 'currentStatus' | 'noCheckIn' | 'reason'>
    if (meeting.action === 'blocked') {
      outcome = { action: 'blocked', reason: meeting.reason }
    } else {
      outcome = actionFor(
        entry.mark,
        meeting.sessionId ? records.get(`${entry.studentId}|${meeting.sessionId}`) : undefined,
        meeting.recorded === true,
      )
    }
    if (outcome.action === 'conflict') {
      if (outcome.noCheckIn) summary.noCheckInConflicts += 1
      const choice = own(plan.conflictChoices, key)
        ? plan.conflictChoices[key]
        : plan.useFileForNoCheckIn && outcome.noCheckIn
          ? 'use_file'
          : undefined
      if (choice === 'use_file') outcome = { ...outcome, action: 'update' }
      else {
        summary.keptConflicts += 1
        if (!choice) summary.openConflicts += 1
      }
    }
    if (outcome.action === 'create') summary.create += 1
    else if (outcome.action === 'fill') summary.fill += 1
    else if (outcome.action === 'update') summary.update += 1
    else if (outcome.action === 'same') summary.same += 1
    else if (outcome.action === 'locked') summary.locked += 1
    else if (outcome.action === 'blocked') summary.blocked += 1
    cells.push({ key, studentId: entry.studentId, meetingKey: entry.meetingKey, mark: entry.mark, ...outcome })
  }
  if (cells.length > LIMITS.marks) {
    problems.add({
      code: 'too_large',
      message: `One import can hold at most ${LIMITS.marks} marks. Import fewer weeks.`,
    })
  }

  const written = new Set(
    cells.filter((cell) => ['create', 'fill', 'update'].includes(cell.action)).map((cell) => cell.meetingKey),
  )
  summary.newClasses = [...meetings.values()].filter(
    (meeting) => meeting.action === 'create' && written.has(meeting.key),
  ).length

  if (plan.source === 'scan') {
    for (const table of plan.tables) {
      if (!plan.reviewedTableIds.includes(table.id)) {
        problems.add({
          code: 'table_not_reviewed',
          tableId: table.id,
          message: `${table.label}: compare it with the image, then tick that you checked it.`,
        })
      }
    }
  }
  if (summary.create + summary.fill + summary.update === 0 && problems.list.length === 0) {
    problems.add({ code: 'nothing_to_save', message: 'There is nothing new to record from this file.' })
  }

  const orderedMeetings = [...meetings.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime),
  )
  const byName = (a: { fullName: string }, b: { fullName: string }) => a.fullName.localeCompare(b.fullName)

  return {
    rows,
    meetings: orderedMeetings,
    cells,
    problems: problems.list,
    warnings: [...warnings].slice(0, 100),
    summary,
    roster: context.roster.map(publicRef).sort(byName),
    notInFile: context.roster
      .filter((student) => !mentioned.has(student.studentId))
      .map(publicRef)
      .sort(byName),
    canSave: problems.list.length === 0,
    checksum: previewChecksum(plan, orderedMeetings, cells),
  }
}

/** Sorted keys, so the same content always gives the same text. */
function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
    .join(',')}}`
}

/** Covers both what the teacher sent and what it would do to today's records. */
export function previewChecksum(
  plan: AttendanceImportPlan,
  meetings: PreviewMeeting[],
  cells: AttendanceImportCellResult[],
): string {
  const effect = {
    meetings: meetings.map(({ key, action }) => `${key}=${action}`).sort(),
    cells: cells
      .map(({ key, mark, action, currentStatus }) => `${key}=${mark}:${action}:${currentStatus ?? ''}`)
      .sort(),
  }
  return createHash('sha256').update(stable({ plan, effect })).digest('hex')
}
