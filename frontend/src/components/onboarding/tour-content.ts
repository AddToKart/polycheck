import type { User } from '@polycheck/shared'

export const APP_TOUR_VERSION = 1

export type TourRole = Extract<User['role'], 'student' | 'teacher'>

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
      'Use Prepare for offline class while connected. Your professor can still be online when you scan offline. Check-ins saved on this device are sent when you reconnect. Check the sync area to see their status.',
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
      'Review your present, late, absent, excused, disputed, and incomplete records. Open a record when you need to report an attendance problem or submit an excuse.',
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
    title: 'Class Sessions',
    description:
      'Open a class session to generate its QR, track live check-ins, review the roster, or end the session. For in-person classes, Radar shows where check-ins landed and the projector view makes the QR easier to see.',
    target: 'nav-faculty-sessions',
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
    description: 'Reopen a session to review check-ins, class photos, and changes to the roster. When a mark needs a correction, open the student’s entry to review its details before changing it.',
    target: 'nav-faculty-sessions',
  },
  {
    id: 'faculty-disputes',
    title: 'Disputes',
    description:
      'Review attendance concerns and security flags with their evidence, then accept, reject, or override them with an auditable decision.',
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

export const tourStepsFor = (role: TourRole): TourStep[] =>
  role === 'student' ? studentSteps : facultySteps

export const tourHomeFor = (role: TourRole) =>
  role === 'student' ? '/student/dashboard' : '/faculty'
