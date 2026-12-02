import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/room_swap_panel.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/swap_room_sheet.dart';

import '../../helpers/auth_harness.dart';

const _mine = RoomSwapSide(
  sessionId: 'sess-a',
  subjectName: 'Networks',
  sectionLabel: 'BSIT 3-1',
  teacherName: 'Prof. A',
  date: '2099-03-02',
  startTime: '09:00',
  endTime: '10:30',
  roomId: 'room-x',
  room: 'Lab X',
);
const _theirs = RoomSwapSide(
  sessionId: 'sess-b',
  subjectName: 'Databases',
  sectionLabel: 'BSCS 2-2',
  teacherName: 'Prof. B',
  date: '2099-03-02',
  startTime: '10:00',
  endTime: '11:30',
  roomId: 'room-y',
  room: 'Lab Y',
);

RoomSwapRequest _request({
  String id = 'swap-1',
  RoomSwapStatus status = RoomSwapStatus.pending,
  bool incoming = true,
}) => RoomSwapRequest(
  id: id,
  status: status,
  incoming: incoming,
  mine: _mine,
  theirs: _theirs,
  expiresAt: '2099-03-02T01:00:00.000Z',
);

class _FakeRoomsApi extends RoomsApi {
  _FakeRoomsApi({
    this.candidates = const <RoomSwapSide>[_theirs],
    this.requests = const <RoomSwapRequest>[],
    this.error,
  }) : super(Dio());

  final List<RoomSwapSide> candidates;
  List<RoomSwapRequest> requests;
  final ApiRequestError? error;
  final List<(String, String)> asked = <(String, String)>[];
  final List<(String, String)> answered = <(String, String)>[];

  @override
  Future<List<RoomSwapSide>> getRoomSwapCandidates(String sessionId) async =>
      candidates;

  @override
  Future<List<RoomSwapRequest>> getRoomSwaps() async => requests;

  @override
  Future<RoomSwapRequest> requestRoomSwap(
    String sessionId,
    String targetSessionId,
  ) async {
    final failure = error;
    if (failure != null) throw failure;
    asked.add((sessionId, targetSessionId));
    return _request(incoming: false);
  }

  @override
  Future<RoomSwapRequest> answerRoomSwap(String id, String action) async {
    final failure = error;
    if (failure != null) throw failure;
    answered.add((id, action));
    requests = const <RoomSwapRequest>[];
    return _request(status: RoomSwapStatus.accepted);
  }
}

const _session = Session(
  id: 'sess-a',
  sectionId: 'sec-1',
  date: '2099-03-02',
  startTime: '09:00',
  endTime: '10:30',
  room: 'Lab X',
  roomId: 'room-x',
  teacherId: 'teacher-1',
);

Future<void> _pump(WidgetTester tester, _FakeRoomsApi api, Widget child) async {
  tester.view.physicalSize = const Size(1080, 3000);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  await tester.pumpWidget(
    ProviderScope(
      overrides: <Override>[
        sessionProvider.overrideWith(() => FakeSessionController(testFaculty)),
        roomsApiProvider.overrideWithValue(api),
      ],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: Scaffold(body: SingleChildScrollView(child: child)),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  group('RoomSwapRequest parsing', () {
    test('reads the shape the server sends', () {
      final parsed = RoomSwapRequest.fromJson(<String, dynamic>{
        'id': 'swap-1',
        'status': 'accepted',
        'direction': 'incoming',
        'expiresAt': '2099-03-02T01:00:00.000Z',
        'mine': <String, dynamic>{
          'sessionId': 'a',
          'subjectName': 'Networks',
          'sectionLabel': 'BSIT 3-1',
          'teacherName': 'Prof. A',
          'date': '2099-03-02',
          'startTime': '09:00',
          'endTime': '10:30',
          'roomId': 'room-x',
          'room': 'Lab X',
        },
        'theirs': <String, dynamic>{
          'sessionId': 'b',
          'date': '2099-03-02',
          'startTime': '10:00',
          'endTime': '11:30',
        },
      });
      expect(parsed.status, RoomSwapStatus.accepted);
      expect(parsed.incoming, isTrue);
      expect(parsed.mine.summary, 'Networks · BSIT 3-1 · Lab X');
      expect(parsed.theirs.room, '');
    });

    test('an unknown status degrades to pending instead of failing', () {
      expect(RoomSwapStatus.parse('something-new'), RoomSwapStatus.pending);
    });
  });

  group('swap sheet', () {
    Future<List<bool>> open(WidgetTester tester, _FakeRoomsApi api) async {
      final results = <bool>[];
      await _pump(
        tester,
        api,
        Builder(
          builder: (context) => CampusButton(
            label: 'Open',
            onPressed: () async => results.add(
              await showSwapRoomSheet(
                context,
                session: _session,
                label: 'Networks · BSIT 3-1',
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();
      return results;
    }

    testWidgets(
      'lists the classes that could swap, and sends nothing until one is chosen',
      (tester) async {
        final api = _FakeRoomsApi();
        final results = await open(tester, api);

        expect(find.text('Databases · BSCS 2-2'), findsOne);
        expect(find.text('IN LAB Y'), findsOne);
        final send = find.byKey(const ValueKey<String>('swap-send'));
        await tester.tap(send);
        await tester.pumpAndSettle();
        expect(api.asked, isEmpty);

        await tester.tap(
          find.byKey(const ValueKey<String>('swap-candidate-sess-b')),
        );
        await tester.pumpAndSettle();
        await tester.tap(send);
        await tester.pumpAndSettle();

        expect(api.asked, <(String, String)>[('sess-a', 'sess-b')]);
        expect(results, <bool>[true]);
      },
    );

    testWidgets('says so when nobody has a class to swap with', (tester) async {
      await open(tester, _FakeRoomsApi(candidates: const <RoomSwapSide>[]));
      expect(find.textContaining('No other professor has a class'), findsOne);
    });

    testWidgets('keeps the sheet open and says why when the server refuses', (
      tester,
    ) async {
      final api = _FakeRoomsApi(
        error: const ApiRequestError(
          message: 'One of these classes already has a room swap waiting.',
          status: 409,
        ),
      );
      final results = await open(tester, api);
      await tester.tap(
        find.byKey(const ValueKey<String>('swap-candidate-sess-b')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey<String>('swap-send')));
      await tester.pumpAndSettle();

      expect(find.textContaining('already has a room swap'), findsOne);
      expect(results, isEmpty);
    });
  });

  group('swap panel', () {
    testWidgets('is hidden when there is nothing to answer', (tester) async {
      await _pump(tester, _FakeRoomsApi(), const RoomSwapPanel());
      expect(
        find.byKey(const ValueKey<String>('room-swap-panel')),
        findsNothing,
      );
    });

    testWidgets(
      'shows which rooms trade places, and accepting reports a swap',
      (tester) async {
        final api = _FakeRoomsApi(requests: [_request()]);
        var swapped = 0;
        await _pump(tester, api, RoomSwapPanel(onSwapped: () => swapped++));

        expect(find.text('Prof. B asks to swap rooms'), findsOne);
        expect(
          find.textContaining(
            'Your class: Networks · BSIT 3-1 · Lab X → Lab Y',
          ),
          findsOne,
        );
        expect(
          find.textContaining(
            'Their class: Databases · BSCS 2-2 · Lab Y → Lab X',
          ),
          findsOne,
        );

        await tester.tap(
          find.byKey(const ValueKey<String>('swap-accept-swap-1')),
        );
        await tester.pumpAndSettle();

        expect(api.answered, <(String, String)>[('swap-1', 'accept')]);
        expect(swapped, 1);
      },
    );

    testWidgets('declining changes no room', (tester) async {
      final api = _FakeRoomsApi(requests: [_request()]);
      var swapped = 0;
      await _pump(tester, api, RoomSwapPanel(onSwapped: () => swapped++));

      await tester.tap(
        find.byKey(const ValueKey<String>('swap-decline-swap-1')),
      );
      await tester.pumpAndSettle();

      expect(api.answered, <(String, String)>[('swap-1', 'decline')]);
      expect(swapped, 0);
    });

    testWidgets(
      'the professor who asked can withdraw, and answered ones are listed',
      (tester) async {
        final api = _FakeRoomsApi(
          requests: [
            _request(incoming: false),
            _request(
              id: 'swap-0',
              status: RoomSwapStatus.declined,
              incoming: false,
            ),
          ],
        );
        await _pump(tester, api, const RoomSwapPanel());

        expect(find.text('You asked Prof. B to swap rooms'), findsOne);
        expect(
          find.textContaining('DECLINED · Networks with Prof. B'),
          findsOne,
        );
        await tester.tap(
          find.byKey(const ValueKey<String>('swap-cancel-swap-1')),
        );
        await tester.pumpAndSettle();
        expect(api.answered, <(String, String)>[('swap-1', 'cancel')]);
      },
    );

    testWidgets('shows why an answer was refused', (tester) async {
      final api = _FakeRoomsApi(
        requests: [_request()],
        error: const ApiRequestError(
          message: 'One of the classes changed rooms since this was asked.',
          status: 409,
        ),
      );
      await _pump(tester, api, const RoomSwapPanel());
      await tester.tap(
        find.byKey(const ValueKey<String>('swap-accept-swap-1')),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('changed rooms'), findsOne);
    });
  });
}
