import '../models/user.dart';

const int appTourVersion = 1;

enum AppTourRole { student, faculty }

AppTourRole? appTourRoleFor(User? user) {
  if (user?.role == UserRole.student) return AppTourRole.student;
  if (user?.role == UserRole.teacher) return AppTourRole.faculty;
  return null;
}

class AppTourStep {
  const AppTourStep({
    required this.id,
    required this.title,
    required this.description,
    this.targetId,
    this.route,
    this.optional = false,
  });

  final String id;
  final String title;
  final String description;
  final String? targetId;
  final String? route;
  final bool optional;
}

const List<AppTourStep> studentAppTourSteps = <AppTourStep>[
  AppTourStep(
    id: 'student-welcome',
    title: 'Your attendance workspace',
    description:
        'This short tour shows the tools that matter during class. You can '
        'skip it now and replay it from your profile at any time.',
  ),
  AppTourStep(
    id: 'student-scan',
    title: 'Check in with the class QR',
    description:
        'Scan the QR shown by your professor before it expires. In-person '
        'classes use your location. For online meetings, follow the check-in '
        'and check-out instructions and enter the meeting PIN if asked.',
    targetId: 'student-scan-action',
  ),
  AppTourStep(
    id: 'student-enroll',
    title: 'Join a class once',
    description:
        'Enter the enrollment code from your professor. The class then '
        'appears in your subjects and schedule.',
    targetId: 'student-enroll-action',
  ),
  AppTourStep(
    id: 'student-offline',
    title: 'Prepare before an offline class',
    description:
        'Use Prepare for offline class while connected. Your professor can '
        'still be online when you scan offline. Check-ins saved on this device '
        'are sent when you reconnect. Check the sync area to see their status.',
    targetId: 'student-offline-tools',
  ),
  AppTourStep(
    id: 'student-dashboard',
    title: 'Dashboard and your classes',
    description:
        'Your dashboard keeps today’s class, attendance standing, enrolled '
        'classes, digital ID, and offline status together. Assigned '
        'Presidents can host allowed in-person sessions from a class page.',
    targetId: 'student-nav-dashboard',
  ),
  AppTourStep(
    id: 'student-schedule',
    title: 'Schedule',
    description:
        'See when and where your classes meet. Online classes show their '
        'join link when the session is available.',
    targetId: 'student-nav-schedule',
  ),
  AppTourStep(
    id: 'student-scan-tab',
    title: 'When the camera cannot read the QR',
    description:
        'Open Scan from the tab bar. If your school allows it, the scanner '
        'offers image upload or manual entry as an alternative to the camera.',
    targetId: 'student-nav-scan',
  ),
  AppTourStep(
    id: 'student-notifications',
    title: 'Stay up to date',
    description:
        'Check the bell for class updates and attendance request decisions. Open a notification to see the class or record it refers to.',
    targetId: 'student-notifications',
  ),
  AppTourStep(
    id: 'student-history',
    title: 'Attendance History',
    description:
        'Review present, late, absent, excused, disputed, and incomplete '
        'records. Open a record to report a problem or submit an excuse.',
    targetId: 'student-nav-history',
  ),
  AppTourStep(
    id: 'student-qac',
    title: 'Class Photos for QAC officers',
    description:
        'When a professor assigns you as QAC, this tab lets you upload '
        'proof-of-class photos while the class is in progress.',
    targetId: 'student-nav-qac',
    optional: true,
  ),
  AppTourStep(
    id: 'student-id',
    title: 'Your verified student ID',
    description:
        'Your digital ID is tied to your signed-in account and device. Use it '
        'for identification; do not share it as a substitute for attendance.',
    targetId: 'student-digital-id',
  ),
  AppTourStep(
    id: 'student-more',
    title: 'Assistant, profile, and security',
    description:
        'More opens the read-only Assistant and your Profile, where you can '
        'manage password, contacts, device security, privacy, issue reports, '
        'and replay this tour.',
    targetId: 'student-more',
  ),
];

const List<AppTourStep> facultyAppTourSteps = <AppTourStep>[
  AppTourStep(
    id: 'faculty-welcome',
    title: 'Your teaching workspace',
    description:
        'This short tour follows attendance from preparing a class to '
        'reviewing its records. You can replay it from your profile.',
  ),
  AppTourStep(
    id: 'faculty-dashboard',
    title: 'Dashboard',
    description:
        'Start with today’s classes, items waiting for review, attendance '
        'trends, students who may need support, and shortcuts to sections.',
    targetId: 'faculty-nav-dashboard',
  ),
  AppTourStep(
    id: 'faculty-sessions',
    title: 'Create and run class sessions',
    description:
        'Open a session to generate a signed QR, watch check-ins, review the '
        'roster, or end the class. To generate a QR without internet, open '
        'the session while connected and use Prepare phone for offline QR.',
    targetId: 'faculty-nav-sessions',
  ),
  AppTourStep(
    id: 'faculty-subjects',
    title: 'Subjects, sections, and rosters',
    description:
        'Choose a subject from the catalog, then open a section. Use Students '
        'to manage enrollment and import a master list, Officers to grant '
        'class duties, and Documents for attendance records and forms.',
    targetId: 'faculty-add-subject',
    route: '/faculty/subjects',
  ),
  AppTourStep(
    id: 'faculty-create-session',
    title: 'Create a class session',
    description:
        'Choose a section, date, and meeting type. Repeat a session on selected '
        'dates if needed. In-person classes use a check-in area. In an online '
        'session, use Arm start and Arm end for the two attendance codes.',
    targetId: 'faculty-create-session',
    route: '/faculty/sessions',
  ),
  AppTourStep(
    id: 'faculty-disputes',
    title: 'Review disputed records',
    description:
        'Inspect attendance concerns and security flags with their evidence, '
        'then accept, reject, or override them with an auditable decision.',
    targetId: 'faculty-nav-disputes',
  ),
  AppTourStep(
    id: 'faculty-more-classes',
    title: 'Schedule and attendance records',
    description:
        'More opens your Schedule and Attendance log. The log supports '
        'filters, individual record review, and official document exports.',
    targetId: 'faculty-more',
  ),
  AppTourStep(
    id: 'faculty-more-requests',
    title: 'Excuses, reports, and at-risk students',
    description:
        'The same menu opens excuse requests, class reports, and students who '
        'may need support. Your assigned institutional tools appear there too.',
    targetId: 'faculty-more',
  ),
  AppTourStep(
    id: 'faculty-export',
    title: 'Export attendance',
    description:
        'Choose the classes and dates you need, then use Export CSV. Open a section for its full set of attendance documents, class monitoring forms, and photos.',
    targetId: 'faculty-export',
    route: '/faculty/attendance',
  ),
  AppTourStep(
    id: 'faculty-notifications',
    title: 'Stay up to date',
    description:
        'Check the bell for class updates and requests. Open a notification to see the class or record that needs your attention.',
    targetId: 'faculty-notifications',
  ),
  AppTourStep(
    id: 'faculty-more-account',
    title: 'Assistant, profile, and support',
    description:
        'More also opens the read-only Assistant, Profile and security, and '
        'Report an issue. Profile is where you can replay this tour.',
    targetId: 'faculty-more',
  ),
];

List<AppTourStep> appTourStepsFor(AppTourRole role) =>
    role == AppTourRole.student ? studentAppTourSteps : facultyAppTourSteps;

String appTourHomeFor(AppTourRole role) =>
    role == AppTourRole.student ? '/student/dashboard' : '/faculty/dashboard';
