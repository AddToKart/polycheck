import type { SessionMode } from './session'

/** Marks of each kind. `pending` and `disputed` are not decided yet. */
export interface MarkCounts {
  present: number
  late: number
  absent: number
  incomplete: number
  excused: number
  pending: number
  disputed: number
}

export interface RatedMarks extends MarkCounts {
  /** Every mark, decided or not. */
  totalMarks: number
  /** Present and late. */
  attended: number
  /** Present, late, absent and incomplete: what the rate is worked out from. */
  counted: number
  /** Percent with one decimal, or null when nothing is counted yet. */
  attendanceRate: number | null
}

/** One line of a breakdown: a section, a professor, a course or a subject. */
export interface ReportGroupRow extends RatedMarks {
  key: string
  label: string
  detail?: string
  /** Sections inside this line. */
  sections: number
  /** Class meetings that ran. */
  classesHeld: number
  /** Enrolled students; sections only. */
  students?: number
  belowRequired: boolean
}

export interface ReportDay extends MarkCounts {
  date: string
  classesHeld: number
}

export interface ReportOverview {
  range: { startDate: string; endDate: string }
  appliedTerm: string | null
  /** The institution's required attendance rate. */
  thresholdPercent: number
  totals: RatedMarks & {
    classesHeld: number
    classesHeldOnline: number
    /** Meetings created in this period that have not run. */
    classesNotStarted: number
    sections: number
    /** Sections in scope with no class held in this period. */
    sectionsWithoutClasses: number
    professors: number
    students: number
    studentsBelowRequired: number
    sectionsBelowRequired: number
  }
  /** Only dates that had a class, oldest first. */
  days: ReportDay[]
  bySection: ReportGroupRow[]
  byProfessor: ReportGroupRow[]
  byCourse: ReportGroupRow[]
  bySubject: ReportGroupRow[]
}

export type ReportClassState = 'running' | 'ended' | 'not_started'

export interface ReportClassRow extends RatedMarks {
  sessionId: string
  sectionId: string
  date: string
  startTime: string
  endTime: string
  subjectName: string
  subjectCode: string
  sectionName: string
  course?: string
  professorName: string
  room?: string
  mode: SessionMode
  state: ReportClassState
}

export interface ReportStudentRow extends RatedMarks {
  studentId: string
  studentName: string
  studentNumber?: string
  program?: string
  /** Sections in this report where the student has a mark. */
  sections: number
  belowRequired: boolean
}

export interface ReportPage<T> {
  items: T[]
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export type ReportClassSort = 'newest' | 'oldest' | 'lowest_rate'
export type ReportStudentSort = 'lowest_rate' | 'most_absences' | 'most_late' | 'name'

export interface ReportViewQuery {
  search?: string
  page?: number
  pageSize?: number
}

export interface ReportClassQuery extends ReportViewQuery {
  sort?: ReportClassSort
  /** Only meetings that are in this state. */
  state?: ReportClassState
}

export interface ReportStudentQuery extends ReportViewQuery {
  sort?: ReportStudentSort
  /** Only students under the required rate. */
  belowOnly?: boolean
}
