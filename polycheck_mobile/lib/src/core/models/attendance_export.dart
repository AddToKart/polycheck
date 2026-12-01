/// Mirrors `shared/src/types/attendance-export.ts`.
library;

enum AttendanceExportLayout {
  date('date', 'Class dates'),
  weekDate('week-date', 'Week and date'),
  week('week', 'Weeks'),
  meeting('meeting', 'Meeting numbers'),
  summary('summary', 'Totals only');

  const AttendanceExportLayout(this.wire, this.label);
  final String wire;
  final String label;
}

enum AttendanceExportDetail {
  totals('Per-student totals'),
  rate('Attendance percentage'),
  legend('Status legend'),
  notes('Class activity notes'),
  signatures('Signature lines (PDF)');

  const AttendanceExportDetail(this.label);
  final String label;
}

class AttendanceExportOptions {
  const AttendanceExportOptions(this.layout, this.details);

  static AttendanceExportOptions? fromJson(Map<String, dynamic> json) {
    final layout = AttendanceExportLayout.values
        .where((layout) => layout.wire == json['layout'])
        .firstOrNull;
    final details = json['details'];
    if (layout == null || details is! List) return null;
    final matched = AttendanceExportDetail.values
        .where((detail) => details.contains(detail.name))
        .toSet();
    if (matched.length != details.toSet().length) return null;
    return AttendanceExportOptions(layout, matched);
  }

  final AttendanceExportLayout layout;
  final Set<AttendanceExportDetail> details;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'layout': layout.wire,
    'details': details.map((detail) => detail.name).toList(),
  };

  Map<String, dynamic> toQuery() => <String, dynamic>{
    'layout': layout.wire,
    'details': details.map((detail) => detail.name).join(','),
  };
}

/// How the class record heads its attendance columns.
enum ClassRecordLayout {
  week('week', 'Weeks (W1, W2, …)'),
  date('date', 'Class dates'),
  weekDate('week-date', 'Week and date');

  const ClassRecordLayout(this.wire, this.label);
  final String wire;
  final String label;
}

/// What a download holds when the professor has not chosen anything.
const defaultAttendanceExport =
    AttendanceExportOptions(AttendanceExportLayout.date, {
      AttendanceExportDetail.totals,
      AttendanceExportDetail.rate,
      AttendanceExportDetail.legend,
    });

const attendanceExportPresets = <(String, AttendanceExportOptions)>[
  (
    'Weekly Register',
    AttendanceExportOptions(AttendanceExportLayout.week, {
      AttendanceExportDetail.totals,
      AttendanceExportDetail.rate,
      AttendanceExportDetail.legend,
      AttendanceExportDetail.signatures,
    }),
  ),
  ('Session-by-Date', defaultAttendanceExport),
  (
    'Summary Report',
    AttendanceExportOptions(AttendanceExportLayout.summary, {
      AttendanceExportDetail.totals,
      AttendanceExportDetail.rate,
      AttendanceExportDetail.signatures,
    }),
  ),
];

class AttendanceExportPreview {
  AttendanceExportPreview.fromJson(Map<String, dynamic> json)
    : title = json['title'] as String,
      context = _strings(json['context']),
      columns = _strings(json['columns']),
      rows = (json['rows'] as List).map(_strings).toList(),
      studentCount = json['studentCount'] as int,
      meetingCount = json['meetingCount'] as int,
      shownMeetings = json['shownMeetings'] as int,
      legend = _strings(json['legend']),
      notes = _strings(json['notes']),
      signatureLines = _strings(json['signatureLines']);

  static List<String> _strings(Object? value) => (value as List).cast<String>();

  final String title;
  final List<String> context;
  final List<String> columns;
  final List<List<String>> rows;
  final int studentCount;
  final int meetingCount;
  final int shownMeetings;
  final List<String> legend;
  final List<String> notes;
  final List<String> signatureLines;
}
