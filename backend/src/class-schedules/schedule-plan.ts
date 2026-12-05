/**
 * The rules for an uploaded or hand-typed class schedule, with no database access: the service
 * loads what exists and this decides, row by row, what saving would do and what is blocked.
 * The same function runs for the preview and again inside the saving transaction.
 */
import { createHash } from 'node:crypto'
import {
  CLASS_SCHEDULE_MAX_MEETINGS,
  SESSION_ROOM_MAX_LENGTH,
  formatTimeRange,
  parseScheduleDay,
  parseTerm,
  sessionTimeIssue,
  splitCourseSection,
} from '@polycheck/shared'
import type {
  SchedulePreview,
  SchedulePreviewRequest,
  SchedulePreviewRow,
  ScheduleMeeting,
  ScheduleRowInput,
  Term,
} from '@polycheck/shared'
import { catalogText } from '../common/catalog'

export const SUBJECT_CODE_MAX = 30
export const SUBJECT_TITLE_MAX = 200
export const SECTION_LABEL_MAX = 30

export interface ExistingSubject {
  id: string
  code: string
  name: string
  approved: boolean
}

export interface ExistingClass {
  id: string
  subjectId: string
  subjectCode: string
  subjectName: string
  section: string
  course: string | null
  semester: string
  teacherId: string
  teacherName: string
  meetings: ScheduleMeeting[]
  /** Meetings held or scheduled, or attendance on record. */
  hasHistory: boolean
}

export interface RoomRef {
  id: string
  code: string
}

export interface PlanContext {
  professor: { id: string; fullName: string; email?: string | null }
  /** Active subjects in the catalog. */
  subjects: ExistingSubject[]
  /** Every class of the term, whoever teaches it. */
  classes: ExistingClass[]
  /** Active rooms in the room list. */
  rooms: RoomRef[]
}

export interface PlannedClass {
  row: SchedulePreviewRow
  subjectId: string | null
  /** The catalog room for each meeting, in order. */
  roomIds: Array<string | null>
  /** The existing class this row updates or matches. */
  existing: ExistingClass | null
}

export interface SchedulePlan {
  preview: SchedulePreview
  planned: PlannedClass[]
  term: Term | null
}

const key = (value: string) => catalogText(value).toLowerCase()
const roomKey = (value: string) => key(value)
const DAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const byWhen = (a: ScheduleMeeting, b: ScheduleMeeting) =>
  DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || a.startTime.localeCompare(b.startTime)

export function describeMeetings(meetings: ScheduleMeeting[]): string {
  if (meetings.length === 0) return 'No meeting times'
  return [...meetings]
    .sort(byWhen)
    .map((m) => `${m.day} ${formatTimeRange(m.startTime, m.endTime)}${m.room ? `, ${m.room}` : ''}`)
    .join(' and ')
}

const sameMeetings = (a: ScheduleMeeting[], b: ScheduleMeeting[]) => {
  const flat = (list: ScheduleMeeting[]) =>
    JSON.stringify([...list].sort(byWhen).map((m) => [m.day, m.startTime, m.endTime, roomKey(m.room)]))
  return flat(a) === flat(b)
}

/** Half-open: a class ending at 10:00 does not clash with one starting at 10:00. */
const overlaps = (a: ScheduleMeeting, b: ScheduleMeeting) =>
  a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime

const classLabel = (item: { subjectCode: string; course: string | null; section: string }) =>
  `${item.subjectCode} ${[item.course, item.section].filter(Boolean).join(' ')}`

/** The words of a person's name, without titles, for comparing `LAST, FIRST` with a full name. */
function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/\b(prof|professor|dr|engr|mr|mrs|ms|sir|maam|inst)\b\.?/g, ' ')
    .split(/[^\p{L}]+/u)
    .filter((word) => word.length > 1)
}

export function looksLikeSameName(fileName: string, accountName: string): boolean {
  const [shorter, longer] = [nameWords(fileName), nameWords(accountName)].sort((a, b) => a.length - b.length)
  return shorter.length > 0 && shorter.every((word) => longer.includes(word))
}

export function readTerm(request: Pick<SchedulePreviewRequest, 'term'>): Term | null {
  const { semester, schoolYear } = request.term
  const term = parseTerm(`${semester} AY ${schoolYear}`)
  return term && !term.key.startsWith('other:') ? term : null
}

const MEETING_NAMES = [
  'First meeting',
  'Second meeting',
  'Third meeting',
  'Fourth meeting',
  'Fifth meeting',
  'Sixth meeting',
  'Seventh meeting',
]

function readMeetings(input: ScheduleRowInput, rooms: Map<string, RoomRef>) {
  const problems: string[] = []
  const meetings: ScheduleMeeting[] = []
  const roomIds: Array<string | null> = []
  if (input.meetings.length === 0) problems.push('Add the day and time of the first meeting.')
  if (input.meetings.length > CLASS_SCHEDULE_MAX_MEETINGS) {
    problems.push(`A class can list at most ${CLASS_SCHEDULE_MAX_MEETINGS} weekly meetings.`)
  }
  input.meetings.slice(0, CLASS_SCHEDULE_MAX_MEETINGS).forEach((meeting, index) => {
    const which = MEETING_NAMES[index] ?? `Meeting ${index + 1}`
    const day = parseScheduleDay(meeting.day)
    if (!meeting.day || !meeting.startTime || !meeting.endTime) {
      problems.push(`${which}: fill in the day, start time and end time.`)
      return
    }
    if (!day) problems.push(`${which}: “${meeting.day}” is not a day.`)
    const timeProblem = sessionTimeIssue(meeting.startTime, meeting.endTime)
    if (timeProblem) problems.push(`${which}: ${timeProblem}`)
    const typedRoom = catalogText(meeting.room ?? '')
    if (typedRoom.length > SESSION_ROOM_MAX_LENGTH) problems.push(`${which}: the room name is too long.`)
    if (!day || timeProblem) return
    // A room on the room list is linked and written as the list writes it; other text is kept.
    const listed = typedRoom ? rooms.get(roomKey(typedRoom)) : undefined
    meetings.push({ day, startTime: meeting.startTime, endTime: meeting.endTime, room: listed?.code ?? typedRoom })
    roomIds.push(listed?.id ?? null)
  })
  for (let first = 0; first < meetings.length; first += 1) {
    for (let second = first + 1; second < meetings.length; second += 1) {
      if (!overlaps(meetings[first], meetings[second])) continue
      problems.push(
        meetings.length === 2
          ? 'The two meetings overlap each other.'
          : `${MEETING_NAMES[first]} and ${MEETING_NAMES[second].toLowerCase()} overlap each other.`,
      )
    }
  }
  return { problems, meetings, roomIds }
}

interface PlanOptions {
  /** A hand edit of one class: that class is the one being changed, whatever the row says. */
  editing?: ExistingClass
  /** Whether classes the rows do not mention are reported as missing. Uploads only. */
  reportMissing?: boolean
}

export function planSchedule(
  request: SchedulePreviewRequest,
  context: PlanContext,
  options: PlanOptions = {},
): SchedulePlan {
  const problems: string[] = []
  const warnings: string[] = []
  const term = readTerm(request)
  if (!term) problems.push('Pick the semester and school year from the lists in the file.')

  const email = request.fileProfessorEmail?.trim()
  if (email && email.toLowerCase() !== (context.professor.email ?? '').toLowerCase()) {
    problems.push(
      `The file gives the email ${email}, which is not ${context.professor.fullName}’s. Check you chose the right professor and file.`,
    )
  }
  const fileName = request.fileProfessorName?.trim()
  if (fileName && !looksLikeSameName(fileName, context.professor.fullName)) {
    warnings.push(`The file names “${fileName}”, but you chose ${context.professor.fullName}.`)
  }

  const subjects = new Map(context.subjects.map((subject) => [key(subject.code), subject]))
  const rooms = new Map(context.rooms.map((room) => [roomKey(room.code), room]))
  const claimed = new Set<string>()
  const newTitles = new Map<string, string>()

  const planned: PlannedClass[] = request.rows.map((input) => {
    const rowProblems: string[] = []
    const rowWarnings: string[] = []
    const code = catalogText(input.subjectCode)
    const title = catalogText(input.subjectTitle)
    if (!code) rowProblems.push('Add the subject code.')
    if (code.length > SUBJECT_CODE_MAX)
      rowProblems.push(`The subject code is longer than ${SUBJECT_CODE_MAX} characters.`)

    const known = code ? subjects.get(key(code)) : undefined
    const editing = options.editing
    if (editing && known?.id !== editing.subjectId) {
      rowProblems.push('The subject of a class cannot be changed. Remove the class and add it again.')
    }
    if (!known && code) {
      if (!title) rowProblems.push('Add the subject title. This subject is not in the catalog yet.')
      if (title.length > SUBJECT_TITLE_MAX) rowProblems.push('The subject title is too long.')
      const earlier = newTitles.get(key(code))
      if (earlier !== undefined && title && key(earlier) !== key(title)) {
        rowProblems.push(`The new subject ${code} has two different titles in this file.`)
      } else if (title) {
        newTitles.set(key(code), title)
      }
    }
    if (known && title && key(title) !== key(known.name)) {
      rowWarnings.push(`The catalog calls ${known.code} “${known.name}”. The catalog title is kept.`)
    }
    if (known && !known.approved) rowWarnings.push('This subject is waiting for approval. Saving approves it.')

    const split = splitCourseSection(input.courseSection)
    if (!split) {
      rowProblems.push(
        input.courseSection.trim()
          ? `“${input.courseSection.trim()}” is not a campus course and section. Write it as BSIT-SM 4-1 or Section 1 · BSIT.`
          : 'Add the course and section, such as BSIT-SM 4-1.',
      )
    } else if (split.section.length > SECTION_LABEL_MAX) {
      rowProblems.push('The section name is too long.')
    }

    const read = readMeetings(input, rooms)
    rowProblems.push(...read.problems)

    // The class this row is about: one subject, course and section in one term.
    let existing: ExistingClass | null = editing ?? null
    if (known && split && term) {
      const sameClass = context.classes.filter(
        (item) =>
          item.subjectId === known.id &&
          key(item.section) === key(split.section) &&
          // Older classes may have no course saved yet.
          (!item.course || key(item.course) === key(split.course)) &&
          parseTerm(item.semester)?.key === term.key &&
          item.id !== editing?.id,
      )
      const taken = sameClass.find((item) => item.teacherId !== request.teacherId)
      const own = sameClass.find((item) => item.teacherId === request.teacherId && !claimed.has(item.id))
      if (taken) {
        rowProblems.push(
          `This class already belongs to ${taken.teacherName}. Moving a class to another professor is not supported yet.`,
        )
      } else if (own && editing) {
        rowProblems.push('This professor already has another class with this course and section.')
      } else if (own) {
        existing = own
        claimed.add(own.id)
      }
    }
    if (editing) claimed.add(editing.id)

    const changes: string[] = []
    if (existing && split && rowProblems.length === 0) {
      if (key(existing.course ?? '') !== key(split.course)) {
        changes.push(existing.course ? `Course: ${existing.course} → ${split.course}` : `Course set to ${split.course}`)
      }
      if (key(existing.section) !== key(split.section)) changes.push(`Section: ${existing.section} → ${split.section}`)
      if (editing?.hasHistory && changes.length > 0) {
        rowProblems.push('This class has meetings on record, so its course and section cannot be changed.')
      }
      if (!sameMeetings(existing.meetings, read.meetings)) {
        changes.push(`Schedule: ${describeMeetings(existing.meetings)} → ${describeMeetings(read.meetings)}`)
      }
    }

    const row: SchedulePreviewRow = {
      row: input.row,
      status: 'blocked',
      subjectCode: known?.code ?? code,
      subjectTitle: known?.name ?? title,
      newSubject: !known && Boolean(code),
      course: split?.course ?? '',
      section: split?.section ?? '',
      meetings: read.meetings,
      problems: rowProblems,
      warnings: rowWarnings,
      changes,
      ...(existing ? { sectionId: existing.id } : {}),
    }
    return { row, subjectId: known?.id ?? null, roomIds: read.roomIds, existing }
  })

  // The same class twice in one file blocks both rows.
  const listed = new Map<string, SchedulePreviewRow[]>()
  for (const { row } of planned) {
    if (!row.subjectCode || !row.section) continue
    const identity = `${key(row.subjectCode)}|${key(row.course)}|${key(row.section)}`
    listed.set(identity, [...(listed.get(identity) ?? []), row])
  }
  for (const rows of listed.values()) {
    if (rows.length < 2) continue
    for (const row of rows) {
      row.problems.push(
        `The same class is listed more than once (rows ${rows.map((item) => item.row).join(' and ')}). Put both meetings on one row.`,
      )
    }
  }

  for (const item of planned) {
    const { row, existing } = item
    row.status =
      row.problems.length > 0 ? 'blocked' : !existing ? 'added' : row.changes.length > 0 ? 'changed' : 'unchanged'
  }

  // Clashes only warn: the office may know something the file does not say.
  if (term) addClashWarnings(planned, context, request.teacherId, term)

  const mentioned = new Set(planned.flatMap((item) => (item.existing ? [item.existing.id] : [])))
  const missing =
    options.reportMissing && term
      ? context.classes
          .filter(
            (item) =>
              item.teacherId === request.teacherId &&
              parseTerm(item.semester)?.key === term.key &&
              !mentioned.has(item.id),
          )
          .map((item) => ({ sectionId: item.id, label: classLabel(item) }))
      : []

  const count = (status: SchedulePreviewRow['status']) => planned.filter((item) => item.row.status === status).length
  const counts = {
    added: count('added'),
    changed: count('changed'),
    unchanged: count('unchanged'),
    blocked: count('blocked'),
    newSubjects: new Set(
      planned
        .filter((item) => item.row.newSubject && item.row.status !== 'blocked')
        .map((item) => key(item.row.subjectCode)),
    ).size,
  }
  const rows = planned.map((item) => item.row)
  const checksum = createHash('sha256')
    .update(
      JSON.stringify({
        teacherId: request.teacherId,
        term: term?.key ?? null,
        problems,
        rows: planned.map((item) => [item.row, item.subjectId, item.roomIds]),
        missing,
      }),
    )
    .digest('hex')

  return {
    term,
    planned,
    preview: {
      professor: {
        id: context.professor.id,
        fullName: context.professor.fullName,
        ...(context.professor.email ? { email: context.professor.email } : {}),
      },
      term: term ?? { key: '', label: `${request.term.semester} ${request.term.schoolYear}`.trim() },
      problems,
      warnings,
      rows,
      missing,
      counts,
      canSave: problems.length === 0 && counts.blocked === 0 && counts.added + counts.changed > 0,
      checksum,
    },
  }
}

function addClashWarnings(planned: PlannedClass[], context: PlanContext, teacherId: string, term: Term) {
  const replaced = new Set(planned.flatMap((item) => (item.existing ? [item.existing.id] : [])))
  const others = context.classes.filter((item) => !replaced.has(item.id) && parseTerm(item.semester)?.key === term.key)
  const fromRows = planned
    .filter((item) => item.row.status !== 'blocked')
    .flatMap((item) =>
      item.row.meetings.map((meeting) => ({
        meeting,
        own: true,
        label: classLabel({ ...item.row, course: item.row.course }),
        row: item.row,
      })),
    )
  const everything = [
    ...fromRows,
    ...others.flatMap((item) =>
      item.meetings.map((meeting) => ({
        meeting,
        own: item.teacherId === teacherId,
        label: `${classLabel(item)}${item.teacherId === teacherId ? '' : ` (${item.teacherName})`}`,
        row: null,
      })),
    ),
  ]
  for (const current of fromRows) {
    for (const other of everything) {
      if (other.row === current.row || !overlaps(current.meeting, other.meeting)) continue
      const when = `${current.meeting.day} ${formatTimeRange(current.meeting.startTime, current.meeting.endTime)}`
      const sameRoom = current.meeting.room && roomKey(current.meeting.room) === roomKey(other.meeting.room)
      const messages = [
        ...(other.own ? [`The professor also has ${other.label} at that time (${when}).`] : []),
        ...(sameRoom ? [`${current.meeting.room} is also scheduled for ${other.label} (${when}).`] : []),
      ]
      for (const message of messages) {
        if (!current.row.warnings.includes(message)) current.row.warnings.push(message)
      }
    }
  }
}
