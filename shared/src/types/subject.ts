export interface Subject {
  id: string
  name: string
  code: string
  description?: string
  createdAt: string
  updatedAt: string
  /**
   * When the subject was shared with every professor. `null` while a professor-created subject waits for an
   * administrator; until then only its creator can use it. Absent from older servers.
   */
  approvedAt?: string | null
  /** Catalog replies only: the professor created it or already teaches it. */
  mine?: boolean
  /** Set while the subject is archived (hidden at the end of a semester). */
  archivedAt?: string | null
  /** When an archived subject's evidence was erased. */
  evidencePurgedAt?: string | null
}

export interface ScheduleDay {
  day: DayOfWeek
  startTime: string
  endTime: string
  room?: string
  /** Catalog room link (per-meeting override); `room` stays the display snapshot. */
  roomId?: string
}

export type DayOfWeek = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun'

export interface Section {
  id: string
  subjectId: string
  /** Present when the section belongs to an archived subject. */
  subjectArchivedAt?: string
  section: string
  /**
   * Campus program/course short code (e.g. 'BSIT'). Two sections can
   * carry the same subject while belonging to different courses, so this must
   * be displayed anywhere a section is identified. Optional for legacy rows.
   */
  course?: string
  room: string
  /** Catalog room link for the section's default room; `room` stays the display snapshot. */
  roomId?: string
  schedule: ScheduleDay[]
  semester: string
  teacherId: string
  teacherName: string
  /** Administrative inspector only: who teaches this section, with contact details. */
  teacherEmail?: string
  teacherDepartment?: string | null
  enrollmentCode?: string
  enrollmentCodeExpiry?: string
  studentCount: number
  createdAt: string
  updatedAt: string
}

export interface Enrollment {
  id: string
  studentId: string
  sectionId: string
  enrolledAt: string
}

/** A student a professor can add to a section by hand (`GET /sections/:id/enroll-candidates?q=`). */
export interface EnrollCandidate {
  id: string
  studentId: string
  fullName: string
  program?: string | null
  yearLevel?: number | null
}

/** At most ten matches; `more` says there were others, so the professor types more of the name. */
export interface EnrollCandidatePage {
  students: EnrollCandidate[]
  more: boolean
}
