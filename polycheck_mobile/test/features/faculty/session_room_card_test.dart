import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/session_room_card.dart';

const _booked = Session(
  id: 'sess-1',
  sectionId: 'sec-1',
  date: '2099-03-02',
  startTime: '09:00',
  endTime: '12:00',
  room: 'CCIS Lab 1',
  roomId: 'rm-1',
  roomReserved: true,
  teacherId: 'teacher-1',
);

class _SessionsApi extends SessionsApi {
  _SessionsApi({this.error}) : super(Dio());

  final ApiRequestError? error;
  final List<bool> changes = <bool>[];

  @override
  Future<Session> setRoomReservation(
    String sessionId, {
    required bool reserved,
  }) async {
    final failure = error;
    if (failure != null) throw failure;
    changes.add(reserved);
    return _booked.copyWith(
      roomReleasedAt: reserved ? null : '2099-03-02T01:00:00Z',
    );
  }
}

Future<List<Session>> _pump(
  WidgetTester tester,
  _SessionsApi api,
  Session session,
) async {
  final updates = <Session>[];
  await tester.pumpWidget(
    ProviderScope(
      overrides: <Override>[sessionsApiProvider.overrideWithValue(api)],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: Scaffold(
          body: SessionRoomCard(session: session, onChanged: updates.add),
        ),
      ),
    ),
  );
  return updates;
}

void main() {
  const release = ValueKey<String>('room-release');
  const reserve = ValueKey<String>('room-reserve');

  testWidgets('releasing asks first', (tester) async {
    final api = _SessionsApi();
    final updates = await _pump(tester, api, _booked);
    expect(find.text('CCIS LAB 1 IS RESERVED'), findsOne);
    expect(find.byKey(reserve), findsNothing);

    await tester.tap(find.byKey(release));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Keep the room'));
    await tester.pumpAndSettle();
    expect(api.changes, isEmpty);

    await tester.tap(find.byKey(release));
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const ValueKey<String>('room-release-confirm')),
    );
    await tester.pumpAndSettle();

    expect(api.changes, <bool>[false]);
    expect(updates.single.roomReleasedAt, isNotNull);
  });

  testWidgets('a released room can be reserved again, or says why not', (
    tester,
  ) async {
    final api = _SessionsApi(
      error: const ApiRequestError(
        message: 'CCIS Lab 1 is reserved by Prof. Santos.',
        status: 409,
      ),
    );
    await _pump(
      tester,
      api,
      _booked.copyWith(roomReleasedAt: '2099-03-02T01:00:00Z'),
    );
    expect(find.text('CCIS LAB 1 IS RELEASED'), findsOne);
    expect(find.byKey(release), findsNothing);

    await tester.tap(find.byKey(reserve));
    await tester.pumpAndSettle();

    expect(find.text('CCIS Lab 1 is reserved by Prof. Santos.'), findsOne);
  });

  test('the card is only for a listed room whose time is not over', () {
    // 08:00 in Manila on the class date.
    final before = DateTime.utc(2099, 3, 2);
    expect(showsRoomCard(_booked, before), isTrue);
    expect(showsRoomCard(_booked, DateTime.utc(2099, 3, 2, 4)), isFalse);
    expect(showsRoomCard(_booked.copyWith(roomId: null), before), isFalse);
    expect(
      showsRoomCard(_booked.copyWith(mode: SessionMode.online), before),
      isFalse,
    );
  });
}
