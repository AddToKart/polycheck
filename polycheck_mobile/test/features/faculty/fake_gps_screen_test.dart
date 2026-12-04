import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/faculty_fake_gps_screen.dart';

import '../../helpers/auth_harness.dart';

FakeGpsAttempt _attempt({
  required String id,
  String studentId = 'stu-1',
  String studentName = 'Ana Reyes',
  String sessionId = 's1',
  String subjectName = 'Networks',
  String timestamp = '2026-12-01T00:10:00.000Z',
}) => FakeGpsAttempt(
  id: id,
  sessionId: sessionId,
  sectionId: 'sec-1',
  studentId: studentId,
  studentName: studentName,
  studentNumber: '2023-0001',
  subjectName: subjectName,
  sectionLabel: 'Section BSIT 3-1',
  classDate: '2026-12-01',
  timestamp: timestamp,
);

class _FakeAttendanceApi extends AttendanceApi {
  _FakeAttendanceApi(this.rows) : super(Dio());

  final List<FakeGpsAttempt> rows;

  @override
  Future<List<FakeGpsAttempt>> getFakeGpsAttempts() async => rows;
}

void main() {
  test('groups repeat students first and counts distinct classes', () {
    final groups = groupFakeGpsByStudent(<FakeGpsAttempt>[
      _attempt(id: '1', studentId: 'stu-2', studentName: 'Ben Cruz'),
      _attempt(id: '2'),
      _attempt(id: '3', sessionId: 's2', timestamp: '2026-12-03T00:00:00.000Z'),
    ]);
    expect(groups.map((group) => group.studentName), <String>[
      'Ana Reyes',
      'Ben Cruz',
    ]);
    expect(groups.first.attempts.first.id, '3');
    expect(groups.first.classCount, 2);
  });

  test('reads the server row and filters like the website', () {
    final row = FakeGpsAttempt.fromJson(<String, dynamic>{
      'id': 'a',
      'sessionId': 's',
      'sectionId': 'sec',
      'studentId': 'stu',
      'studentName': 'Ana Reyes',
      'studentNumber': '2023-0001',
      'subjectName': 'Ethics',
      'sectionLabel': 'Section 1',
      'classDate': '2026-12-01',
      'timestamp': '2026-12-01T00:00:00.000Z',
      'offline': true,
    });
    expect(row.offline, isTrue);
    expect(filterFakeGps(<FakeGpsAttempt>[row], 'ethics'), hasLength(1));
    expect(filterFakeGps(<FakeGpsAttempt>[row], 'nobody'), isEmpty);
  });

  Future<void> pumpScreen(
    WidgetTester tester,
    List<FakeGpsAttempt> rows,
  ) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: <Override>[
          sessionProvider.overrideWith(
            () => FakeSessionController(testFaculty),
          ),
          attendanceApiProvider.overrideWithValue(_FakeAttendanceApi(rows)),
        ],
        child: MaterialApp(
          theme: BrandTheme.light,
          home: const FacultyFakeGpsScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('lists each student with their attempts', (tester) async {
    await pumpScreen(tester, <FakeGpsAttempt>[
      _attempt(id: '1'),
      _attempt(id: '2', sessionId: 's2'),
    ]);
    expect(find.text('Ana Reyes'), findsOneWidget);
    expect(find.text('2 attempts · 2 classes'), findsOneWidget);
    expect(find.text('Networks · Section BSIT 3-1'), findsNWidgets(2));
  });

  testWidgets('says so when nobody faked their location', (tester) async {
    await pumpScreen(tester, const <FakeGpsAttempt>[]);
    expect(find.text('No fake GPS attempts'), findsOneWidget);
  });
}
