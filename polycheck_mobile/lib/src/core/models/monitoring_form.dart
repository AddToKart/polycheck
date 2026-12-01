/// Class and faculty monitoring forms. Mirrors
/// `shared/src/types/monitoring-form.ts`.
library;

abstract final class MonitoringFormLimits {
  static const int facultyName = 120;
  static const int platform = 60;
  static const int meetingLink = 2000;
  static const int activities = 600;
  static const int teachingStrategy = 300;
}

const List<String> _monthNames = <String>[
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

/// `2026-10` → `October 2026`.
String monitoringMonthLabel(String month) {
  final parts = month.split('-');
  final number = parts.length == 2 ? int.tryParse(parts[1]) : null;
  if (number == null || number < 1 || number > 12) return month;
  return '${_monthNames[number - 1]} ${parts[0]}';
}

/// A full web address, the only kind of link a form may carry. Mirrors the
/// shared `isWebLink`.
bool isWebLink(String value) {
  if (RegExp(r'\s').hasMatch(value)) return false;
  final uri = Uri.tryParse(value);
  return uri != null &&
      (uri.scheme == 'https' || uri.scheme == 'http') &&
      uri.host.contains('.');
}

String? _text(Object? value) => value is String ? value : null;

int _count(Object? value) => value is num ? value.toInt() : 0;

Map<String, dynamic> _map(Object? value) =>
    value is Map ? Map<String, dynamic>.from(value) : <String, dynamic>{};

/// What a professor writes about one class.
class ClassDetails {
  const ClassDetails({
    this.onlinePlatform,
    this.meetingLink,
    this.activities,
    this.teachingStrategy,
    this.heldOnline = false,
  });

  factory ClassDetails.fromJson(Map<String, dynamic> json) => ClassDetails(
    onlinePlatform: _text(json['onlinePlatform']),
    meetingLink: _text(json['meetingLink']),
    activities: _text(json['activities']),
    teachingStrategy: _text(json['teachingStrategy']),
    heldOnline: json['heldOnline'] == true,
  );

  final String? onlinePlatform;
  final String? meetingLink;
  final String? activities;
  final String? teachingStrategy;

  /// A face-to-face record the professor says was held online.
  final bool heldOnline;
}

class ClassDetailsView {
  const ClassDetailsView({
    required this.sessionId,
    required this.online,
    required this.details,
    required this.defaultPlatform,
    required this.defaultLink,
    required this.canEdit,
    this.canMarkHeldOnline = false,
  });

  factory ClassDetailsView.fromJson(Map<String, dynamic> json) {
    final defaults = _map(json['sectionDefaults']);
    return ClassDetailsView(
      sessionId: json['sessionId'] as String,
      online: json['mode'] == 'online',
      details: ClassDetails.fromJson(_map(json['details'])),
      defaultPlatform: _text(defaults['onlinePlatform']),
      defaultLink: _text(defaults['meetingLink']),
      canEdit: json['canEdit'] == true,
      canMarkHeldOnline: json['canMarkHeldOnline'] == true,
    );
  }

  final String sessionId;
  final bool online;
  final ClassDetails details;

  /// The section's usual meeting, used by online classes without their own.
  final String? defaultPlatform;
  final String? defaultLink;
  final bool canEdit;

  /// No student checked in, so the class may be marked as held online.
  final bool canMarkHeldOnline;
}

class MonitoringAttendance {
  const MonitoringAttendance({
    required this.students,
    required this.present,
    required this.late,
    required this.absent,
    required this.excused,
    required this.incomplete,
    required this.disputed,
    required this.unrecorded,
  });

  factory MonitoringAttendance.fromJson(Map<String, dynamic> json) =>
      MonitoringAttendance(
        students: _count(json['students']),
        present: _count(json['present']),
        late: _count(json['late']),
        absent: _count(json['absent']),
        excused: _count(json['excused']),
        incomplete: _count(json['incomplete']),
        disputed: _count(json['disputed']),
        unrecorded: _count(json['unrecorded']),
      );

  final int students;
  final int present;
  final int late;
  final int absent;
  final int excused;
  final int incomplete;
  final int disputed;
  final int unrecorded;

  /// `25 present · 2 late · 1 absent of 28`, without the zero counts.
  String get line {
    final parts = <String>[
      for (final (count, word) in <(int, String)>[
        (present, 'present'),
        (late, 'late'),
        (absent, 'absent'),
        (excused, 'excused'),
        (incomplete, 'incomplete'),
        (disputed, 'for review'),
        (unrecorded, 'not recorded'),
      ])
        if (count > 0) '$count $word',
    ];
    if (parts.isEmpty) return 'No students on the class list';
    return '${parts.join(' · ')} of $students';
  }
}

class MonitoringClass {
  const MonitoringClass({
    required this.sessionId,
    required this.date,
    required this.startTime,
    required this.endTime,
    required this.online,
    required this.platform,
    required this.meetingLink,
    required this.attendance,
    required this.warnings,
    this.room,
    this.alwaysOnline = false,
    this.details = const ClassDetails(),
    this.canMarkHeldOnline = false,
    this.photoCount = 0,
  });

  factory MonitoringClass.fromJson(Map<String, dynamic> json) =>
      MonitoringClass(
        sessionId: json['sessionId'] as String,
        date: json['date'] as String,
        startTime: json['startTime'] as String,
        endTime: json['endTime'] as String,
        // How it was delivered, as the form prints it; older servers send only
        // the mode.
        online: json['online'] is bool
            ? json['online'] as bool
            : json['mode'] == 'online',
        room: _text(json['room']),
        platform: _text(json['platform']),
        meetingLink: _text(json['meetingLink']),
        alwaysOnline: json['mode'] == 'online',
        details: ClassDetails.fromJson(_map(json['details'])),
        canMarkHeldOnline: json['canMarkHeldOnline'] == true,
        photoCount: _count(json['photoCount']),
        attendance: MonitoringAttendance.fromJson(_map(json['attendance'])),
        warnings: <String>[
          for (final item in (json['warnings'] as List<dynamic>? ?? const []))
            if (item is String) item,
        ],
      );

  final String sessionId;
  final String date;
  final String startTime;
  final String endTime;
  final bool online;
  final String? room;
  final String? platform;
  final String? meetingLink;
  final MonitoringAttendance attendance;
  final List<String> warnings;

  /// Set up as an online class; one only recorded as online can be changed back.
  final bool alwaysOnline;

  /// This class's own meeting and notes, without any section-wide fallback.
  final ClassDetails details;

  /// No student checked in, so the class may be marked as held online.
  final bool canMarkHeldOnline;
  final int photoCount;
}

class MonitoringFormPreview {
  const MonitoringFormPreview({
    required this.courseSection,
    required this.subjectCode,
    required this.subjectName,
    required this.semester,
    required this.month,
    required this.months,
    required this.facultyName,
    required this.printedName,
    required this.academicHeadName,
    required this.campusDirectorName,
    required this.onlinePlatform,
    required this.meetingLink,
    required this.canEdit,
    required this.classes,
    required this.notHeld,
  });

  factory MonitoringFormPreview.fromJson(Map<String, dynamic> json) =>
      MonitoringFormPreview(
        courseSection: json['courseSection'] as String,
        subjectCode: json['subjectCode'] as String,
        subjectName: json['subjectName'] as String,
        semester: json['semester'] as String,
        month: json['month'] as String,
        months: <String>[
          for (final item in (json['months'] as List<dynamic>? ?? const []))
            if (item is String) item,
        ],
        facultyName: json['facultyName'] as String,
        printedName: _text(json['printedName']),
        academicHeadName: _text(json['academicHeadName']),
        campusDirectorName: _text(json['campusDirectorName']),
        onlinePlatform: _text(json['onlinePlatform']),
        meetingLink: _text(json['meetingLink']),
        canEdit: json['canEdit'] == true,
        classes: <MonitoringClass>[
          for (final item in (json['classes'] as List<dynamic>? ?? const []))
            MonitoringClass.fromJson(_map(item)),
        ],
        notHeld: _count(json['notHeld']),
      );

  final String courseSection;
  final String subjectCode;
  final String subjectName;
  final String semester;
  final String month;
  final List<String> months;
  final String facultyName;
  final String? printedName;
  final String? academicHeadName;
  final String? campusDirectorName;
  final String? onlinePlatform;
  final String? meetingLink;
  final bool canEdit;
  final List<MonitoringClass> classes;
  final int notHeld;

  /// The months to offer: those with classes plus the one shown, newest first.
  List<String> get monthChoices =>
      <String>{...months, month}.toList()..sort((a, b) => b.compareTo(a));
}
