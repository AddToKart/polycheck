import { campusCourseByCode } from '@polycheck/shared'
import type { MarkCounts, RatedMarks, ReportClassState, ReportDay, ReportGroupRow } from '@polycheck/shared'
import { computeAttendanceRate } from '../common/utils/attendance-rate'

export const emptyMarks = (): MarkCounts => ({
  present: 0,
  late: 0,
  absent: 0,
  incomplete: 0,
  excused: 0,
  pending: 0,
  disputed: 0,
})

const MARK_KEYS = Object.keys(emptyMarks()) as Array<keyof MarkCounts>

export function addMarks(target: MarkCounts, source: MarkCounts) {
  for (const key of MARK_KEYS) target[key] += source[key]
}

/** The rate follows the one standing rule used everywhere else. */
export function rateMarks(marks: MarkCounts): RatedMarks {
  const rate = computeAttendanceRate(marks)
  return {
    ...marks,
    totalMarks: MARK_KEYS.reduce((sum, key) => sum + marks[key], 0),
    attended: rate.attendedSessions,
    counted: rate.countedSessions,
    attendanceRate: rate.attendanceRate,
  }
}

export const isBelow = (rate: number | null, threshold: number) => rate !== null && rate < threshold

export function classState(session: { isActive: boolean; endedAt: Date | null }): ReportClassState {
  if (session.endedAt) return 'ended'
  return session.isActive ? 'running' : 'not_started'
}

export interface InsightSection {
  id: string
  section: string
  course: string | null
  subjectId: string
  subject: { name: string; code: string }
  teacherId: string
  teacher: { fullName: string }
  _count: { enrollments: number }
}

export interface InsightClass {
  sectionId: string
  date: string
  mode: string
  state: ReportClassState
  marks: MarkCounts
}

export const sectionLabel = (section: InsightSection) =>
  [section.subject.code, `Section ${section.section}`, section.course].filter(Boolean).join(' · ')

interface GroupKey {
  key: string
  label: string
  detail?: string
}

/** One line per group, including groups whose sections have not held a class yet. */
export function groupRows(
  sections: InsightSection[],
  classes: InsightClass[],
  threshold: number,
  groupOf: (section: InsightSection) => GroupKey,
  withStudents = false,
): ReportGroupRow[] {
  const groups = new Map<
    string,
    GroupKey & { marks: MarkCounts; sections: number; classesHeld: number; students: number }
  >()
  const keyBySection = new Map<string, string>()
  for (const section of sections) {
    const key = groupOf(section)
    keyBySection.set(section.id, key.key)
    const group = groups.get(key.key) ?? { ...key, marks: emptyMarks(), sections: 0, classesHeld: 0, students: 0 }
    group.sections += 1
    group.students += section._count.enrollments
    groups.set(key.key, group)
  }
  for (const item of classes) {
    const group = groups.get(keyBySection.get(item.sectionId) ?? '')
    if (!group) continue
    if (item.state !== 'not_started') group.classesHeld += 1
    addMarks(group.marks, item.marks)
  }
  return [...groups.values()]
    .map(({ marks, students, ...group }) => {
      const rated = rateMarks(marks)
      return {
        ...group,
        ...rated,
        ...(withStudents ? { students } : {}),
        belowRequired: isBelow(rated.attendanceRate, threshold),
      }
    })
    .sort((left, right) => left.label.localeCompare(right.label, undefined, { numeric: true }))
}

export function courseGroup(section: InsightSection): GroupKey {
  const course = section.course?.trim() ?? ''
  return {
    key: course,
    label: course || 'No course set',
    detail: course ? campusCourseByCode(course)?.name : undefined,
  }
}

/** Only dates that had a class, oldest first. */
export function dayRows(classes: InsightClass[]): ReportDay[] {
  const days = new Map<string, ReportDay>()
  for (const item of classes) {
    if (item.state === 'not_started') continue
    const day = days.get(item.date) ?? { date: item.date, classesHeld: 0, ...emptyMarks() }
    day.classesHeld += 1
    addMarks(day, item.marks)
    days.set(item.date, day)
  }
  return [...days.values()].sort((left, right) => left.date.localeCompare(right.date))
}

/** Rates with nothing counted go last. */
export const byLowestRate = (left: { attendanceRate: number | null }, right: { attendanceRate: number | null }) =>
  (left.attendanceRate ?? 101) - (right.attendanceRate ?? 101)
