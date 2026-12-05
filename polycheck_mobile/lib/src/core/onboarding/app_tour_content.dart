import '../models/user.dart';

const int appTourVersion = 1;

/// The short "What's new" tour shown once to people who already finished the
/// main tour. Change it when its steps change (website: `WHATS_NEW_VERSION`).
const String appWhatsNewVersion = '2026-12-05';

enum AppTourRole { student, faculty, admin }

AppTourRole? appTourRoleFor(User? user) {
  if (user?.role == UserRole.student) return AppTourRole.student;
  if (user?.role == UserRole.teacher) return AppTourRole.faculty;
  if (user?.role == UserRole.superAdmin) return AppTourRole.admin;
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
    id: 'student-online-classes',
    title: 'Online classes take two QR codes',
    description:
        'An online class shows one QR code at the start and one at the end. '
        'After the first you show as Incomplete; scan the second and you are '
        'present (or late). If the class ends first, you are marked absent.',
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
        'Use Prepare for offline class while connected, ideally the day '
        'before. It then shows when your data was saved, with Update to '
        'refresh it. Check-ins made offline are sent when you reconnect; the '
        'sync area shows their status.',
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
        'Review your records and open one to report a problem or ask for an '
        'excuse. Do it soon: your school allows disputes and excuses only for '
        'a set number of days after the class.',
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
    title: 'Classes',
    description:
        'Your classes open on Upcoming & today; past ones are a tab away. Open '
        'a class to show its signed QR, watch check-ins, or end it. To show a '
        'QR without internet, open the class while connected first.',
    targetId: 'faculty-nav-sessions',
  ),
  AppTourStep(
    id: 'faculty-corrections',
    title: 'Corrections and online classes',
    description:
        'You can correct a mark for a while after a class ends (your school '
        'sets how long); after that it is recorded and only a dispute or an '
        'excuse changes it. In an online class a student is Incomplete until '
        'they scan both QR codes, and Meeting attendance reads your Google '
        'Meet or Teams attendance file.',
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
        'class, Start class shows the first QR and Generate end QR the '
        'second.',
    targetId: 'faculty-create-session',
    route: '/faculty/sessions',
  ),
  AppTourStep(
    id: 'faculty-disputes',
    title: 'Review disputed records',
    description:
        'Inspect attendance concerns and security flags with their evidence, '
        'then accept, reject, or override them with an auditable decision. '
        'For an online class you also see the student’s meeting time when a '
        'meeting report was added.',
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

/// Added to a professor's tour when they are an IT coordinator.
const List<AppTourStep> itAppTourSteps = <AppTourStep>[
  AppTourStep(
    id: 'it-console',
    title: 'IT console',
    description:
        'In the admin console (More → IT console) you help someone who is '
        'locked out: see every device an account is signed in on, and disable '
        'it, sign it out everywhere, or issue a temporary password. Every '
        'change asks why and is saved in the audit log.',
  ),
  AppTourStep(
    id: 'it-server-status',
    title: 'Server status and maintenance',
    description:
        'Server status shows each server and its alerts. The System tab of '
        'Institution settings schedules maintenance that ends by itself.',
  ),
];

const List<AppTourStep> adminAppTourSteps = <AppTourStep>[
  AppTourStep(
    id: 'admin-welcome',
    title: 'Your administrator console',
    description:
        'This short tour shows where the office runs PolyCheck. You can skip '
        'it and replay it from your profile.',
  ),
  AppTourStep(
    id: 'admin-users',
    title: 'User management',
    description:
        'Create and import accounts, reset passwords, turn accounts off and '
        'on, and give professors extra duties such as IT coordinator.',
  ),
  AppTourStep(
    id: 'admin-settings',
    title: 'Institution settings',
    description:
        'Under Sessions you decide how long professors may correct marks '
        'after a class and how many days students have to dispute or ask for '
        'an excuse.',
  ),
  AppTourStep(
    id: 'admin-audit',
    title: 'Audit log',
    description:
        'Everything people do, in plain words; tap a row for the full record. '
        'The tamper check at the top confirms no attendance record was '
        'changed or deleted behind the system’s back.',
  ),
];

List<AppTourStep> appTourStepsFor(
  AppTourRole role, {
  bool itCoordinator = false,
}) => switch (role) {
  AppTourRole.student => studentAppTourSteps,
  AppTourRole.admin => adminAppTourSteps,
  AppTourRole.faculty => <AppTourStep>[
    ...facultyAppTourSteps,
    if (itCoordinator) ...itAppTourSteps,
  ],
};

/// What changed, for people who already finished the main tour. Empty: none.
List<AppTourStep> appWhatsNewFor(
  AppTourRole role, {
  bool itCoordinator = false,
}) {
  List<AppTourStep> pick(List<AppTourStep> steps, List<String> ids) =>
      steps.where((step) => ids.contains(step.id)).toList();
  return switch (role) {
    AppTourRole.student => pick(studentAppTourSteps, <String>[
      'student-online-classes',
      'student-offline',
      'student-history',
    ]),
    AppTourRole.admin => const <AppTourStep>[],
    AppTourRole.faculty => <AppTourStep>[
      ...pick(facultyAppTourSteps, <String>[
        'faculty-sessions',
        'faculty-corrections',
        'faculty-disputes',
      ]),
      if (itCoordinator) ...itAppTourSteps,
    ],
  };
}

const AppTourStep appWhatsNewIntro = AppTourStep(
  id: 'whats-new-intro',
  title: 'What’s new in PolyCheck',
  description:
      'A few things changed since your tour. You can skip this, and replay '
      'the full tour from your profile.',
);

String appTourHomeFor(AppTourRole role) => switch (role) {
  AppTourRole.student => '/student/dashboard',
  AppTourRole.faculty => '/faculty/dashboard',
  AppTourRole.admin => '/admin/dashboard',
};
