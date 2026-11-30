/// The one way dates and times are shown to people: `Mon, Nov 30, 2026` and
/// `9:34 PM`, in campus (Asia/Manila) time. Mirrors
/// `shared/src/utils/display-format.ts`; keep the two printing the same text.
library;

const int _campusOffsetMs = 8 * 60 * 60 * 1000;
const List<String> _weekdays = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
];
const List<String> _months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
final RegExp _plainDate = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$');
final RegExp _clockTime = RegExp(r'^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$');

/// A UTC [DateTime] whose fields read as the campus wall clock.
DateTime? _campusFields(String value) {
  final plain = _plainDate.firstMatch(value);
  // A calendar date has no time zone: show the day that was written.
  if (plain != null) {
    return DateTime.utc(
      int.parse(plain.group(1)!),
      int.parse(plain.group(2)!),
      int.parse(plain.group(3)!),
    );
  }
  final parsed = DateTime.tryParse(value);
  if (parsed == null) return null;
  return DateTime.fromMillisecondsSinceEpoch(
    parsed.millisecondsSinceEpoch + _campusOffsetMs,
    isUtc: true,
  );
}

/// `Mon, Nov 30, 2026`. Returns the input when it is not a date.
String formatDisplayDate(
  String? value, {
  bool year = true,
  bool weekday = true,
}) {
  if (value == null) return '';
  final date = _campusFields(value);
  if (date == null) return value;
  final day = '${_months[date.month - 1]} ${date.day}';
  final dated = year ? '$day, ${date.year}' : day;
  return weekday ? '${_weekdays[date.weekday - 1]}, $dated' : dated;
}

String _twelveHour(int hours, int minutes, [int? seconds]) {
  final tail = seconds == null ? '' : ':${seconds.toString().padLeft(2, '0')}';
  final hour = hours % 12 == 0 ? 12 : hours % 12;
  return '$hour:${minutes.toString().padLeft(2, '0')}$tail '
      '${hours < 12 ? 'AM' : 'PM'}';
}

/// A stored class time such as `21:34` as `9:34 PM`.
String formatClockTime(String? time) {
  if (time == null || time.isEmpty) return '';
  final match = _clockTime.firstMatch(time.trim());
  if (match == null) return time;
  return _twelveHour(int.parse(match.group(1)!), int.parse(match.group(2)!));
}

/// `9:34 PM – 10:34 PM` from two stored class times.
String formatTimeRange(String? start, String? end) => [
  formatClockTime(start),
  formatClockTime(end),
].where((part) => part.isNotEmpty).join(' – ');

/// The campus time of a moment, such as `9:17 AM`.
String formatTimeOfDay(String? value, {bool seconds = false}) {
  if (value == null) return '';
  final date = _campusFields(value);
  if (date == null) return value;
  return _twelveHour(date.hour, date.minute, seconds ? date.second : null);
}

/// `Mon, Nov 30, 2026 · 9:34 PM` for a moment.
String formatDateTime(String? value) {
  if (value == null) return '';
  if (_campusFields(value) == null) return value;
  return '${formatDisplayDate(value)} · ${formatTimeOfDay(value)}';
}
