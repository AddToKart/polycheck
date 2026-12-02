import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/reschedule_sheet.dart';

import '../../helpers/auth_harness.dart';

class _FakeSessionsApi extends SessionsApi {
  _FakeSessionsApi({this.conflictOnFirstSave}) : super(Dio());

  final ApiRequestError? conflictOnFirstSave;
  final List<({String id, String? roomId, bool? allowRoomOverlap})> saved =
      <({String id, String? roomId, bool? allowRoomOverlap})>[];

  @override
  Future<Session> rescheduleSession(
    String sessionId, {
    required String date,
    required String startTime,
    required String endTime,
    required String room,
    String? roomId,
    bool? allowRoomOverlap,
  }) async {
    final conflict = conflictOnFirstSave;
    if (conflict != null && saved.isEmpty) {
      saved.add((
        id: sessionId,
        roomId: roomId,
        allowRoomOverlap: allowRoomOverlap,
      ));
      throw conflict;
    }
    saved.add((
      id: sessionId,
      roomId: roomId,
      allowRoomOverlap: allowRoomOverlap,
    ));
    return Session(
      id: sessionId,
      sectionId: 'sec-1',
      date: date,
      startTime: startTime,
      endTime: endTime,
      room: room,
      teacherId: 'teacher-1',
    );
  }
}

class _FakeRoomsApi extends RoomsApi {
  _FakeRoomsApi({this.occupied = true}) : super(Dio());

  final bool occupied;

  @override
  Future<List<PolyRoom>> getRooms({bool includeInactive = false}) async =>
      const [PolyRoom(id: 'rm-1', code: 'CCIS Lab 3')];

  @override
  Future<List<RoomAvailabilityResult>> getRoomAvailability({
    required String date,
    required String startTime,
    required String endTime,
    String? roomId,
    String? excludeSectionId,
  }) async => [
    RoomAvailabilityResult(
      roomId: 'rm-1',
      code: 'CCIS Lab 3',
      status: occupied
          ? RoomAvailabilityStatus.occupied
          : RoomAvailabilityStatus.available,
      blocked: occupied,
      occupants: occupied
          ? const [
              RoomOccupant(
                startTime: '09:00',
                endTime: '10:30',
                subjectName: 'Discrete Mathematics',
                sectionLabel: 'BSIT 1-A',
                teacherName: 'Prof. Reyes',
                live: false,
                sectionId: 'sec-other',
                reserved: false,
                blocking: true,
              ),
            ]
          : const [],
    ),
  ];
}

/// A week ahead: a class whose day has passed cannot be rescheduled.
final String _classDate = formatCampusDate(
  DateTime.now().add(const Duration(days: 7)),
);

final _session = Session(
  id: 'sess-1',
  sectionId: 'sec-1',
  date: _classDate,
  startTime: '09:00',
  endTime: '10:30',
  room: 'CCIS Lab 3',
  teacherId: 'teacher-1',
);

/// `CampusTextField` renders its label as a sibling `Text`, so
/// `widgetWithText(TextField, …)` cannot match (validation_parity pattern).
Finder _fieldWithLabel(String label) => find.descendant(
  of: find.widgetWithText(CampusTextField, label),
  matching: find.byType(TextField),
);

Future<void> _pumpSheet(
  WidgetTester tester, {
  required _FakeSessionsApi sessionsApi,
  required _FakeRoomsApi roomsApi,
}) async {
  tester.view.physicalSize = const Size(1080, 3000);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);

  await tester.pumpWidget(
    ProviderScope(
      overrides: <Override>[
        sessionProvider.overrideWith(() => FakeSessionController(testFaculty)),
        sessionsApiProvider.overrideWithValue(sessionsApi),
        roomsApiProvider.overrideWithValue(roomsApi),
      ],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: Scaffold(
          body: Builder(
            builder: (context) => Center(
              child: CampusButton(
                label: 'Open',
                onPressed: () => showRescheduleSheet(
                  context,
                  session: _session,
                  label: 'Mon 09:00–10:30',
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
  await tester.tap(find.text('Open'));
  await tester.pumpAndSettle();
  // The picker's availability debounce + deferred report.
  await tester.pump(const Duration(milliseconds: 300));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets(
    'a room another class has asks first, and saves only after the professor confirms',
    (tester) async {
      final sessionsApi = _FakeSessionsApi();
      await _pumpSheet(
        tester,
        sessionsApi: sessionsApi,
        roomsApi: _FakeRoomsApi(),
      );

      expect(find.text('ALREADY SCHEDULED AT THIS TIME'), findsOneWidget);

      // Move the end time so the form registers a change and save unlocks.
      await tester.enterText(_fieldWithLabel('End time'), '12:00');
      await tester.pumpAndSettle();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const ValueKey('reschedule-save')));
      await tester.pumpAndSettle();

      expect(find.text('CCIS Lab 3 is already scheduled'), findsOneWidget);
      // Nothing is sent until the professor chooses.
      expect(sessionsApi.saved, isEmpty);
      await tester.tap(find.byKey(const ValueKey('room-shared-close')));
      await tester.pumpAndSettle();
      expect(sessionsApi.saved, isEmpty);
      // The sheet stays open for another room or time.
      expect(find.text('Reschedule class'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('reschedule-save')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('room-shared-confirm')));
      await tester.pumpAndSettle();

      expect(sessionsApi.saved, hasLength(1));
      expect(sessionsApi.saved.single.allowRoomOverlap, isTrue);
    },
  );

  testWidgets('a raced 409 asks once and resends with the confirmation', (
    tester,
  ) async {
    final sessionsApi = _FakeSessionsApi(
      conflictOnFirstSave: ApiRequestError(
        message: 'CCIS Lab 3 is already scheduled.',
        status: 409,
        code: 'room_conflict',
        conflicts: [
          RoomOverlapConflict(
            roomId: 'rm-1',
            roomCode: 'CCIS Lab 3',
            date: _classDate,
            startTime: '09:00',
            endTime: '10:30',
            subjectName: 'Discrete Mathematics',
            sectionLabel: 'BSIT 1-A',
            teacherName: 'Prof. Reyes',
            live: false,
            sectionId: 'sec-other',
          ),
        ],
      ),
    );
    await _pumpSheet(
      tester,
      sessionsApi: sessionsApi,
      roomsApi: _FakeRoomsApi(occupied: false),
    );

    await tester.enterText(_fieldWithLabel('End time'), '12:00');
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('reschedule-save')));
    await tester.pumpAndSettle();

    expect(find.text('CCIS Lab 3 is already scheduled'), findsOneWidget);
    expect(sessionsApi.saved, hasLength(1));
    await tester.tap(find.byKey(const ValueKey('room-shared-confirm')));
    await tester.pumpAndSettle();
    expect(sessionsApi.saved, hasLength(2));
    expect(sessionsApi.saved.last.allowRoomOverlap, isTrue);
  });

  testWidgets('a free room saves without a confirmation or a reservation', (
    tester,
  ) async {
    final sessionsApi = _FakeSessionsApi();
    await _pumpSheet(
      tester,
      sessionsApi: sessionsApi,
      roomsApi: _FakeRoomsApi(occupied: false),
    );

    // Move the end time so the form registers a change and save unlocks.
    await tester.enterText(_fieldWithLabel('End time'), '12:00');
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('reschedule-save')));
    await tester.pumpAndSettle();

    expect(sessionsApi.saved, hasLength(1));
    expect(sessionsApi.saved.single.allowRoomOverlap, isNull);
  });
}
