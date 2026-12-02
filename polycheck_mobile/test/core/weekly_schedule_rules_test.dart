import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';

({String day, String startTime, String endTime}) _mon(
  String start,
  String end,
) => (day: 'Mon', startTime: start, endTime: end);

void main() {
  group('weeklyScheduleIssue', () {
    test('accepts one meeting, back-to-back meetings and another day', () {
      expect(weeklyScheduleIssue([_mon('09:00', '10:30')]), isNull);
      expect(
        weeklyScheduleIssue([_mon('09:00', '10:30'), _mon('10:30', '12:00')]),
        isNull,
      );
      expect(
        weeklyScheduleIssue([
          _mon('09:00', '10:30'),
          (day: 'Tue', startTime: '09:00', endTime: '10:30'),
        ]),
        isNull,
      );
    });

    test('names a meeting that is not a real class time', () {
      expect(
        weeklyScheduleIssue([_mon('10:00', '09:00')]),
        'Mon meeting: End time must be after start time.',
      );
      expect(
        weeklyScheduleIssue([_mon('09:00', '09:05')]),
        contains('at least'),
      );
    });

    test('refuses overlapping meetings, and one listed twice', () {
      expect(
        weeklyScheduleIssue([_mon('09:00', '10:30'), _mon('10:00', '11:30')]),
        contains('overlap'),
      );
      expect(
        weeklyScheduleIssue([_mon('09:00', '10:30'), _mon('09:00', '10:30')]),
        contains('overlap'),
      );
    });
  });
}
