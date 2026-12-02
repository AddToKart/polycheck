import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/room_picker.dart';

class FakeRoomsApi extends RoomsApi {
  FakeRoomsApi({
    this.rooms = const <PolyRoom>[],
    this.availability,
    this.availabilityFailure,
  }) : super(Dio());

  final List<PolyRoom> rooms;
  final RoomAvailabilityResult? availability;
  int availabilityCalls = 0;
  String? lastRoomId;
  String? lastExcludeSectionId;
  Object? availabilityFailure;

  @override
  Future<List<PolyRoom>> getRooms({bool includeInactive = false}) async =>
      rooms;

  @override
  Future<List<RoomAvailabilityResult>> getRoomAvailability({
    required String date,
    required String startTime,
    required String endTime,
    String? roomId,
    String? excludeSectionId,
  }) async {
    availabilityCalls += 1;
    lastRoomId = roomId;
    lastExcludeSectionId = excludeSectionId;
    final failure = availabilityFailure;
    if (failure != null) throw failure;
    final result = availability;
    return result == null ? const <RoomAvailabilityResult>[] : [result];
  }
}

const catalogRoom = PolyRoom(
  id: 'rm-1',
  code: 'CCIS Lab 3',
  name: 'Computer Laboratory 3',
  capacity: 40,
);

const otherRoom = PolyRoom(id: 'rm-2', code: 'AVR');

RoomOccupant occupant({
  String subject = 'Software Engineering',
  String section = 'BSIT 3-B',
  String teacher = 'Prof. Cruz',
  bool live = false,
  bool blocking = true,
}) => RoomOccupant(
  startTime: '09:00',
  endTime: '10:30',
  subjectName: subject,
  sectionLabel: section,
  teacherName: teacher,
  live: live,
  sectionId: 'sec-other',
  reserved: blocking,
  blocking: blocking,
);

/// Stateful host so `onChanged` round-trips through the parent like the real
/// screens do (the field renders from `widget.value`).
class _PickerHost extends StatefulWidget {
  const _PickerHost({
    required this.roomsApi,
    this.initialValue = const RoomValue(),
    this.date,
    this.startTime = '09:00',
    this.endTime = '10:30',
    this.excludeSectionId,
    this.onAvailabilityChange,
  });

  final FakeRoomsApi roomsApi;
  final RoomValue initialValue;
  final String? date;
  final String startTime;
  final String endTime;
  final String? excludeSectionId;
  final ValueChanged<RoomAvailabilityInfo>? onAvailabilityChange;

  @override
  State<_PickerHost> createState() => _PickerHostState();
}

class _PickerHostState extends State<_PickerHost> {
  late RoomValue _value = widget.initialValue;
  final List<RoomValue> emitted = <RoomValue>[];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SingleChildScrollView(
        child: RoomPickerField(
          key: const ValueKey('picker'),
          label: 'Room',
          value: _value,
          onChanged: (value) => setState(() {
            emitted.add(value);
            _value = value;
          }),
          onAvailabilityChange: widget.onAvailabilityChange,
          date: widget.date,
          startTime: widget.startTime,
          endTime: widget.endTime,
          excludeSectionId: widget.excludeSectionId,
        ),
      ),
    );
  }
}

Future<ProviderContainer> _pumpPicker(
  WidgetTester tester, {
  required FakeRoomsApi roomsApi,
  RoomValue value = const RoomValue(),
  String? date,
  String startTime = '09:00',
  String endTime = '10:30',
  String? excludeSectionId,
  ValueChanged<RoomAvailabilityInfo>? onAvailabilityChange,
}) async {
  final container = ProviderContainer(
    overrides: <Override>[roomsApiProvider.overrideWithValue(roomsApi)],
  );
  addTearDown(container.dispose);
  await tester.pumpWidget(
    UncontrolledProviderScope(
      container: container,
      child: MaterialApp(
        theme: BrandTheme.light,
        home: _PickerHost(
          roomsApi: roomsApi,
          initialValue: value,
          date: date,
          startTime: startTime,
          endTime: endTime,
          excludeSectionId: excludeSectionId,
          onAvailabilityChange: onAvailabilityChange,
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
  return container;
}

void main() {
  testWidgets('renders the catalog options inside a capped sheet', (
    tester,
  ) async {
    await _pumpPicker(
      tester,
      roomsApi: FakeRoomsApi(rooms: const [catalogRoom, otherRoom]),
    );

    expect(find.text('Select a room…'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('picker')));
    await tester.pumpAndSettle();

    expect(find.text('CCIS Lab 3 — Computer Laboratory 3'), findsOneWidget);
    expect(find.text('AVR'), findsOneWidget);
    expect(find.text('Other — specify manually'), findsOneWidget);
  });

  testWidgets('picking a catalog room emits its code and id', (tester) async {
    await _pumpPicker(
      tester,
      roomsApi: FakeRoomsApi(rooms: const [catalogRoom]),
    );
    await tester.tap(find.byKey(const ValueKey('picker')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('room-option-rm-1')));
    await tester.pumpAndSettle();

    // The field now shows the resolved code instead of the placeholder.
    expect(find.text('Select a room…'), findsNothing);
    expect(find.text('CCIS Lab 3 — Computer Laboratory 3'), findsOneWidget);
    final state = tester.state<_PickerHostState>(find.byType(_PickerHost));
    expect(state.emitted.single.roomId, 'rm-1');
    expect(state.emitted.single.room, 'CCIS Lab 3');
  });

  testWidgets(
    'a window with classes already in the room lists them and asks first',
    (tester) async {
      final today = formatCampusDate();
      await _pumpPicker(
        tester,
        roomsApi: FakeRoomsApi(
          rooms: const [catalogRoom],
          availability: RoomAvailabilityResult(
            roomId: 'rm-1',
            code: 'CCIS Lab 3',
            status: RoomAvailabilityStatus.occupied,
            blocked: true,
            occupants: [
              occupant(),
              occupant(subject: 'Discrete Math'),
            ],
          ),
        ),
        value: const RoomValue(roomId: 'rm-1', room: 'CCIS Lab 3'),
        date: today,
        excludeSectionId: 'sec-own',
      );
      // The 250 ms availability debounce needs fake time to elapse.
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('room-availability-occupied')),
        findsOneWidget,
      );
      expect(find.text('ALREADY SCHEDULED AT THIS TIME'), findsOneWidget);
      expect(
        find.text(
          'You can still use it. You will be asked to confirm, and it is recorded.',
        ),
        findsOneWidget,
      );
      expect(
        find.text('Software Engineering · BSIT 3-B · Prof. Cruz · 09:00–10:30'),
        findsOneWidget,
      );
      expect(
        find.text('Discrete Math · BSIT 3-B · Prof. Cruz · 09:00–10:30'),
        findsOneWidget,
      );
      // A future booking is not live: no LIVE NOW marker.
      expect(find.textContaining('LIVE NOW'), findsNothing);
    },
  );

  testWidgets(
    'a class that is not a reservation is still shown, and the room can be used',
    (tester) async {
      await _pumpPicker(
        tester,
        roomsApi: FakeRoomsApi(
          rooms: const [catalogRoom],
          availability: RoomAvailabilityResult(
            roomId: 'rm-1',
            code: 'CCIS Lab 3',
            status: RoomAvailabilityStatus.occupied,
            occupants: [occupant(blocking: false)],
          ),
        ),
        value: const RoomValue(roomId: 'rm-1', room: 'CCIS Lab 3'),
        date: formatCampusDate(),
      );
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pumpAndSettle();

      expect(find.text('ALREADY SCHEDULED AT THIS TIME'), findsOneWidget);
      expect(find.textContaining('You can still use it'), findsOneWidget);
    },
  );

  testWidgets('a live occupant gets the LIVE NOW marker', (tester) async {
    final today = formatCampusDate();
    await _pumpPicker(
      tester,
      roomsApi: FakeRoomsApi(
        rooms: const [catalogRoom],
        availability: RoomAvailabilityResult(
          roomId: 'rm-1',
          code: 'CCIS Lab 3',
          status: RoomAvailabilityStatus.occupied,
          blocked: true,
          occupants: [occupant(live: true)],
        ),
      ),
      value: const RoomValue(roomId: 'rm-1', room: 'CCIS Lab 3'),
      date: today,
    );
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();

    expect(find.textContaining('· LIVE NOW'), findsOneWidget);
  });

  testWidgets('more than two occupants collapse into a +N line', (
    tester,
  ) async {
    final today = formatCampusDate();
    await _pumpPicker(
      tester,
      roomsApi: FakeRoomsApi(
        rooms: const [catalogRoom],
        availability: RoomAvailabilityResult(
          roomId: 'rm-1',
          code: 'CCIS Lab 3',
          status: RoomAvailabilityStatus.occupied,
          blocked: true,
          occupants: [
            occupant(),
            occupant(subject: 'B'),
            occupant(subject: 'C'),
          ],
        ),
      ),
      value: const RoomValue(roomId: 'rm-1', room: 'CCIS Lab 3'),
      date: today,
    );
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();

    expect(find.textContaining('Software Engineering'), findsOneWidget);
    expect(find.textContaining('Discrete'), findsNothing);
    expect(find.text('+1 more class'), findsOneWidget);
  });

  testWidgets('an available window renders the gold-outline chip', (
    tester,
  ) async {
    final today = formatCampusDate();
    await _pumpPicker(
      tester,
      roomsApi: FakeRoomsApi(
        rooms: const [catalogRoom],
        availability: const RoomAvailabilityResult(
          roomId: 'rm-1',
          code: 'CCIS Lab 3',
          status: RoomAvailabilityStatus.available,
        ),
      ),
      value: const RoomValue(roomId: 'rm-1', room: 'CCIS Lab 3'),
      date: today,
    );
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();

    expect(
      find.byKey(const ValueKey('room-availability-available')),
      findsOneWidget,
    );
    expect(find.text('AVAILABLE'), findsOneWidget);
  });

  testWidgets('an availability failure degrades to status unknown', (
    tester,
  ) async {
    final today = formatCampusDate();
    await _pumpPicker(
      tester,
      roomsApi: FakeRoomsApi(
        rooms: const [catalogRoom],
        availabilityFailure: 'boom',
      ),
      value: const RoomValue(roomId: 'rm-1', room: 'CCIS Lab 3'),
      date: today,
    );
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();

    expect(
      find.byKey(const ValueKey('room-availability-unknown')),
      findsOneWidget,
    );
    expect(find.textContaining('Availability unknown'), findsOneWidget);
  });

  testWidgets(
    'the manual fallback types free text and resolves catalog codes',
    (tester) async {
      final api = FakeRoomsApi(rooms: const [catalogRoom]);
      await _pumpPicker(tester, roomsApi: api, date: formatCampusDate());

      await tester.tap(find.byKey(const ValueKey('picker')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('room-option-custom')));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('room-picker-custom')), findsOneWidget);
      expect(
        find.byKey(const ValueKey('room-picker-back-to-catalog')),
        findsOneWidget,
      );

      // Unmatched free text: no availability check, honest note instead.
      await tester.enterText(
        find.byKey(const ValueKey('room-picker-custom')),
        'Some storeroom',
      );
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pumpAndSettle();
      expect(find.textContaining('Not in the room catalog'), findsOneWidget);
      expect(api.availabilityCalls, 0);

      // Free text that matches a catalog code resolves like a pick.
      await tester.enterText(
        find.byKey(const ValueKey('room-picker-custom')),
        'ccis lab 3',
      );
      // The debounce is scheduled during the build that applies the new value,
      // so one pump builds it and the next elapses past the 250 ms timer.
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pumpAndSettle();
      expect(find.textContaining('Not in the room catalog'), findsNothing);
      expect(api.availabilityCalls, greaterThan(0));
      expect(api.lastRoomId, 'rm-1');
    },
  );

  testWidgets('the picker passes excludeSectionId to availability', (
    tester,
  ) async {
    final api = FakeRoomsApi(
      rooms: const [catalogRoom],
      availability: const RoomAvailabilityResult(
        roomId: 'rm-1',
        code: 'CCIS Lab 3',
        status: RoomAvailabilityStatus.available,
      ),
    );
    final today = formatCampusDate();
    await _pumpPicker(
      tester,
      roomsApi: api,
      value: const RoomValue(roomId: 'rm-1', room: 'CCIS Lab 3'),
      date: today,
      excludeSectionId: 'sec-own',
    );
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();

    expect(api.lastExcludeSectionId, 'sec-own');
  });

  testWidgets('no window means no availability call at all', (tester) async {
    final api = FakeRoomsApi(rooms: const [catalogRoom]);
    await _pumpPicker(
      tester,
      roomsApi: api,
      value: const RoomValue(roomId: 'rm-1', room: 'CCIS Lab 3'),
    );
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();

    expect(api.availabilityCalls, 0);
    expect(
      find.byKey(const ValueKey('room-availability-unknown')),
      findsNothing,
    );
  });
}
