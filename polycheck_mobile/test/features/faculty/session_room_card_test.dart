import 'package:flutter/material.dart';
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
  teacherId: 'teacher-1',
);

Future<void> _pump(WidgetTester tester, Session session, DateTime now) =>
    tester.pumpWidget(
      MaterialApp(
        theme: BrandTheme.light,
        home: Scaffold(
          body: SessionRoomCard(session: session, now: now),
        ),
      ),
    );

void main() {
  // 08:00 in Manila on the class date.
  final before = DateTime.utc(2099, 3, 2);

  testWidgets(
    'says the room is scheduled and offers nothing to hold or release',
    (tester) async {
      await _pump(tester, _booked, before);
      expect(find.text('CCIS LAB 1 · SCHEDULED'), findsOne);
      expect(find.byType(CampusButton), findsNothing);
      expect(find.textContaining('Reserve'), findsNothing);
      expect(find.textContaining('Release'), findsNothing);
    },
  );

  testWidgets(
    'says it is in use once the class has started, even after attendance closed',
    (tester) async {
      await _pump(
        tester,
        _booked.copyWith(autoEndAt: '2099-03-02T01:25:00Z'),
        before,
      );
      expect(find.text('CCIS LAB 1 · IN USE'), findsOne);
      expect(find.textContaining('does not free it'), findsOne);
    },
  );

  testWidgets('says it is finished once the class time is over', (
    tester,
  ) async {
    await _pump(tester, _booked, DateTime.utc(2099, 3, 2, 6));
    expect(find.text('CCIS LAB 1 · FINISHED'), findsOne);
  });

  test('the card is only for a listed room', () {
    expect(showsRoomCard(_booked, before), isTrue);
    expect(showsRoomCard(_booked.copyWith(roomId: null), before), isFalse);
    expect(
      showsRoomCard(_booked.copyWith(mode: SessionMode.online), before),
      isFalse,
    );
  });
}
