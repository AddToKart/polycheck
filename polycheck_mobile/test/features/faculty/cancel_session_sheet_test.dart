import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/cancel_session_sheet.dart';

import '../../helpers/auth_harness.dart';

class _FakeSessionsApi extends SessionsApi {
  _FakeSessionsApi({this.error}) : super(Dio());

  final ApiRequestError? error;
  final List<(String, String)> cancelled = <(String, String)>[];

  @override
  Future<void> cancelSession(String sessionId, {required String reason}) async {
    final failure = error;
    if (failure != null) throw failure;
    cancelled.add((sessionId, reason));
  }
}

const _session = Session(
  id: 'sess-1',
  sectionId: 'sec-1',
  date: '2099-03-02',
  startTime: '09:00',
  endTime: '10:30',
  room: 'CCIS Lab 3',
  teacherId: 'teacher-1',
);

Future<List<bool>> _open(WidgetTester tester, _FakeSessionsApi api) async {
  final results = <bool>[];
  tester.view.physicalSize = const Size(1080, 3000);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  await tester.pumpWidget(
    ProviderScope(
      overrides: <Override>[
        sessionProvider.overrideWith(() => FakeSessionController(testFaculty)),
        sessionsApiProvider.overrideWithValue(api),
      ],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: Scaffold(
          body: Builder(
            builder: (context) => Center(
              child: CampusButton(
                label: 'Open',
                onPressed: () async => results.add(
                  await showCancelSessionSheet(
                    context,
                    session: _session,
                    label: 'Networks · BSIT 3-1',
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  await tester.tap(find.text('Open'));
  await tester.pumpAndSettle();
  return results;
}

Finder get _reasonField => find.descendant(
  of: find.byKey(const ValueKey<String>('cancel-reason')),
  matching: find.byType(TextField),
);

void main() {
  test('a reason needs 5 to 300 real characters', () {
    expect(cancelReasonIssue(''), isNotNull);
    expect(cancelReasonIssue('      '), isNotNull);
    expect(cancelReasonIssue('no'), isNotNull);
    expect(cancelReasonIssue('Seminar'), isNull);
    expect(cancelReasonIssue('x' * 300), isNull);
    expect(cancelReasonIssue('x' * 301), isNotNull);
  });

  testWidgets('will not send without a reason, and says why', (tester) async {
    final api = _FakeSessionsApi();
    await _open(tester, api);

    await tester.tap(find.byKey(const ValueKey<String>('cancel-save')));
    await tester.pumpAndSettle();

    expect(api.cancelled, isEmpty);
    expect(find.textContaining('Say why the class is cancelled'), findsOne);
  });

  testWidgets('sends the trimmed reason and closes as cancelled', (
    tester,
  ) async {
    final api = _FakeSessionsApi();
    final results = await _open(tester, api);

    await tester.enterText(_reasonField, '  Professor at a seminar ');
    await tester.tap(find.byKey(const ValueKey<String>('cancel-save')));
    await tester.pumpAndSettle();

    expect(api.cancelled, <(String, String)>[
      ('sess-1', 'Professor at a seminar'),
    ]);
    expect(results, <bool>[true]);
  });

  testWidgets('keeps the sheet open and says why when the server refuses', (
    tester,
  ) async {
    final api = _FakeSessionsApi(
      error: const ApiRequestError(
        message: 'This class has just started and can no longer be cancelled.',
        status: 409,
      ),
    );
    final results = await _open(tester, api);

    await tester.enterText(_reasonField, 'Seminar today');
    await tester.tap(find.byKey(const ValueKey<String>('cancel-save')));
    await tester.pumpAndSettle();

    expect(find.textContaining('can no longer be cancelled'), findsOne);
    expect(results, isEmpty);
  });

  testWidgets('keeping the class sends nothing', (tester) async {
    final api = _FakeSessionsApi();
    final results = await _open(tester, api);

    await tester.tap(find.text('Keep the class'));
    await tester.pumpAndSettle();

    expect(api.cancelled, isEmpty);
    expect(results, <bool>[false]);
  });
}
