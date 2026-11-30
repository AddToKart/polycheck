import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_models.dart';
import 'package:polycheck_mobile/src/core/models/report_insights.dart';
import 'package:polycheck_mobile/src/features/admin/presentation/admin_reports_screen.dart';

ReportGroupRow row(
  String label, {
  double? rate,
  bool below = false,
  int classes = 1,
  int absent = 0,
}) => ReportGroupRow({
  'key': label,
  'label': label,
  'attendanceRate': rate,
  'belowRequired': below,
  'classesHeld': classes,
  'absent': absent,
});

ReportDay day(String date, {int present = 1, int absent = 0}) =>
    ReportDay({'date': date, 'present': present, 'absent': absent});

void main() {
  final rows = [
    row('Section B', rate: 90, absent: 1),
    row('Section A', rate: 60, below: true, absent: 4),
    row('Section C', classes: 0),
  ];

  test('lowest rate comes first and nothing counted comes last', () {
    expect(shownGroups(rows).map((item) => item.label), [
      'Section A',
      'Section B',
      'Section C',
    ]);
    expect(shownGroups(rows, sort: 'name').first.label, 'Section A');
    expect(shownGroups(rows, sort: 'fewest_classes').first.label, 'Section C');
  });

  test('narrows to lines below the rate, with no class, or by search', () {
    expect(shownGroups(rows, show: 'below').map((item) => item.label), [
      'Section A',
    ]);
    expect(shownGroups(rows, show: 'no_class').map((item) => item.label), [
      'Section C',
    ]);
    expect(shownGroups(rows, search: 'section b').single.label, 'Section B');
  });

  test('a long period is charted by week, from Monday', () {
    final short = [day('2026-11-02'), day('2026-11-03')];
    expect(reportBars(short).map((bar) => bar.date), [
      '2026-11-02',
      '2026-11-03',
    ]);

    final long = [
      for (var index = 0; index < 60; index += 1)
        day(
          DateTime.utc(2026, 8, 3 + index).toIso8601String().substring(0, 10),
          present: 3,
          absent: 1,
        ),
    ];
    final bars = reportBars(long);
    expect(bars.first.date, '2026-08-03');
    expect(bars.first.present, 21);
    expect(bars.first.rate, 75);
    expect(bars.length, 9);
  });

  test('a rate prints without a needless decimal', () {
    expect(ratePercent(90), '90%');
    expect(ratePercent(71.4), '71.4%');
    expect(ratePercent(null), '—');
  });

  group('what the report asks the server for', () {
    const recent = (startDate: '2026-11-01', endDate: '2026-11-30');

    test('a chosen term sends no hidden date range', () {
      for (final term in ['current', 'all', '2026-1']) {
        final query = AttendanceReportFilters(
          term: term,
          mode: 'online',
        ).toRangedQuery(recent);
        expect(query.containsKey('startDate'), isFalse, reason: term);
        expect(query['mode'], 'online');
      }
    });

    test('without a term it covers the last 30 days', () {
      final query = const AttendanceReportFilters().toRangedQuery(recent);
      expect(query['startDate'], '2026-11-01');
      expect(query['endDate'], '2026-11-30');
    });
  });
}
