import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/session_create_screen.dart';

import '../../helpers/auth_harness.dart';

class _FakeSubjectsApi extends SubjectsApi {
  _FakeSubjectsApi() : super(Dio());

  @override
  Future<List<Subject>> getSubjects() async => const [
    Subject(id: 'subj-1', name: 'Software Engineering', code: 'COMP 20043'),
  ];
}

class _FakeSectionsApi extends SectionsApi {
  _FakeSectionsApi() : super(Dio());

  @override
  Future<List<Section>> getSections({String? subjectId}) async => const [
    Section(
      id: 'sec-1',
      subjectId: 'subj-1',
      section: '3-B',
      course: 'BSIT',
      room: 'CCIS Lab 3',
      semester: '1st Semester AY 2026-2027',
      teacherId: 'teacher-1',
      teacherName: 'Prof. Juan Dela Cruz',
    ),
  ];
}

class _FakeSettingsApi extends SettingsApi {
  _FakeSettingsApi() : super(Dio());

  @override
  Future<List<AppSetting>> getSettings() async => const <AppSetting>[];
}

class _FakeSessionsApi extends SessionsApi {
  _FakeSessionsApi({this.conflictOnFirstCreate}) : super(Dio());

  /// When set, the first create call throws the recorded 409 room_conflict.
  final ApiRequestError? conflictOnFirstCreate;
  final List<CreateSessionInput> created = <CreateSessionInput>[];

  @override
  Future<List<Session>> getSessions({String? sectionId}) async =>
      const <Session>[];

  @override
  Future<Session> createSession(CreateSessionInput input) async {
    final conflict = conflictOnFirstCreate;
    if (conflict != null && created.isEmpty) {
      created.add(input);
      throw conflict;
    }
    created.add(input);
    return Session(
      id: 'sess-new',
      sectionId: input.sectionId,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      teacherId: 'teacher-1',
    );
  }
}

class _FakeRoomsApi extends RoomsApi {
  _FakeRoomsApi({this.occupied = true, this.reserved = true}) : super(Dio());

  final bool occupied;
  final bool reserved;

  @override
  Future<List<PolyRoom>> getRooms({bool includeInactive = false}) async =>
      const [
        PolyRoom(id: 'rm-1', code: 'CCIS Lab 3', name: 'Computer Laboratory 3'),
      ];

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
      blocked: occupied && reserved,
      occupants: occupied
          ? [
              RoomOccupant(
                startTime: '09:00',
                endTime: '10:30',
                subjectName: 'Discrete Mathematics',
                sectionLabel: 'BSIT 1-A',
                teacherName: 'Prof. Reyes',
                live: false,
                sectionId: 'sec-other',
                reserved: reserved,
                blocking: reserved,
              ),
            ]
          : const [],
    ),
  ];
}

Future<void> _pumpCreateScreen(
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
        subjectsApiProvider.overrideWithValue(_FakeSubjectsApi()),
        sectionsApiProvider.overrideWithValue(_FakeSectionsApi()),
        settingsApiProvider.overrideWithValue(_FakeSettingsApi()),
        sessionsApiProvider.overrideWithValue(sessionsApi),
        roomsApiProvider.overrideWithValue(roomsApi),
      ],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: const SessionCreateScreen(initialSectionId: 'sec-1'),
      ),
    ),
  );
  await tester.pumpAndSettle();
  // The room picker's availability debounce (250 ms) + the deferred report
  // need one more timed pump to land the occupied state.
  await tester.pump(const Duration(milliseconds: 300));
  await tester.pumpAndSettle();
}

void main() {
  const reserveSwitch = ValueKey<String>('reserve-room');

  testWidgets('an available room is reserved unless switched off', (
    tester,
  ) async {
    final sessionsApi = _FakeSessionsApi();
    await _pumpCreateScreen(
      tester,
      sessionsApi: sessionsApi,
      roomsApi: _FakeRoomsApi(occupied: false),
    );

    await tester.tap(find.text('Create session'));
    await tester.pumpAndSettle();

    expect(sessionsApi.created.single.reserveRoom, isTrue);
    // The section's room arrives as free text; the server resolves it to the
    // catalog room and writes both columns.
    expect(sessionsApi.created.single.roomId, isNull);
    expect(sessionsApi.created.single.room, 'CCIS Lab 3');
  });

  testWidgets('the reservation can be switched off', (tester) async {
    final sessionsApi = _FakeSessionsApi();
    await _pumpCreateScreen(
      tester,
      sessionsApi: sessionsApi,
      roomsApi: _FakeRoomsApi(occupied: false),
    );

    await tester.ensureVisible(find.byKey(reserveSwitch));
    await tester.tap(find.byKey(reserveSwitch));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Create session'));
    await tester.pumpAndSettle();

    expect(sessionsApi.created.single.reserveRoom, isFalse);
  });

  testWidgets('a reserved time cannot be submitted', (tester) async {
    final sessionsApi = _FakeSessionsApi();
    await _pumpCreateScreen(
      tester,
      sessionsApi: sessionsApi,
      roomsApi: _FakeRoomsApi(),
    );

    // The picker chip already shows the reservation.
    expect(find.text('RESERVED AT THIS TIME'), findsOneWidget);
    expect(
      find.textContaining('Discrete Mathematics · BSIT 1-A · Prof. Reyes'),
      findsOneWidget,
    );

    await tester.tap(find.text('Create session'));
    await tester.pumpAndSettle();

    expect(find.text('CCIS Lab 3 is reserved'), findsOneWidget);
    expect(find.text('Use anyway'), findsNothing);
    await tester.tap(find.byKey(const ValueKey('room-taken-close')));
    await tester.pumpAndSettle();
    expect(sessionsApi.created, isEmpty);
  });

  testWidgets('a class that did not reserve the room is not in the way', (
    tester,
  ) async {
    final sessionsApi = _FakeSessionsApi();
    await _pumpCreateScreen(
      tester,
      sessionsApi: sessionsApi,
      roomsApi: _FakeRoomsApi(reserved: false),
    );

    await tester.tap(find.text('Create session'));
    await tester.pumpAndSettle();

    expect(sessionsApi.created, hasLength(1));
  });

  testWidgets('a raced 409 shows the reservation and sends nothing more', (
    tester,
  ) async {
    final sessionsApi = _FakeSessionsApi(
      conflictOnFirstCreate: const ApiRequestError(
        message: 'CCIS Lab 3 is reserved.',
        status: 409,
        code: 'room_conflict',
        conflicts: [
          RoomOverlapConflict(
            roomId: 'rm-1',
            roomCode: 'CCIS Lab 3',
            date: '2026-12-01',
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
    await _pumpCreateScreen(
      tester,
      sessionsApi: sessionsApi,
      roomsApi: _FakeRoomsApi(occupied: false),
    );

    await tester.tap(find.text('Create session'));
    await tester.pumpAndSettle();

    expect(find.text('CCIS Lab 3 is reserved'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('room-taken-close')));
    await tester.pumpAndSettle();
    expect(sessionsApi.created, hasLength(1));
  });

  testWidgets('online mode takes a meeting instead of a room', (tester) async {
    final sessionsApi = _FakeSessionsApi();
    await _pumpCreateScreen(
      tester,
      sessionsApi: sessionsApi,
      roomsApi: _FakeRoomsApi(),
    );

    expect(find.byKey(const ValueKey('session-room')), findsOneWidget);

    await tester.tap(find.text('Online'));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('session-room')), findsNothing);
    expect(find.byKey(reserveSwitch), findsNothing);

    await tester.enterText(
      find.descendant(
        of: find.byKey(const ValueKey<String>('meeting-link')),
        matching: find.byType(TextField),
      ),
      'https://zoom.us/j/123',
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Create session'));
    await tester.pumpAndSettle();

    final created = sessionsApi.created.single;
    expect(created.mode, SessionMode.online);
    expect(created.room, isNull);
    expect(created.roomId, isNull);
    expect(created.reserveRoom, isNull);
    expect(created.geofence, isNull);
    expect(created.meetingLink, 'https://zoom.us/j/123');
    expect(created.onlinePlatform, 'Zoom');
  });

  testWidgets('the room field keeps its manual fallback', (tester) async {
    await _pumpCreateScreen(
      tester,
      sessionsApi: _FakeSessionsApi(),
      roomsApi: _FakeRoomsApi(occupied: false),
    );

    // The section's prefilled room string starts in manual mode so the
    // teacher sees what is set (web RoomSelect parity).
    expect(find.byKey(const ValueKey('room-picker-custom')), findsOneWidget);
    expect(find.text('CCIS Lab 3'), findsOneWidget);

    // The catalog stays one tap away.
    await tester.tap(find.byKey(const ValueKey('room-picker-back-to-catalog')));
    await tester.pumpAndSettle();
    expect(find.text('Select a room…'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('session-room')));
    await tester.pumpAndSettle();
    expect(find.text('Other — specify manually'), findsOneWidget);
    expect(find.text('CCIS Lab 3 — Computer Laboratory 3'), findsOneWidget);
  });
}
