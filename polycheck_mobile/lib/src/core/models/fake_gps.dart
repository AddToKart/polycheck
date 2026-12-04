/// Mirrors `FakeGpsAttempt` in `shared/src/types/attendance.ts` (`GET /attendance/fake-gps`): one refused
/// check-in from a phone faking its location. It carries no location at all.
class FakeGpsAttempt {
  const FakeGpsAttempt({
    required this.id,
    required this.sessionId,
    required this.sectionId,
    required this.studentId,
    required this.studentName,
    required this.subjectName,
    required this.sectionLabel,
    required this.classDate,
    required this.timestamp,
    this.studentNumber,
    this.startTime,
    this.offline = false,
    this.deviceIdMasked,
  });

  factory FakeGpsAttempt.fromJson(Map<String, dynamic> json) => FakeGpsAttempt(
    id: json['id'] as String? ?? '',
    sessionId: json['sessionId'] as String? ?? '',
    sectionId: json['sectionId'] as String? ?? '',
    studentId: json['studentId'] as String? ?? '',
    studentName: json['studentName'] as String? ?? '',
    studentNumber: json['studentNumber'] as String?,
    subjectName: json['subjectName'] as String? ?? '',
    sectionLabel: json['sectionLabel'] as String? ?? '',
    classDate: json['classDate'] as String? ?? '',
    startTime: json['startTime'] as String?,
    timestamp: json['timestamp'] as String? ?? '',
    offline: json['offline'] == true,
    deviceIdMasked: json['deviceIdMasked'] as String?,
  );

  final String id;
  final String sessionId;
  final String sectionId;
  final String studentId;
  final String studentName;
  final String? studentNumber;
  final String subjectName;
  final String sectionLabel;
  final String classDate;
  final String? startTime;
  final String timestamp;
  final bool offline;
  final String? deviceIdMasked;
}

/// One student on the Fake GPS screen, with every refused attempt, newest first.
class FakeGpsStudent {
  const FakeGpsStudent({
    required this.studentId,
    required this.studentName,
    required this.studentNumber,
    required this.attempts,
    required this.classCount,
    required this.lastAt,
  });

  final String studentId;
  final String studentName;
  final String? studentNumber;
  final List<FakeGpsAttempt> attempts;
  final int classCount;
  final String lastAt;
}

/// Narrows by a student's name or number, or the subject or section (same as the website).
List<FakeGpsAttempt> filterFakeGps(List<FakeGpsAttempt> rows, String query) {
  final needle = query.trim().toLowerCase();
  if (needle.isEmpty) return rows;
  return rows
      .where(
        (row) => <String>[
          row.studentName,
          row.studentNumber ?? '',
          row.subjectName,
          row.sectionLabel,
        ].any((text) => text.toLowerCase().contains(needle)),
      )
      .toList(growable: false);
}

/// Groups by student: most attempts first, then the most recent (same as the website).
List<FakeGpsStudent> groupFakeGpsByStudent(List<FakeGpsAttempt> rows) {
  final byStudent = <String, List<FakeGpsAttempt>>{};
  for (final row in rows) {
    byStudent.putIfAbsent(row.studentId, () => <FakeGpsAttempt>[]).add(row);
  }
  final groups = byStudent.entries.map((entry) {
    final sorted = [...entry.value]
      ..sort((a, b) => b.timestamp.compareTo(a.timestamp));
    return FakeGpsStudent(
      studentId: entry.key,
      studentName: sorted.first.studentName,
      studentNumber: sorted.first.studentNumber,
      attempts: sorted,
      classCount: sorted.map((attempt) => attempt.sessionId).toSet().length,
      lastAt: sorted.first.timestamp,
    );
  }).toList();
  groups.sort((a, b) {
    final byCount = b.attempts.length.compareTo(a.attempts.length);
    return byCount != 0 ? byCount : b.lastAt.compareTo(a.lastAt);
  });
  return groups;
}
