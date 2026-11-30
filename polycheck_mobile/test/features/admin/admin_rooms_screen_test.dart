import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/admin/presentation/admin_rooms_screen.dart';

import '../../helpers/auth_harness.dart';

class _FakeRoomsApi extends RoomsApi {
  _FakeRoomsApi({this.deleteError}) : super(Dio());

  final Object? deleteError;
  final List<CreateRoomInput> created = <CreateRoomInput>[];
  final List<(String id, UpdateRoomInput input)> updated =
      <(String id, UpdateRoomInput input)>[];
  final List<String> deleted = <String>[];

  @override
  Future<List<PolyRoom>> getRooms({
    bool includeInactive = false,
  }) async => const [
    PolyRoom(
      id: 'rm-1',
      code: 'CCIS Lab 3',
      name: 'Computer Laboratory 3',
      building: 'Main Building',
      capacity: 40,
      isActive: true,
      sectionCount: 2,
    ),
    PolyRoom(id: 'rm-2', code: 'Old Room', isActive: false, sectionCount: 0),
  ];

  @override
  Future<PolyRoom> createRoom(CreateRoomInput input) async {
    created.add(input);
    return PolyRoom(id: 'rm-new', code: input.code);
  }

  @override
  Future<PolyRoom> updateRoom(
    String id,
    UpdateRoomInput input, {
    bool clearCapacity = false,
  }) async {
    updated.add((id, input));
    return PolyRoom(id: id, code: 'X');
  }

  @override
  Future<void> deleteRoom(String id) async {
    final error = deleteError;
    if (error != null && id == 'rm-1') throw error;
    deleted.add(id);
  }
}

Future<void> _pumpRooms(WidgetTester tester, _FakeRoomsApi api) async {
  tester.view.physicalSize = const Size(1080, 3000);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);

  await tester.pumpWidget(
    ProviderScope(
      overrides: <Override>[
        sessionProvider.overrideWith(() => FakeSessionController(testAdmin)),
        roomsApiProvider.overrideWithValue(api),
      ],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: const AdminRoomsScreen(),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('lists rooms with active/inactive chips and section counts', (
    tester,
  ) async {
    await _pumpRooms(tester, _FakeRoomsApi());

    expect(find.text('CCIS Lab 3 — Computer Laboratory 3'), findsOneWidget);
    expect(
      find.text('Main Building · Capacity 40 · 2 section(s)'),
      findsOneWidget,
    );
    expect(find.text('Active'), findsOneWidget);
    expect(find.text('Inactive'), findsOneWidget);
    expect(find.text('Old Room'), findsOneWidget);
  });

  testWidgets('search filters by code, name, and building', (tester) async {
    await _pumpRooms(tester, _FakeRoomsApi());

    await tester.enterText(
      find.byKey(const ValueKey('admin-room-search')),
      'main building',
    );
    await tester.pumpAndSettle();

    expect(find.text('CCIS Lab 3 — Computer Laboratory 3'), findsOneWidget);
    expect(find.text('Old Room'), findsNothing);
  });

  testWidgets('the create sheet posts the room', (tester) async {
    final api = _FakeRoomsApi();
    await _pumpRooms(tester, api);

    await tester.tap(find.byKey(const ValueKey('admin-room-create')));
    await tester.pumpAndSettle();

    await tester.enterText(
      find.byKey(const ValueKey('admin-room-code')),
      'Room 205',
    );
    await tester.enterText(
      find.byKey(const ValueKey('admin-room-capacity')),
      '30',
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('admin-room-save')));
    await tester.pumpAndSettle();

    expect(api.created, hasLength(1));
    expect(api.created.single.code, 'Room 205');
    expect(api.created.single.capacity, 30);
  });

  testWidgets('a non-numeric capacity is blocked inside the sheet', (
    tester,
  ) async {
    final api = _FakeRoomsApi();
    await _pumpRooms(tester, api);

    await tester.tap(find.byKey(const ValueKey('admin-room-create')));
    await tester.pumpAndSettle();

    await tester.enterText(
      find.byKey(const ValueKey('admin-room-code')),
      'Room 205',
    );
    await tester.enterText(
      find.byKey(const ValueKey('admin-room-capacity')),
      'forty',
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('admin-room-save')));
    await tester.pumpAndSettle();

    expect(find.text('Capacity must be a whole number.'), findsOneWidget);
    expect(api.created, isEmpty);
  });

  testWidgets('deactivate toggles isActive through updateRoom', (tester) async {
    final api = _FakeRoomsApi();
    await _pumpRooms(tester, api);

    await tester.tap(find.byKey(const ValueKey('admin-room-toggle-rm-1')));
    await tester.pumpAndSettle();

    expect(api.updated, hasLength(1));
    expect(api.updated.single.$1, 'rm-1');
    expect(api.updated.single.$2.isActive, isFalse);
  });

  testWidgets('delete removes an unreferenced room', (tester) async {
    final api = _FakeRoomsApi();
    await _pumpRooms(tester, api);

    await tester.tap(find.byKey(const ValueKey('admin-room-delete-rm-2')));
    await tester.pumpAndSettle();

    expect(find.text('Delete Old Room?'), findsOneWidget);
    await tester.tap(find.text('Delete').last);
    await tester.pumpAndSettle();

    expect(api.deleted, ['rm-2']);
  });

  testWidgets('a referenced room 409 suggests deactivating instead', (
    tester,
  ) async {
    final api = _FakeRoomsApi(
      deleteError: const ApiRequestError(
        message: 'Room is still referenced',
        status: 409,
      ),
    );
    await _pumpRooms(tester, api);

    await tester.tap(find.byKey(const ValueKey('admin-room-delete-rm-1')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete').last);
    await tester.pumpAndSettle();

    expect(api.deleted, isEmpty);
    expect(
      find.textContaining('still used by a section or class'),
      findsOneWidget,
    );
  });
}
