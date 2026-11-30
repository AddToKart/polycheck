/// What is happening today, for the administrator's home. Mirrors `AdminMonitoring` in
/// `shared/src/types/dashboard.ts`.
library;

int _int(Object? value) => (value as num?)?.toInt() ?? 0;

/// A class that is running right now.
class AdminLiveClass {
  const AdminLiveClass({
    required this.sessionId,
    required this.sectionId,
    required this.subjectName,
    required this.sectionName,
    required this.teacherName,
    required this.startTime,
    required this.endTime,
    this.course,
    this.room,
    this.online = false,
    this.checkedIn = 0,
    this.classSize = 0,
    this.otherDate,
    this.state = 'running',
  });

  factory AdminLiveClass.fromJson(Map<String, dynamic> json) => AdminLiveClass(
    sessionId: json['sessionId'] as String? ?? '',
    sectionId: json['sectionId'] as String? ?? '',
    subjectName: json['subjectName'] as String? ?? '',
    sectionName: json['sectionName'] as String? ?? '',
    teacherName: json['teacherName'] as String? ?? '',
    startTime: json['startTime'] as String? ?? '',
    endTime: json['endTime'] as String? ?? '',
    course: json['course'] as String?,
    room: json['room'] as String?,
    online: json['mode'] == 'online',
    checkedIn: _int(json['checkedIn']),
    classSize: _int(json['classSize']),
    otherDate: json['otherDate'] as String?,
    state: json['state'] as String? ?? 'running',
  );

  final String sessionId;
  final String sectionId;
  final String subjectName;
  final String sectionName;
  final String teacherName;
  final String startTime;
  final String endTime;
  final String? course;
  final String? room;
  final bool online;
  final int checkedIn;
  final int classSize;

  /// `YYYY-MM-DD`, only when a running class is dated another day than today.
  final String? otherDate;

  /// `running`, `ended` or `not_started`.
  final String state;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'sessionId': sessionId,
    'sectionId': sectionId,
    'subjectName': subjectName,
    'sectionName': sectionName,
    'teacherName': teacherName,
    'startTime': startTime,
    'endTime': endTime,
    'course': ?course,
    'room': ?room,
    'mode': online ? 'online' : 'in_person',
    'checkedIn': checkedIn,
    'classSize': classSize,
    'otherDate': ?otherDate,
    'state': state,
  };
}

class AdminMonitoring {
  const AdminMonitoring({
    required this.date,
    this.liveClasses = const <AdminLiveClass>[],
    this.todayClasses,
    this.classesToday = 0,
    this.classesHeldToday = 0,
    this.attendanceToday = const <String, int>{},
    this.pendingExcuses = 0,
    this.subjectsAwaitingApproval = 0,
  });

  factory AdminMonitoring.fromJson(Map<String, dynamic> json) {
    final live = json['liveClasses'];
    final totals = json['attendanceToday'];
    final todays = json['todayClasses'];
    return AdminMonitoring(
      date: json['date'] as String? ?? '',
      liveClasses: live is List
          ? live
                .whereType<Map>()
                .map(
                  (item) =>
                      AdminLiveClass.fromJson(item.cast<String, dynamic>()),
                )
                .toList(growable: false)
          : const <AdminLiveClass>[],
      todayClasses: todays is List
          ? todays
                .whereType<Map>()
                .map(
                  (item) =>
                      AdminLiveClass.fromJson(item.cast<String, dynamic>()),
                )
                .toList(growable: false)
          : null,
      classesToday: _int(json['classesToday']),
      classesHeldToday: _int(json['classesHeldToday']),
      attendanceToday: <String, int>{
        if (totals is Map)
          for (final entry in totals.entries) '${entry.key}': _int(entry.value),
      },
      pendingExcuses: _int(json['pendingExcuses']),
      subjectsAwaitingApproval: _int(json['subjectsAwaitingApproval']),
    );
  }

  /// Absent from servers older than the monitoring home.
  static AdminMonitoring? fromJsonOrNull(Object? value) => value is Map
      ? AdminMonitoring.fromJson(value.cast<String, dynamic>())
      : null;

  static Map<String, dynamic>? toJsonOrNull(AdminMonitoring? value) =>
      value?.toJson();

  /// Campus date, `YYYY-MM-DD`.
  final String date;
  final List<AdminLiveClass> liveClasses;

  /// Today's classes, running ones first; null from older servers.
  final List<AdminLiveClass>? todayClasses;
  final int classesToday;

  /// Today's classes that are running or have ended.
  final int classesHeldToday;

  /// Counts keyed by attendance status.
  final Map<String, int> attendanceToday;
  final int pendingExcuses;
  final int subjectsAwaitingApproval;

  /// Present and late over every decided mark today, or null before any is decided.
  int? get attendanceRate {
    int of(String key) => attendanceToday[key] ?? 0;
    final counted =
        of('present') + of('late') + of('incomplete') + of('absent');
    return counted == 0
        ? null
        : (((of('present') + of('late')) / counted) * 100).round();
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'date': date,
    'liveClasses': liveClasses.map((item) => item.toJson()).toList(),
    'todayClasses': ?todayClasses?.map((item) => item.toJson()).toList(),
    'classesToday': classesToday,
    'classesHeldToday': classesHeldToday,
    'attendanceToday': attendanceToday,
    'pendingExcuses': pendingExcuses,
    'subjectsAwaitingApproval': subjectsAwaitingApproval,
  };
}
