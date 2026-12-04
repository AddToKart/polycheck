/// When a professor may still change attendance marks by hand. Mirrors
/// `shared/src/utils/attendance-edit.ts`; the server enforces it and the
/// screens use it to explain and hide the buttons.
///
/// After a class ends the professor has a window set by the super admin
/// (`attendance_edit_window_hours`). After it the marks are recorded and
/// change only through a dispute, an excuse approval, or an attendance import
/// that fills students who never checked in.
library;

const String attendanceEditWindowSetting = 'attendance_edit_window_hours';
const int defaultAttendanceEditWindowHours = 24;
const int maxAttendanceEditWindowHours = 168;

/// Reads a stored window; anything unreadable falls back to the default.
int attendanceEditWindowHours(Object? value) {
  final parsed = value is int ? value : int.tryParse('${value ?? ''}'.trim());
  if (parsed == null) return defaultAttendanceEditWindowHours;
  return parsed.clamp(0, maxAttendanceEditWindowHours);
}

/// When the class ended: when attendance was ended, else its scheduled end
/// (campus time, UTC+8). Null while it is running.
DateTime? attendanceClassEnd({
  required String date,
  required String endTime,
  bool isActive = false,
  String? endedAt,
}) {
  if (endedAt != null && endedAt.isNotEmpty) return DateTime.tryParse(endedAt);
  if (isActive) return null;
  if (!RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(date) ||
      !RegExp(r'^\d{2}:\d{2}$').hasMatch(endTime)) {
    return null;
  }
  return DateTime.tryParse('${date}T$endTime:00+08:00');
}

/// The last moment a hand edit is allowed, or null while the class has not
/// ended.
DateTime? attendanceEditDeadline({
  required String date,
  required String endTime,
  bool isActive = false,
  String? endedAt,
  required int windowHours,
}) {
  final end = attendanceClassEnd(
    date: date,
    endTime: endTime,
    isActive: isActive,
    endedAt: endedAt,
  );
  return end?.add(Duration(hours: attendanceEditWindowHours(windowHours)));
}

/// True once only disputes and excuses may change this class's marks.
bool isAttendanceRecorded({
  required String date,
  required String endTime,
  bool isActive = false,
  String? endedAt,
  required int windowHours,
  required DateTime now,
}) {
  final deadline = attendanceEditDeadline(
    date: date,
    endTime: endTime,
    isActive: isActive,
    endedAt: endedAt,
    windowHours: windowHours,
  );
  return deadline != null && now.isAfter(deadline);
}

const String attendanceRecordedMessage =
    'This class’s attendance is already recorded. A student who thinks a '
    'mark is wrong can file a dispute, or ask for an excuse.';
