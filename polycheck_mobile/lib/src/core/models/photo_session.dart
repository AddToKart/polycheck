/// Mirrors `shared/src/types/photo-sessions.ts`.
library;

/// The most classes one photo PDF can be asked to hold by name.
const int photoReportSessionLimit = 100;

/// One class a professor can include in the photo PDF.
class PhotoSession {
  const PhotoSession({
    required this.sessionId,
    required this.date,
    required this.startTime,
    required this.endTime,
    required this.online,
    required this.photoCount,
    this.room,
    this.platform,
    this.meetingLink,
  });

  factory PhotoSession.fromJson(Map<String, dynamic> json) => PhotoSession(
    sessionId: json['sessionId'] as String,
    date: json['date'] as String? ?? '',
    startTime: json['startTime'] as String? ?? '',
    endTime: json['endTime'] as String? ?? '',
    online: json['online'] == true,
    room: json['room'] as String?,
    platform: json['platform'] as String?,
    meetingLink: json['meetingLink'] as String?,
    photoCount: (json['photoCount'] as num?)?.toInt() ?? 0,
  );

  final String sessionId;

  /// `YYYY-MM-DD`.
  final String date;
  final String startTime;
  final String endTime;

  /// An online class, whose photos are its proof of meeting.
  final bool online;
  final String? room;

  /// Online classes only.
  final String? platform;
  final String? meetingLink;
  final int photoCount;
}
