import type { MeetingReportProvider } from '@polycheck/shared'

/**
 * Reads the attendance file Google Meet or Microsoft Teams gives the organiser after a meeting. Pure.
 *
 * Teams: the current report (sections "1. Summary", "2. Participants", "3. In-Meeting Activities", usually tab
 * separated) and the older one ("Full Name / User Action / Timestamp"). Google Meet: the attendance sheet
 * (first name, last name, email, duration, time joined, time exited). Anything else with a name column and a
 * join column is read too. Times without a zone are campus time (UTC+8); a date written as 4/12 or 12/4 is read
 * the way that lands on the class's own date.
 */

export interface RawInterval {
  joinedAt: Date
  leftAt: Date | null
}

export interface RawPerson {
  displayName: string
  email: string | null
  role: string | null
  intervals: RawInterval[]
  /** The duration the platform reported, used when it gave no leave times. */
  durationSeconds: number | null
}

export interface ParsedMeeting {
  provider: MeetingReportProvider
  meetingTitle: string | null
  meetingStart: Date | null
  meetingEnd: Date | null
  people: RawPerson[]
}

export interface ParseContext {
  /** The class's campus date, `YYYY-MM-DD`. */
  classDate: string
  fileName?: string
}

export class MeetingFileError extends Error {}

const CAMPUS_OFFSET = '+08:00'
const MAX_LINES = 20_000

// ── Text to rows ──

function splitLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t') return line.split('\t').map(clean)
  const cells: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === delimiter) {
      cells.push(clean(cell))
      cell = ''
    } else cell += char
  }
  cells.push(clean(cell))
  return cells
}

const clean = (value: string) => value.replace(/^﻿/, '').replace(/^"|"$/g, '').trim()

function toRows(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').slice(0, MAX_LINES)
  const sample = lines.slice(0, 40).join('\n')
  const delimiter = sample.includes('\t') ? '\t' : sample.split(';').length > sample.split(',').length ? ';' : ','
  return lines.map((line) => splitLine(line, delimiter))
}

const key = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

// ── Times ──

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date.toISOString().slice(0, 10)
}

const dayDistance = (left: string, right: string) =>
  Math.abs(Date.parse(`${left}T00:00:00Z`) - Date.parse(`${right}T00:00:00Z`))

/** Reads a written date and time as an instant. Returns null when nothing in it looks like a time. */
export function parseWhen(raw: string, classDate: string): Date | null {
  const value = raw.trim()
  if (!value) return null
  if (/^\d{4}-\d{2}-\d{2}T/.test(value) && /(Z|[+-]\d{2}:?\d{2})$/.test(value)) {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  let date = classDate
  const iso = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value)
  const slashed = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(value)
  if (iso) {
    date = isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3])) ?? classDate
  } else if (slashed) {
    let year = Number(slashed[3])
    if (year < 100) year += 2000
    const a = Number(slashed[1])
    const b = Number(slashed[2])
    const choices = [isoDate(year, a, b), isoDate(year, b, a)].filter((choice): choice is string => choice !== null)
    if (choices.length === 0) return null
    date = choices.sort((left, right) => dayDistance(left, classDate) - dayDistance(right, classDate))[0]
  } else {
    const named = /([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/.exec(value)
    if (named) {
      const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(
        named[1].slice(0, 3).toLowerCase(),
      )
      if (month >= 0) date = isoDate(Number(named[3]), month + 1, Number(named[2])) ?? classDate
    }
  }
  const time = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp]\.?\s?[Mm]\.?)?/.exec(
    value.replace(/^\d{4}-\d{1,2}-\d{1,2}/, ''),
  )
  if (!time) return null
  let hours = Number(time[1])
  const meridiem = time[4]?.replace(/[\s.]/g, '').toLowerCase()
  if (meridiem === 'pm' && hours < 12) hours += 12
  if (meridiem === 'am' && hours === 12) hours = 0
  if (hours > 23) return null
  const pad = (number: number) => String(number).padStart(2, '0')
  const parsed = new Date(`${date}T${pad(hours)}:${time[2]}:${pad(Number(time[3] ?? 0))}${CAMPUS_OFFSET}`)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/** "1h 2m 3s", "62 min", "01:02:03", "1 hr 5 mins" in seconds; null when it is not a duration. */
export function parseDuration(raw: string): number | null {
  const value = raw.trim().toLowerCase()
  if (!value) return null
  const clock = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(value)
  if (clock) {
    return clock[3] !== undefined
      ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3])
      : Number(clock[1]) * 60 + Number(clock[2])
  }
  let seconds = 0
  let found = false
  for (const match of value.matchAll(
    /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\b/g,
  )) {
    found = true
    const amount = Number(match[1])
    const unit = match[2]
    seconds += unit.startsWith('h') ? amount * 3600 : unit.startsWith('m') ? amount * 60 : amount
  }
  if (found) return Math.round(seconds)
  return /^\d+$/.test(value) ? Number(value) * 60 : null
}

// ── Columns ──

const NAME = ['name', 'full name', 'participant', 'participant name', 'display name', 'attendee', 'attendee name']
const FIRST_NAME = ['first name', 'given name']
const LAST_NAME = ['last name', 'surname', 'family name']
const EMAIL = ['email', 'e mail', 'email address', 'participant id upn', 'upn', 'participant email']
const JOIN = ['first join', 'join time', 'time joined', 'joined', 'joined at', 'first seen', 'join', 'entered']
const LEAVE = [
  'last leave',
  'leave time',
  'time exited',
  'time left',
  'left',
  'left at',
  'last seen',
  'exited',
  'leave',
]
const DURATION = [
  'duration',
  'in meeting duration',
  'attendance duration',
  'time in call',
  'total duration',
  'time in meeting',
]
const ROLE = ['role']

function find(header: string[], names: string[]): number {
  const keys = header.map(key)
  for (const name of names) {
    const at = keys.indexOf(name)
    if (at >= 0) return at
  }
  return -1
}

interface Layout {
  name: number
  first: number
  last: number
  email: number
  join: number
  leave: number
  duration: number
  role: number
}

function layoutOf(header: string[]): Layout | null {
  const layout = {
    name: find(header, NAME),
    first: find(header, FIRST_NAME),
    last: find(header, LAST_NAME),
    email: find(header, EMAIL),
    join: find(header, JOIN),
    leave: find(header, LEAVE),
    duration: find(header, DURATION),
    role: find(header, ROLE),
  }
  const hasName = layout.name >= 0 || layout.first >= 0
  return hasName && (layout.join >= 0 || layout.duration >= 0) ? layout : null
}

/** People from a table under `header`, until a blank line or a new section. */
function readTable(rows: string[][], start: number, layout: Layout, context: ParseContext): RawPerson[] {
  const people: RawPerson[] = []
  for (let index = start; index < rows.length; index += 1) {
    const row = rows[index]
    if (row.every((cell) => !cell)) break
    if (/^\d+\.\s/.test(row[0] ?? '')) break
    const at = (column: number) => (column >= 0 ? (row[column] ?? '').trim() : '')
    const name = at(layout.name) || [at(layout.first), at(layout.last)].filter(Boolean).join(' ')
    if (!name) continue
    const joinedAt = layout.join >= 0 ? parseWhen(at(layout.join), context.classDate) : null
    const leftAt = layout.leave >= 0 ? parseWhen(at(layout.leave), context.classDate) : null
    people.push({
      displayName: name,
      email: at(layout.email).includes('@') ? at(layout.email).toLowerCase() : null,
      role: at(layout.role) || null,
      intervals: joinedAt ? [{ joinedAt, leftAt: leftAt && leftAt >= joinedAt ? leftAt : null }] : [],
      durationSeconds: layout.duration >= 0 ? parseDuration(at(layout.duration)) : null,
    })
  }
  return people
}

// ── Formats ──

function summaryValue(rows: string[][], names: string[]): string | null {
  for (const row of rows.slice(0, 40)) {
    if (row.length >= 2 && names.includes(key(row[0])) && row[1]) return row[1]
  }
  return null
}

/** Teams' older report: one line per join or leave. */
function readActionLog(rows: string[][], headerAt: number, context: ParseContext): RawPerson[] | null {
  const header = rows[headerAt]
  const name = find(header, ['full name', 'name'])
  const action = find(header, ['user action', 'action'])
  const stamp = find(header, ['timestamp', 'time'])
  if (name < 0 || action < 0 || stamp < 0) return null
  const people = new Map<string, RawPerson>()
  for (const row of rows.slice(headerAt + 1)) {
    const who = (row[name] ?? '').trim()
    const when = parseWhen(row[stamp] ?? '', context.classDate)
    if (!who || !when) continue
    const person = people.get(who) ?? {
      displayName: who,
      email: null,
      role: null,
      intervals: [],
      durationSeconds: null,
    }
    const verb = key(row[action] ?? '')
    if (verb.startsWith('join')) person.intervals.push({ joinedAt: when, leftAt: null })
    else if (verb.startsWith('left') || verb.startsWith('leave')) {
      const open = [...person.intervals].reverse().find((interval) => interval.leftAt === null)
      if (open && when >= open.joinedAt) open.leftAt = when
    }
    people.set(who, person)
  }
  return [...people.values()]
}

function guessProvider(text: string, headerKeys: string[], fileName = ''): MeetingReportProvider {
  const name = fileName.toLowerCase()
  if (
    headerKeys.some((header) =>
      ['participant id upn', 'in meeting duration', 'first join', 'user action'].includes(header),
    ) ||
    /in-meeting activities|teams\.microsoft\.com/i.test(text) ||
    name.includes('teams')
  ) {
    return 'microsoft_teams'
  }
  if (
    headerKeys.some((header) => ['time joined', 'time exited'].includes(header)) ||
    /meet\.google\.com/i.test(text) ||
    name.includes('meet')
  ) {
    return 'google_meet'
  }
  return 'other'
}

export function parseMeetingFile(text: string, context: ParseContext): ParsedMeeting {
  if (!text.trim()) throw new MeetingFileError('The file is empty.')
  const rows = toRows(text)
  const meetingTitle = summaryValue(rows, ['meeting title', 'title', 'meeting name'])
  const startText = summaryValue(rows, ['start time', 'meeting start time', 'started'])
  const endText = summaryValue(rows, ['end time', 'meeting end time', 'ended'])

  // Teams' current report: prefer the per-join activity table, which keeps every rejoin.
  let people: RawPerson[] | null = null
  let headerKeys: string[] = []
  const sectionAt = (title: RegExp) => rows.findIndex((row) => title.test(row[0] ?? ''))
  for (const section of [/^\d+\.\s*in-meeting activit/i, /^\d+\.\s*participants/i]) {
    const at = sectionAt(section)
    if (at < 0) continue
    const header = rows.findIndex((row, index) => index > at && layoutOf(row) !== null)
    if (header < 0) continue
    const layout = layoutOf(rows[header])!
    headerKeys = rows[header].map(key)
    people = readTable(rows, header + 1, layout, context)
    if (people.length > 0) break
  }
  if (!people || people.length === 0) {
    const logAt = rows.findIndex((row) => find(row, ['user action']) >= 0)
    if (logAt >= 0) {
      headerKeys = rows[logAt].map(key)
      people = readActionLog(rows, logAt, context)
    }
  }
  if (!people || people.length === 0) {
    const header = rows.findIndex((row) => layoutOf(row) !== null)
    if (header < 0) {
      throw new MeetingFileError(
        'This does not look like a meeting attendance file. Upload the attendance report from Teams or the attendance sheet from Google Meet (as CSV).',
      )
    }
    headerKeys = rows[header].map(key)
    people = readTable(rows, header + 1, layoutOf(rows[header])!, context)
  }
  if (people.length === 0) throw new MeetingFileError('The file has no participants in it.')

  return {
    provider: guessProvider(text, headerKeys, context.fileName),
    meetingTitle: meetingTitle?.slice(0, 200) ?? null,
    meetingStart: startText ? parseWhen(startText, context.classDate) : null,
    meetingEnd: endText ? parseWhen(endText, context.classDate) : null,
    people,
  }
}
