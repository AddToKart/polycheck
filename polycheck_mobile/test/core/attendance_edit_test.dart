import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/utils/attendance_edit.dart';

void main() {
  test('starts at the end of attendance, else the scheduled end', () {
    expect(
      attendanceClassEnd(
        date: '2026-12-04',
        endTime: '10:30',
        endedAt: '2026-12-04T01:00:00.000Z',
      )!.toUtc().toIso8601String(),
      '2026-12-04T01:00:00.000Z',
    );
    expect(
      attendanceClassEnd(
        date: '2026-12-04',
        endTime: '10:30',
      )!.toUtc().toIso8601String(),
      '2026-12-04T02:30:00.000Z',
    );
    expect(
      attendanceClassEnd(date: '2026-12-04', endTime: '10:30', isActive: true),
      isNull,
    );
  });

  test('locks after the window, like the website and server', () {
    bool recorded(int hours, String now) => isAttendanceRecorded(
      date: '2026-12-04',
      endTime: '10:30',
      endedAt: '2026-12-04T02:30:00.000Z',
      windowHours: hours,
      now: DateTime.parse(now),
    );
    expect(recorded(2, '2026-12-04T04:29:00Z'), isFalse);
    expect(recorded(2, '2026-12-04T04:31:00Z'), isTrue);
    expect(recorded(0, '2026-12-04T02:31:00Z'), isTrue);
    expect(attendanceEditWindowHours('900'), 168);
    expect(attendanceEditWindowHours(''), 24);
  });
}
