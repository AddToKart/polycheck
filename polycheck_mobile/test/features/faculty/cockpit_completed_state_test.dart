import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/session_cockpit_screen.dart';

import '../../helpers/auth_harness.dart';

/// A completed class (ended, or its date has passed) must not offer QR
/// generation any more: the record is final and the cockpit exports it.
Session _completedSession() => const Session(
  id: 'sess-1',
  sectionId: 'sec-1',
  subjectName: 'Software Engineering',
  date: '2026-11-10',
  startTime: '09:00',
  endTime: '10:00',
  room: 'CEA 301',
  teacherId: 'teacher-1',
  isActive: false,
  endedAt: '2026-11-10T10:00:00Z',
);

Section _section() => const Section(
  id: 'sec-1',
  subjectId: 'subj-1',
  section: '4-1',
  course: 'BSIT',
  room: 'CEA 301',
  teacherId: 'teacher-1',
);

User _student(String id, String name) => User(
  id: id,
  fullName: name,
  role: UserRole.student,
  studentId: '2024-0000$id',
);

class _FakeSessionsApi extends SessionsApi {
  _FakeSessionsApi() : super(Dio());

  @override
  Future<Session> getSession(String id) async => _completedSession();
}

class _FakeSectionsApi extends SectionsApi {
  _FakeSectionsApi() : super(Dio());

  @override
  Future<Section> getSection(String id) async => _section();

  @override
  Future<List<SectionStudent>> getSectionStudents(String sectionId) async =>
      <SectionStudent>[
        SectionStudent(
          student: _student('1', 'Dela Cruz, Juan'),
          attendance: const SectionStudentAttendance(),
        ),
      ];
}

class _FakeAttendanceApi extends AttendanceApi {
  _FakeAttendanceApi() : super(Dio());

  @override
  Future<List<AttendanceRecord>> getAttendanceRecords({
    String? sessionId,
    String? startDate,
    String? endDate,
  }) async => const <AttendanceRecord>[];

  @override
  Future<List<ScanAttemptView>> getScanAttempts({String? sessionId}) async =>
      const <ScanAttemptView>[];
}

Future<void> _pumpCockpit(WidgetTester tester) async {
  tester.view.physicalSize = const Size(1080, 3000);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);

  await tester.pumpWidget(
    ProviderScope(
      overrides: <Override>[
        sessionProvider.overrideWith(() => FakeSessionController(testFaculty)),
        tokenStoreProvider.overrideWithValue(MemoryTokenStore()),
        sessionsApiProvider.overrideWithValue(_FakeSessionsApi()),
        sectionsApiProvider.overrideWithValue(_FakeSectionsApi()),
        attendanceApiProvider.overrideWithValue(_FakeAttendanceApi()),
        deviceNowProvider.overrideWithValue(DateTime.now),
      ],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: const SessionCockpitScreen(sessionId: 'sess-1'),
      ),
    ),
  );
  await tester.pump();
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('a completed session shows the final-record export, not the QR', (
    tester,
  ) async {
    await _pumpCockpit(tester);

    expect(find.text('SESSION COMPLETED'), findsOneWidget);
    expect(
      find.byKey(const ValueKey<String>('cockpit-export-csv')),
      findsOneWidget,
    );
    expect(
      find.byKey(const ValueKey<String>('cockpit-export-pdf')),
      findsOneWidget,
    );

    expect(find.text('Start class & generate QR'), findsNothing);
    expect(find.text('Start class & generate QR'), findsNothing);
    expect(find.text('Generate end QR'), findsNothing);
    expect(find.text('End session'), findsNothing);
  });
}
