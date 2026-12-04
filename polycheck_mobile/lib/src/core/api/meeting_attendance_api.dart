import 'dart:convert';
import 'dart:typed_data';

import 'api_base.dart';

/// Meeting attendance from Google Meet and Microsoft Teams, mirroring
/// `shared/src/types/meeting-attendance.ts`. A report beside an online class:
/// it never changes an attendance mark.

const Map<String, String> meetingProviderLabels = <String, String>{
  'google_meet': 'Google Meet',
  'microsoft_teams': 'Microsoft Teams',
  'other': 'Meeting file',
};

/// Which platform a meeting link belongs to, or null.
String? meetingProviderOfLink(String? link) {
  final value = (link ?? '').trim().toLowerCase();
  if (value.isEmpty) return null;
  if (RegExp(r'(^|//|\.)meet\.google\.com/').hasMatch(value)) {
    return 'google_meet';
  }
  if (RegExp(r'(^|//|\.)teams\.(microsoft|live)\.com/').hasMatch(value)) {
    return 'microsoft_teams';
  }
  return null;
}

class MeetingParticipantView {
  const MeetingParticipantView({
    required this.displayName,
    required this.minutes,
    required this.joins,
    required this.matchedBy,
    this.email,
    this.studentId,
    this.studentName,
    this.firstJoin,
    this.lastLeave,
    this.role,
  });

  factory MeetingParticipantView.fromJson(Map<String, dynamic> json) =>
      MeetingParticipantView(
        displayName: '${json['displayName'] ?? ''}',
        email: json['email'] as String?,
        studentId: json['studentId'] as String?,
        studentName: json['studentName'] as String?,
        matchedBy: '${json['matchedBy'] ?? 'none'}',
        firstJoin: json['firstJoin'] as String?,
        lastLeave: json['lastLeave'] as String?,
        minutes: (json['minutes'] as num?)?.toInt() ?? 0,
        joins: (json['joins'] as num?)?.toInt() ?? 1,
        role: json['role'] as String?,
      );

  final String displayName;
  final String? email;
  final String? studentId;
  final String? studentName;

  /// `email`, `name` or `none`.
  final String matchedBy;
  final String? firstJoin;
  final String? lastLeave;
  final int minutes;
  final int joins;
  final String? role;
}

class MeetingReportView {
  const MeetingReportView({
    required this.id,
    required this.provider,
    required this.source,
    required this.participants,
    required this.notInMeeting,
    required this.createdAt,
    this.fileName,
    this.meetingTitle,
    this.meetingStart,
    this.meetingEnd,
  });

  factory MeetingReportView.fromJson(Map<String, dynamic> json) =>
      MeetingReportView(
        id: '${json['id']}',
        provider: '${json['provider'] ?? 'other'}',
        source: '${json['source'] ?? 'upload'}',
        fileName: json['fileName'] as String?,
        meetingTitle: json['meetingTitle'] as String?,
        meetingStart: json['meetingStart'] as String?,
        meetingEnd: json['meetingEnd'] as String?,
        participants: asList(
          json['participants'],
        ).map((item) => MeetingParticipantView.fromJson(asMap(item))).toList(),
        notInMeeting: asList(
          json['notInMeeting'],
        ).map((item) => '${asMap(item)['fullName'] ?? ''}').toList(),
        createdAt: '${json['createdAt'] ?? ''}',
      );

  final String id;
  final String provider;

  /// `upload` or `connected`.
  final String source;
  final String? fileName;
  final String? meetingTitle;
  final String? meetingStart;
  final String? meetingEnd;
  final List<MeetingParticipantView> participants;

  /// Enrolled students nobody matched in the meeting.
  final List<String> notInMeeting;
  final String createdAt;

  List<MeetingParticipantView> get students =>
      participants.where((person) => person.studentId != null).toList();
  List<MeetingParticipantView> get others =>
      participants.where((person) => person.studentId == null).toList();
}

class MeetingConnectionView {
  const MeetingConnectionView({
    required this.provider,
    required this.available,
    required this.connected,
    this.accountEmail,
  });

  factory MeetingConnectionView.fromJson(Map<String, dynamic> json) =>
      MeetingConnectionView(
        provider: '${json['provider'] ?? ''}',
        available: json['available'] == true,
        connected: json['connected'] == true,
        accountEmail: json['accountEmail'] as String?,
      );

  final String provider;
  final bool available;
  final bool connected;
  final String? accountEmail;
}

/// Teams saves its report as UTF-16 with a byte-order mark; Meet and most
/// tools save UTF-8. The server reads text, so the phone only decodes it.
String decodeMeetingFile(Uint8List bytes) {
  String utf16(Uint8List data, {required bool little}) {
    final units = <int>[];
    for (var index = 0; index + 1 < data.length; index += 2) {
      units.add(
        little
            ? data[index] | (data[index + 1] << 8)
            : (data[index] << 8) | data[index + 1],
      );
    }
    return String.fromCharCodes(units);
  }

  if (bytes.length >= 2 && bytes[0] == 0xff && bytes[1] == 0xfe) {
    return utf16(Uint8List.sublistView(bytes, 2), little: true);
  }
  if (bytes.length >= 2 && bytes[0] == 0xfe && bytes[1] == 0xff) {
    return utf16(Uint8List.sublistView(bytes, 2), little: false);
  }
  if (bytes.length >= 3 &&
      bytes[0] == 0xef &&
      bytes[1] == 0xbb &&
      bytes[2] == 0xbf) {
    return utf8.decode(Uint8List.sublistView(bytes, 3), allowMalformed: true);
  }
  final sample = bytes.length > 400 ? bytes.sublist(0, 400) : bytes;
  final zeros = sample.where((byte) => byte == 0).length;
  if (sample.isNotEmpty && zeros / sample.length > 0.3) {
    return utf16(bytes, little: sample.first != 0);
  }
  return utf8.decode(bytes, allowMalformed: true);
}

class MeetingAttendanceApi extends ApiBase {
  MeetingAttendanceApi(super.dio);

  Future<List<MeetingReportView>> reports(String sessionId) async => asList(
    await getJson('/meeting-attendance/sessions/$sessionId'),
  ).map((item) => MeetingReportView.fromJson(asMap(item))).toList();

  Future<MeetingReportView> upload(
    String sessionId, {
    required String fileName,
    required String content,
  }) async => MeetingReportView.fromJson(
    asMap(
      await postJson(
        '/meeting-attendance/sessions/$sessionId/upload',
        body: <String, dynamic>{'fileName': fileName, 'content': content},
      ),
    ),
  );

  Future<MeetingReportView> fetchConnected(String sessionId) async =>
      MeetingReportView.fromJson(
        asMap(
          await postJson(
            '/meeting-attendance/sessions/$sessionId/fetch',
            body: <String, dynamic>{},
          ),
        ),
      );

  Future<void> remove(String reportId) async {
    await deleteJson('/meeting-attendance/reports/$reportId');
  }

  Future<List<MeetingConnectionView>> connections() async => asList(
    await getJson('/meeting-attendance/connections'),
  ).map((item) => MeetingConnectionView.fromJson(asMap(item))).toList();
}
