/**
 * The two forms a professor hands in:
 *
 * - the **Class Monitoring Form**, one per class, where each student's check-in time stands where their
 *   signature would be; and
 * - the monthly **Faculty Attendance Monitoring Form** of a section, one row per class held, with each
 *   class's monitoring form as its evidence.
 *
 * These are separate from the 7-day, 30-day and semester attendance reports.
 */

export const MONITORING_FORM_LIMITS = {
  facultyName: 120,
  signatoryName: 120,
  platform: 60,
  meetingLink: 2000,
  activities: 600,
  teachingStrategy: 300,
  /** Classes one monthly form can hold. */
  classesPerMonth: 62,
  /** Class photos printed on one monitoring form. */
  photosPerSheet: 4,
} as const;

/** Names printed in the signature blocks, set once by the administrator. */
export const FORM_ACADEMIC_HEAD_SETTING = 'form_academic_head_name';
export const FORM_CAMPUS_DIRECTOR_SETTING = 'form_campus_director_name';

export const FORM_ACADEMIC_HEAD_TITLE = 'Head of Academic Programs';
export const FORM_CAMPUS_DIRECTOR_TITLE = 'Campus Director';
export const FORM_INSTRUCTOR_TITLE = 'Course Instructor';

/** What a professor types about one class. Everything is optional. */
export interface ClassDetails {
  onlinePlatform: string | null;
  meetingLink: string | null;
  activities: string | null;
  teachingStrategy: string | null;
  /** For a class recorded as face to face that was really held online. */
  heldOnline?: boolean;
}

/** A field left out is not changed; `null` or an empty value clears it. */
export type ClassDetailsInput = Partial<ClassDetails>;

export interface ClassDetailsView {
  sessionId: string;
  sectionId: string;
  mode: 'in_person' | 'online';
  /** What was typed for this class. */
  details: ClassDetails;
  /** The section's usual online platform and link, used by online classes without their own. */
  sectionDefaults: { onlinePlatform: string | null; meetingLink: string | null };
  /** Whether the class has been held, so a monitoring form can be made. */
  held: boolean;
  /** No student checked in, so the professor may say this face-to-face record was really held online. */
  canMarkHeldOnline?: boolean;
  canEdit: boolean;
}

/** Per section: the usual online meeting, and the professor's name as it should be printed. */
export interface MonitoringFormSettingsInput {
  /** The professor's own printed name, for example "Prof. Juan A. Dela Cruz, CPA". Used on all sections. */
  printedName?: string | null;
  onlinePlatform?: string | null;
  meetingLink?: string | null;
}

export interface MonitoringFormAttendance {
  students: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  incomplete: number;
  /** Waiting for the professor to review. */
  disputed: number;
  /** Still pending, or no record at all. */
  unrecorded: number;
}

export interface MonitoringFormClass {
  sessionId: string;
  date: string;
  startTime: string;
  endTime: string;
  mode: 'in_person' | 'online';
  /** How the class was delivered, as the forms print it: an online class, or one marked as held online. */
  online?: boolean;
  room: string | null;
  /** What the form prints. `null` prints as N/A. */
  platform: string | null;
  meetingLink: string | null;
  details: ClassDetails;
  /** A face-to-face record nobody checked in to may be marked as held online. Absent from older servers. */
  canMarkHeldOnline?: boolean;
  attendance: MonitoringFormAttendance;
  photoCount: number;
  /** Things worth fixing before the form is handed in, in plain words. */
  warnings: string[];
}

export interface MonitoringFormPreview {
  sectionId: string;
  /** For example "BSIT 3-1". */
  courseSection: string;
  subjectCode: string;
  subjectName: string;
  semester: string;
  /** `YYYY-MM`. */
  month: string;
  /** Months that have at least one class held, newest first. */
  months: string[];
  /** The name that will be printed. */
  facultyName: string;
  /** The professor's saved printed name, if they typed one. */
  printedName: string | null;
  academicHeadName: string | null;
  campusDirectorName: string | null;
  onlinePlatform: string | null;
  meetingLink: string | null;
  canEdit: boolean;
  classes: MonitoringFormClass[];
  /** Classes in this month that have not been held, so the form leaves them out. */
  notHeld: number;
}

/** `2026-10` → `October 2026`. */
export function monitoringMonthLabel(month: string): string {
  const [year, number] = month.split('-').map(Number);
  const names = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return names[number - 1] ? `${names[number - 1]} ${year}` : month;
}
