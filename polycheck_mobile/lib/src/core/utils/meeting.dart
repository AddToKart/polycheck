/// Online class meetings. Mirrors `shared/src/utils/meeting.ts`.
library;

const List<(String, List<String>)> _platforms = <(String, List<String>)>[
  (
    'Microsoft Teams',
    ['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft'],
  ),
  ('Google Meet', ['meet.google.com']),
  ('Zoom', ['zoom.us', 'zoom.com']),
  ('Webex', ['webex.com']),
  ('Google Classroom', ['classroom.google.com']),
  ('Discord', ['discord.gg', 'discord.com']),
  ('Messenger', ['messenger.com', 'm.me']),
];

/// The platform a meeting link belongs to, or null when it is not one we know.
String? platformFromLink(String link) {
  final uri = Uri.tryParse(link.trim());
  if (uri == null || !uri.hasScheme) return null;
  final host = uri.host.toLowerCase();
  if (host.isEmpty) return null;
  // A whole host or a subdomain of it, so "evilzoom.us" is not Zoom.
  for (final (platform, hosts) in _platforms) {
    if (hosts.any((known) => host == known || host.endsWith('.$known'))) {
      return platform;
    }
  }
  return null;
}

const Duration _campusOffset = Duration(hours: 8);

/// The campus date (`YYYY-MM-DD`) and time (`HH:mm`) of an instant.
({String date, String time}) campusDateAndTime(DateTime now) {
  final campus = now.toUtc().add(_campusOffset).toIso8601String();
  return (date: campus.substring(0, 10), time: campus.substring(11, 16));
}

/// Whether a class's scheduled time has passed.
bool isClassTimeOver({
  required String date,
  required String endTime,
  required DateTime now,
}) {
  final campus = campusDateAndTime(now);
  final order = date.compareTo(campus.date);
  return order < 0 || (order == 0 && endTime.compareTo(campus.time) <= 0);
}

/// The link a student can join with: an online class that has one and is not
/// over.
String? joinableMeetingLink({
  required bool online,
  required String? meetingLink,
  required String date,
  required String endTime,
  required bool isActive,
  required DateTime now,
}) {
  final link = meetingLink;
  if (!online || link == null) return null;
  if (!RegExp('^https?://', caseSensitive: false).hasMatch(link)) return null;
  if (!isActive && isClassTimeOver(date: date, endTime: endTime, now: now)) {
    return null;
  }
  return link;
}
