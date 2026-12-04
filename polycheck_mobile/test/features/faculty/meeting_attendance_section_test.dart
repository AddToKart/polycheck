import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_providers.dart';
import 'package:polycheck_mobile/src/core/api/meeting_attendance_api.dart';
import 'package:polycheck_mobile/src/core/theme/brand_theme.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/meeting_attendance_section.dart';

class _FakeMeetingApi extends MeetingAttendanceApi {
  _FakeMeetingApi() : super(Dio());

  int fetches = 0;

  @override
  Future<List<MeetingReportView>> reports(String sessionId) async =>
      const <MeetingReportView>[];

  @override
  Future<List<MeetingConnectionView>> connections() async =>
      const <MeetingConnectionView>[
        MeetingConnectionView(
          provider: 'microsoft_teams',
          available: true,
          connected: true,
        ),
      ];

  @override
  Future<MeetingReportView> fetchConnected(String sessionId) async {
    fetches += 1;
    return MeetingReportView.fromJson(<String, dynamic>{
      'id': 'r1',
      'provider': 'microsoft_teams',
      'source': 'connected',
      'createdAt': '2026-12-04T03:00:00.000Z',
      'participants': <Map<String, dynamic>>[
        <String, dynamic>{
          'displayName': 'Ana Reyes',
          'studentId': 'ana',
          'studentName': 'Reyes, Ana',
          'matchedBy': 'email',
          'firstJoin': '2026-12-04T01:02:00.000Z',
          'lastLeave': '2026-12-04T02:30:00.000Z',
          'minutes': 88,
          'joins': 2,
        },
      ],
      'notInMeeting': <Map<String, dynamic>>[
        <String, dynamic>{'fullName': 'Santos, Ben'},
      ],
    });
  }
}

void main() {
  testWidgets('reads the Teams meeting through the connected account', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.5;
    addTearDown(tester.view.reset);
    final api = _FakeMeetingApi();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [meetingAttendanceApiProvider.overrideWithValue(api)],
        child: MaterialApp(
          theme: BrandTheme.light,
          home: const Scaffold(
            body: SingleChildScrollView(
              child: MeetingAttendanceSection(
                sessionId: 'sess-1',
                meetingLink: 'https://teams.microsoft.com/l/meetup-join/abc',
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('No meeting report yet for this class.'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey<String>('meeting-fetch')));
    await tester.pumpAndSettle();
    expect(api.fetches, 1);
    expect(find.text('Reyes, Ana'), findsOneWidget);
    expect(find.text('88 min · 2 joins'), findsOneWidget);
    expect(
      find.byKey(const ValueKey<String>('meeting-not-found')),
      findsOneWidget,
    );
  });

  test('decodes the UTF-16 file Teams saves, and plain UTF-8', () {
    final text = 'Name\tFirst Join';
    final utf16 = Uint8List.fromList(<int>[
      0xff,
      0xfe,
      for (final unit in text.codeUnits) ...<int>[unit, 0],
    ]);
    expect(decodeMeetingFile(utf16), text);
    expect(decodeMeetingFile(Uint8List.fromList(utf8.encode('a,b'))), 'a,b');
    expect(
      meetingProviderOfLink('https://meet.google.com/abc-defg-hij'),
      'google_meet',
    );
  });
}
