import type { User } from '@polycheck/shared'

export const APP_TOUR_VERSION = 1

export type TourRole = Extract<User['role'], 'student' | 'teacher' | 'super_admin'>

/**
 * The short "What's new" tour shown once to people who already finished the main tour. Change the date when its
 * steps change; the main tour's version stays, so nobody has to replay the whole tour.
 */
export const WHATS_NEW_VERSION = '2026-12-05'

export interface TourStep {
  id: string
  title: string
  description: string
  target?: string
  route?: string
  optional?: boolean
}

const notifications: TourStep = {
  id: 'notifications',
  title: 'Stay up to date',
  description: 'Check the bell for class updates and attendance request decisions. Open a notification to see the class or record it refers to.',
  target: 'notifications',
}

const studentSteps: TourStep[] = [
  {
    id: 'student-welcome',
    title: 'Your attendance workspace',
    description:
      'This short tour shows the tools that matter during class. You can skip it now and replay it from your profile at any time.',
  },
  {
    id: 'student-scan',
    title: 'Check in with the class QR',
    description:
      'Scan the QR from your professor before it expires. In-person classes use your location. For online meetings, follow your professor’s check-in and check-out instructions and enter the meeting PIN if asked.',
    target: 'student-scan',
  },
  {
    id: 'student-online-classes',
    title: 'Online classes take two QR codes',
    description:
      'An online class shows one QR code at the start and one at the end. After the first you show as Incomplete; scan the second and you are present (or late). If the class ends before you scan it, you are marked absent.',
  },
  {
    id: 'student-enroll',
    title: 'Join a class once',
    description:
      'Enter the enrollment code from your professor. The class will then appear under My Subjects and in your schedule.',
    target: 'student-enroll',
  },
  {
    id: 'student-offline',
    title: 'Prepare before an offline class',
    description:
      'Use Prepare for offline class while connected, ideally the day before. The button then says when your data was saved, with Update to refresh it. Check-ins made offline are kept on this device and sent when you reconnect; the sync area shows their status.',
    target: 'student-offline',
  },
  {
    id: 'student-id',
    title: 'Digital student ID',
    description: 'Open View Valid ID to show your student credentials. The ID is separate from classroom check-in, which uses the QR shared by your professor.',
    target: 'student-digital-id',
  },
  {
    id: 'student-subjects',
    title: 'My Subjects',
    description:
      'Open your enrolled classes to see attendance standing, class details, and past meetings. Assigned Presidents can host in-person meetings from a class page when their professor grants permission.',
    target: 'nav-student-subjects',
  },
  {
    id: 'student-schedule',
    title: 'Schedule',
    description:
      'See when and where your classes meet. Online classes also show their join link when the session is available.',
    target: 'nav-student-schedule',
  },
  {
    id: 'student-history',
    title: 'Attendance History',
    description:
      'Review your records and open one to report an attendance problem or ask for an excuse. Do it soon: your school allows disputes and excuses only for a set number of days after the class.',
    target: 'nav-student-attendance',
  },
  {
    id: 'student-qac',
    title: 'Class Photos for QAC officers',
    description:
      'When a professor assigns you as QAC, this area lets you upload proof-of-class photos while the class is in progress.',
    target: 'nav-student-qac',
    optional: true,
  },
  {
    id: 'student-assistant',
    title: 'Assistant',
    description:
      'Ask questions about your own PolyCheck information and learn how to use a feature. It cannot change attendance or act on your behalf.',
    target: 'nav-student-assistant',
  },
  notifications,
  {
    id: 'student-profile',
    title: 'Profile and security',
    description:
      'Manage your password, contact details, bound device, privacy information, and submitted issue reports. This is also where you can replay this tour.',
    target: 'account-profile',
  },
  {
    id: 'student-report',
    title: 'Report a system problem',
    description:
      'Use this for an app or website problem. Attendance disagreements belong in Attendance History so they reach the correct professor.',
    target: 'report-issue',
  },
]

const facultySteps: TourStep[] = [
  {
    id: 'faculty-welcome',
    title: 'Your teaching workspace',
    description:
      'This short tour follows the attendance workflow from preparing a class to reviewing records. You can skip it now and replay it from your profile.',
  },
  {
    id: 'faculty-dashboard',
    title: 'Dashboard',
    description:
      'Start with today’s classes, items waiting for review, attendance trends, students who may need support, and shortcuts to your sections.',
    target: 'nav-faculty-dashboard',
  },
  {
    id: 'faculty-session-action',
    title: 'Prepare or open today’s class',
    description:
      'Create one session or repeat it on selected dates. In-person sessions use a location boundary and a time window. Online sessions can use separate check-in and check-out codes and a meeting PIN.',
    target: 'faculty-new-session',
    route: '/faculty/sessions',
  },
  {
    id: 'faculty-schedule',
    title: 'Schedule',
    description:
      'See upcoming classes in calendar form and open the session that belongs to a scheduled meeting.',
    target: 'nav-faculty-schedule',
  },
  {
    id: 'faculty-sessions',
    title: 'Classes',
    description:
      'Your classes open on Upcoming & today, soonest first; past classes are one tab away. Open a class to show its QR, watch check-ins arrive, and end it. Every row says whether it is face to face or online.',
    target: 'nav-faculty-sessions',
  },
  {
    id: 'faculty-check-in-map',
    title: 'Check-in map and online classes',
    description:
      'A face-to-face class shows a check-in map: green and gold squares checked in, red ones were refused (with how far outside, or Fake GPS). An online class uses two QR codes, so a student is Incomplete until they scan both, and a Meeting attendance panel reads your Google Meet or Teams attendance file.',
  },
  {
    id: 'faculty-subjects',
    title: 'My Subjects',
    description:
      'Choose a subject from the catalog, then open its section. Use Students to manage enrollment and import a master list, Officers to grant class duties, and Documents for attendance imports, exports, and monitoring forms.',
    target: 'faculty-add-subject',
    route: '/faculty/subjects',
  },
  {
    id: 'faculty-attendance',
    title: 'Attendance Log',
    description:
      'Filter the class record, inspect individual entries, and export the official attendance documents in the format needed by your faculty.',
    target: 'nav-faculty-attendance',
  },
  {
    id: 'faculty-session-review',
    title: 'Review a class after it ends',
    description: 'Reopen a class to review check-ins and photos. You can correct a mark for a while after the class ends (your school sets how long); after that the attendance is recorded and only a dispute or an excuse can change it.',
    target: 'nav-faculty-sessions',
  },
  {
    id: 'faculty-disputes',
    title: 'Disputes',
    description:
      'Review attendance concerns and security flags with their evidence, then accept, reject, or override them with an auditable decision. For an online class the review also shows the student’s time in the meeting, when you added a meeting report.',
    target: 'nav-faculty-disputes',
  },
  {
    id: 'faculty-export',
    title: 'Export attendance',
    description: 'Select the classes and dates you need before exporting attendance. For a section’s monitoring forms, class records, and other documents, open the section under My Subjects.',
    target: 'faculty-export',
    route: '/faculty/attendance',
  },
  {
    id: 'faculty-excuses',
    title: 'Excuses',
    description:
      'Review student excuse requests and supporting details. Decisions stay connected to the affected attendance record.',
    target: 'nav-faculty-excuses',
  },
  {
    id: 'faculty-search',
    title: 'Search',
    description:
      'Find a student, section, subject, or session directly when you do not want to browse through several pages.',
    target: 'nav-faculty-search',
  },
  {
    id: 'faculty-reports',
    title: 'Course reports and at-risk students',
    description:
      'Designated academic coordinators can review course-wide reports and students who may need support. These entries appear only when your account has that responsibility.',
    target: 'nav-faculty-reports',
    optional: true,
  },
  {
    id: 'faculty-assistant',
    title: 'Assistant',
    description:
      'Ask about your own classes and how PolyCheck works. The assistant is read-only and cannot change attendance, sessions, or accounts.',
    target: 'nav-faculty-assistant',
  },
  notifications,
  {
    id: 'faculty-profile',
    title: 'Profile and security',
    description:
      'Manage your password, contact information, privacy details, and submitted issue reports. This is also where you can replay this tour.',
    target: 'account-profile',
  },
  {
    id: 'faculty-report',
    title: 'Report a system problem',
    description:
      'Send an app or website problem to the support team with the page and device details needed to investigate it.',
    target: 'report-issue',
  },
]

/** Added to a professor's tour when they are an IT coordinator. */
const itSteps: TourStep[] = [
  {
    id: 'it-console',
    title: 'IT Console',
    description:
      'Help someone who is locked out: find the account, see every device it is signed in on, and disable it, sign it out everywhere, or issue a temporary password. Every change asks why and is saved in the audit log.',
    target: 'nav-it-console',
  },
  {
    id: 'it-server-status',
    title: 'Server Status and maintenance',
    description:
      'Server Status shows each server, alerts and their history. Maintenance Controls in Institution Settings can schedule a maintenance window that ends by itself.',
    target: 'nav-it-server-status',
  },
]

const adminSteps: TourStep[] = [
  {
    id: 'admin-welcome',
    title: 'Your administrator console',
    description:
      'This short tour shows where the office runs PolyCheck. You can skip it and replay it from your profile.',
  },
  {
    id: 'admin-dashboard',
    title: 'Dashboard',
    description: 'Classes running now, today’s attendance, rooms and requests waiting, across the campus.',
    target: 'nav-admin-dashboard',
  },
  {
    id: 'admin-users',
    title: 'User Management',
    description:
      'Create and import accounts, reset passwords, turn accounts off and on, and give professors extra duties such as IT coordinator.',
    target: 'nav-admin-users',
  },
  {
    id: 'admin-settings',
    title: 'Institution Settings',
    description:
      'Under Sessions you decide how long professors may correct marks after a class and how many days students have to dispute or ask for an excuse. Accounts and AI have their own tabs.',
    target: 'nav-admin-settings',
  },
  {
    id: 'admin-audit',
    title: 'Audit Log',
    description:
      'Everything people do, in plain words; open a row for the full record. The tamper check at the top confirms no attendance record was changed or deleted behind the system’s back.',
    target: 'nav-admin-audit',
  },
  {
    id: 'admin-server',
    title: 'Server Status',
    description: 'Each server’s health and the alerts raised when something stops working.',
    target: 'nav-admin-server',
  },
  {
    id: 'admin-profile',
    title: 'Profile and security',
    description: 'Your password and two-step sign-in. This is also where you can replay this tour.',
    target: 'account-profile',
  },
]

export interface TourAudience {
  role: TourRole
  itCoordinator?: boolean
}

export const tourStepsFor = (role: TourRole, audience: Omit<TourAudience, 'role'> = {}): TourStep[] =>
  role === 'student'
    ? studentSteps
    : role === 'super_admin'
      ? adminSteps
      : [...facultySteps, ...(audience.itCoordinator ? itSteps : [])]

/** What changed since the main tour was last shown, for people who already finished it. Empty: nothing to show. */
export const whatsNewFor = (role: TourRole, audience: Omit<TourAudience, 'role'> = {}): TourStep[] => {
  const pick = (steps: TourStep[], ids: string[]) => steps.filter((step) => ids.includes(step.id))
  if (role === 'student') return pick(studentSteps, ['student-online-classes', 'student-offline', 'student-history'])
  if (role === 'super_admin') return []
  return [
    ...pick(facultySteps, ['faculty-sessions', 'faculty-session-review', 'faculty-check-in-map', 'faculty-disputes']),
    ...(audience.itCoordinator ? itSteps : []),
  ]
}

export const tourHomeFor = (role: TourRole) =>
  role === 'student' ? '/student/dashboard' : '/faculty'
