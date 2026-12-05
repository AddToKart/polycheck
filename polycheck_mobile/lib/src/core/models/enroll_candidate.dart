/// Mirrors `EnrollCandidate` in `shared/src/types/subject.ts` (`GET /sections/:id/enroll-candidates?q=`):
/// a student a professor can add to a section by hand.
class EnrollCandidate {
  const EnrollCandidate({
    required this.id,
    required this.studentId,
    required this.fullName,
    this.program,
    this.yearLevel,
  });

  factory EnrollCandidate.fromJson(Map<String, dynamic> json) =>
      EnrollCandidate(
        id: json['id'] as String? ?? '',
        studentId: json['studentId'] as String? ?? '',
        fullName: json['fullName'] as String? ?? '',
        program: json['program'] as String?,
        yearLevel: (json['yearLevel'] as num?)?.toInt(),
      );

  /// The account id: what `POST /sections/:id/enroll-student` expects as `studentId`.
  final String id;

  /// The student number, for display.
  final String studentId;
  final String fullName;
  final String? program;
  final int? yearLevel;
}

/// At most ten matches; [more] says others match too.
class EnrollCandidatePage {
  const EnrollCandidatePage({required this.students, required this.more});

  factory EnrollCandidatePage.fromJson(Map<String, dynamic> json) =>
      EnrollCandidatePage(
        students: (json['students'] as List<dynamic>? ?? const <dynamic>[])
            .whereType<Map<dynamic, dynamic>>()
            .map(
              (row) => EnrollCandidate.fromJson(Map<String, dynamic>.from(row)),
            )
            .toList(growable: false),
        more: json['more'] == true,
      );

  final List<EnrollCandidate> students;
  final bool more;
}

/// The server needs at least this many characters before it searches.
const int enrollSearchMinLength = 2;
