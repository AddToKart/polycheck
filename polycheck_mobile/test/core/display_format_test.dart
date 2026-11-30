import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/utils/display_format.dart';

/// The same cases as `shared/src/utils/display-format.test.ts`.
void main() {
  test('shows a calendar date as written', () {
    expect(formatDisplayDate('2026-11-30'), 'Mon, Nov 30, 2026');
    expect(formatDisplayDate('2026-11-30', year: false), 'Mon, Nov 30');
    expect(formatDisplayDate('2026-11-30', weekday: false), 'Nov 30, 2026');
    expect(formatDisplayDate('2027-01-01'), 'Fri, Jan 1, 2027');
  });

  test('shows a moment in campus time', () {
    expect(formatTimeOfDay('2026-11-23T01:17:05.000Z'), '9:17 AM');
    expect(
      formatTimeOfDay('2026-11-23T01:17:05.000Z', seconds: true),
      '9:17:05 AM',
    );
    expect(formatTimeOfDay('2026-11-23T09:17:00+08:00'), '9:17 AM');
    expect(
      formatDateTime('2026-11-30T16:05:00.000Z'),
      'Tue, Dec 1, 2026 · 12:05 AM',
    );
  });

  test('shows stored class times on a 12-hour clock', () {
    expect(formatClockTime('00:00'), '12:00 AM');
    expect(formatClockTime('12:30'), '12:30 PM');
    expect(formatClockTime('21:34'), '9:34 PM');
    expect(formatClockTime('9:05'), '9:05 AM');
    expect(formatTimeRange('13:00', '14:30'), '1:00 PM – 2:30 PM');
  });

  test('returns what it was given when it is not a date or time', () {
    expect(formatDisplayDate(''), '');
    expect(formatDisplayDate('soon'), 'soon');
    expect(formatClockTime('TBA'), 'TBA');
    expect(formatClockTime(null), '');
    expect(formatDateTime('never'), 'never');
  });
}
