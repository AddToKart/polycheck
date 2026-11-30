/// The institution's attendance in detail. Mirrors `shared/src/types/report-insights.ts`.
library;

int _int(Object? value) => (value as num?)?.toInt() ?? 0;
double? _rate(Object? value) => (value as num?)?.toDouble();
String _text(Object? value) => value as String? ?? '';

List<T> _list<T>(Object? value, T Function(Map<String, dynamic>) item) =>
    value is List
    ? value
          .whereType<Map>()
          .map((entry) => item(entry.cast<String, dynamic>()))
          .toList(growable: false)
    : <T>[];

/// `87.5%`, `90%`, or a dash when nothing is counted yet.
String ratePercent(double? rate) {
  if (rate == null) return '—';
  final whole = rate == rate.roundToDouble();
  return '${rate.toStringAsFixed(whole ? 0 : 1)}%';
}

class RatedMarks {
  RatedMarks(Map<String, dynamic> json)
    : present = _int(json['present']),
      late = _int(json['late']),
      absent = _int(json['absent']),
      incomplete = _int(json['incomplete']),
      excused = _int(json['excused']),
      pending = _int(json['pending']),
      disputed = _int(json['disputed']),
      totalMarks = _int(json['totalMarks']),
      attended = _int(json['attended']),
      counted = _int(json['counted']),
      attendanceRate = _rate(json['attendanceRate']);

  final int present;
  final int late;
  final int absent;
  final int incomplete;
  final int excused;
  final int pending;
  final int disputed;
  final int totalMarks;

  /// Present and late.
  final int attended;

  /// What the rate is worked out from.
  final int counted;
  final double? attendanceRate;
}

class ReportTotals extends RatedMarks {
  ReportTotals(super.json)
    : classesHeld = _int(json['classesHeld']),
      classesHeldOnline = _int(json['classesHeldOnline']),
      classesNotStarted = _int(json['classesNotStarted']),
      sections = _int(json['sections']),
      sectionsWithoutClasses = _int(json['sectionsWithoutClasses']),
      professors = _int(json['professors']),
      students = _int(json['students']),
      studentsBelowRequired = _int(json['studentsBelowRequired']),
      sectionsBelowRequired = _int(json['sectionsBelowRequired']);

  final int classesHeld;
  final int classesHeldOnline;
  final int classesNotStarted;
  final int sections;
  final int sectionsWithoutClasses;
  final int professors;
  final int students;
  final int studentsBelowRequired;
  final int sectionsBelowRequired;
}

class ReportGroupRow extends RatedMarks {
  ReportGroupRow(super.json)
    : key = _text(json['key']),
      label = _text(json['label']),
      detail = json['detail'] as String?,
      sections = _int(json['sections']),
      classesHeld = _int(json['classesHeld']),
      students = (json['students'] as num?)?.toInt(),
      belowRequired = json['belowRequired'] == true;

  final String key;
  final String label;
  final String? detail;
  final int sections;
  final int classesHeld;
  final int? students;
  final bool belowRequired;
}

class ReportDay {
  ReportDay(Map<String, dynamic> json)
    : date = _text(json['date']),
      classesHeld = _int(json['classesHeld']),
      present = _int(json['present']),
      late = _int(json['late']),
      absent = _int(json['absent']),
      incomplete = _int(json['incomplete']);

  final String date;
  final int classesHeld;
  final int present;
  final int late;
  final int absent;
  final int incomplete;
}

class ReportOverview {
  ReportOverview.fromJson(Map<String, dynamic> json)
    : thresholdPercent = _int(json['thresholdPercent']),
      appliedTerm = json['appliedTerm'] as String?,
      totals = ReportTotals(
        (json['totals'] as Map?)?.cast<String, dynamic>() ??
            const <String, dynamic>{},
      ),
      days = _list(json['days'], ReportDay.new),
      bySection = _list(json['bySection'], ReportGroupRow.new),
      byProfessor = _list(json['byProfessor'], ReportGroupRow.new),
      byCourse = _list(json['byCourse'], ReportGroupRow.new),
      bySubject = _list(json['bySubject'], ReportGroupRow.new);

  final int thresholdPercent;
  final String? appliedTerm;
  final ReportTotals totals;
  final List<ReportDay> days;
  final List<ReportGroupRow> bySection;
  final List<ReportGroupRow> byProfessor;
  final List<ReportGroupRow> byCourse;
  final List<ReportGroupRow> bySubject;
}

class ReportClassRow extends RatedMarks {
  ReportClassRow(super.json)
    : sessionId = _text(json['sessionId']),
      sectionId = _text(json['sectionId']),
      date = _text(json['date']),
      startTime = _text(json['startTime']),
      endTime = _text(json['endTime']),
      subjectName = _text(json['subjectName']),
      subjectCode = _text(json['subjectCode']),
      sectionName = _text(json['sectionName']),
      course = json['course'] as String?,
      professorName = _text(json['professorName']),
      room = json['room'] as String?,
      online = json['mode'] == 'online',
      state = _text(json['state']);

  final String sessionId;
  final String sectionId;
  final String date;
  final String startTime;
  final String endTime;
  final String subjectName;
  final String subjectCode;
  final String sectionName;
  final String? course;
  final String professorName;
  final String? room;
  final bool online;

  /// `running`, `ended` or `not_started`.
  final String state;
}

class ReportStudentRow extends RatedMarks {
  ReportStudentRow(super.json)
    : studentId = _text(json['studentId']),
      studentName = _text(json['studentName']),
      studentNumber = json['studentNumber'] as String?,
      program = json['program'] as String?,
      sections = _int(json['sections']),
      belowRequired = json['belowRequired'] == true;

  final String studentId;
  final String studentName;
  final String? studentNumber;
  final String? program;
  final int sections;
  final bool belowRequired;
}

class ReportRows<T> {
  ReportRows.fromJson(
    Map<String, dynamic> json,
    T Function(Map<String, dynamic>) item,
  ) : items = _list(json['items'], item),
      page = _int(json['page']),
      pageSize = _int(json['pageSize']),
      total = _int(json['total']),
      totalPages = _int(json['totalPages']);

  final List<T> items;
  final int page;
  final int pageSize;
  final int total;
  final int totalPages;
}
