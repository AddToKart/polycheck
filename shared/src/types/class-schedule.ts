/**
 * Class schedules uploaded by the institution administrator (plan/admin-schedule-flow-plan.md,
 * section 5). The office plans the schedule outside PolyCheck; PolyCheck receives it and
 * monitors the classes. One file holds one professor's classes for one term.
 *
 * The browser only reads cells into text. The server alone checks them, decides what is blocked,
 * and saves exactly what was previewed.
 */
import type { DayOfWeek } from './subject'

export const CLASS_SCHEDULE_MAX_ROWS = 40
/** The template holds two weekly meetings; a manual edit may need no more. */
/** Weekly meetings one class may list (the upload template has two columns; Add class allows up to seven). */
export const CLASS_SCHEDULE_MAX_MEETINGS = 7
/** The code of the refusal professors get while the office manages schedules. */
export const SCHEDULES_MANAGED_BY_ADMIN = 'schedules_managed_by_admin'
export const SCHEDULES_MANAGED_MESSAGE =
  'Your administrator manages class schedules. Ask them to add or change this class.'

/** A weekly meeting as typed or read from the file. */
export interface ScheduleMeetingInput {
  day: string
  startTime: string
  endTime: string
  room?: string
}

/** One class: one subject for one course and section. */
export interface ScheduleRowInput {
  /** The row in the file, for pointing at problems. Hand-typed classes use 1. */
  row: number
  subjectCode: string
  subjectTitle: string
  /** As PUPSIS writes it, such as `BSIT-SM 4-1`. */
  courseSection: string
  meetings: ScheduleMeetingInput[]
}

export interface ScheduleTermInput {
  /** Such as `2026-2027`. */
  schoolYear: string
  /** `1st Semester`, `2nd Semester` or `Summer`. */
  semester: string
}

export interface SchedulePreviewRequest {
  /** The professor chosen on the website. */
  teacherId: string
  term: ScheduleTermInput
  /** What the file says about the professor, used only to catch the wrong file. */
  fileProfessorName?: string
  fileProfessorEmail?: string
  rows: ScheduleRowInput[]
}

export interface ScheduleSaveRequest extends SchedulePreviewRequest {
  /** From the preview. Saving is refused when anything it was based on has changed. */
  checksum: string
}

export interface ScheduleMeeting {
  day: DayOfWeek
  startTime: string
  endTime: string
  room: string
}

export type ScheduleRowStatus = 'added' | 'changed' | 'unchanged' | 'blocked'

export interface SchedulePreviewRow {
  row: number
  status: ScheduleRowStatus
  subjectCode: string
  subjectTitle: string
  /** True when saving will add this subject to the catalog. */
  newSubject: boolean
  course: string
  section: string
  meetings: ScheduleMeeting[]
  /** Reasons the row is blocked. */
  problems: string[]
  /** Things to check; they do not stop saving. */
  warnings: string[]
  /** What will change in a class that already exists. */
  changes: string[]
  sectionId?: string
}

/** One of the professor's classes in this term that the file does not mention. It is kept. */
export interface ScheduleMissingClass {
  sectionId: string
  label: string
}

export interface SchedulePreview {
  professor: { id: string; fullName: string; email?: string }
  term: { key: string; label: string }
  /** Problems with the file as a whole. Nothing can be saved while there are any. */
  problems: string[]
  warnings: string[]
  rows: SchedulePreviewRow[]
  missing: ScheduleMissingClass[]
  counts: { added: number; changed: number; unchanged: number; blocked: number; newSubjects: number }
  canSave: boolean
  checksum: string
}

export interface ScheduleSaveResult {
  added: number
  changed: number
  unchanged: number
  newSubjects: number
}

export interface ScheduledClass {
  sectionId: string
  subjectId: string
  subjectCode: string
  subjectName: string
  course: string
  section: string
  semester: string
  meetings: ScheduleMeeting[]
  studentCount: number
  /** A class with meetings or attendance on record cannot be removed. */
  hasHistory: boolean
}

export interface ProfessorSchedule {
  professor: { id: string; fullName: string; email?: string }
  term: { key: string; label: string } | null
  classes: ScheduledClass[]
}

export interface ScheduleProfessor {
  id: string
  fullName: string
  email?: string
  /** Classes in the chosen term. */
  classCount: number
}

/** Adding or editing one class by hand; it passes the same checks as an upload. */
export interface ScheduleClassInput {
  teacherId: string
  term: ScheduleTermInput
  row: ScheduleRowInput
}

export interface ScheduleMode {
  /** True while the office manages schedules and professors see them read-only. */
  adminManaged: boolean
}
