import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/models/attendance_export.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/core/utils/proof_window.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/photo_sessions_screen.dart';

import '../../helpers/auth_harness.dart';

PhotoSession _session(String id, String date, bool online, int photos) =>
    PhotoSession(
      sessionId: id,
      date: date,
      startTime: '09:00',
      endTime: '10:30',
      online: online,
      room: online ? null : 'Lab 1',
      platform: online ? 'Google Meet' : null,
      photoCount: photos,
    );

class _Docs extends DocsApi {
  _Docs() : super(Dio());

  final List<List<String>?> asked = <List<String>?>[];

  @override
  Future<List<PhotoSession>> photoSessions(String sectionId) async =>
      <PhotoSession>[
        _session('online', '2026-10-12', true, 2),
        _session('room', '2026-10-05', false, 3),
        _session('none', '2026-10-01', true, 0),
      ];

  @override
  Future<DocumentDownload> proofPhotos({
    String? sessionId,
    String? sectionId,
    String? subjectId,
    String? from,
    String? to,
    List<String>? sessionIds,
  }) async {
    asked.add(sessionIds);
    // Stops before the share sheet, which has no platform in a widget test.
    throw const ApiRequestError(message: 'No photos found', status: 404);
  }
}

void main() {
  Future<void> pump(WidgetTester tester, _Docs docs) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final container = ProviderContainer(
      overrides: <Override>[
        sessionProvider.overrideWith(() => FakeSessionController(testFaculty)),
        docsApiProvider.overrideWithValue(docs),
      ],
    );
    addTearDown(container.dispose);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: BrandTheme.light,
          home: const PhotoSessionsScreen(sectionId: 'sec-1'),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Finder checkboxOf(String id) => find.descendant(
    of: find.byKey(ValueKey<String>('photo-session-$id')),
    matching: find.byType(Checkbox),
  );

  CampusButton download(WidgetTester tester) => tester.widget<CampusButton>(
    find.byKey(const ValueKey<String>('photo-sessions-download')),
  );

  testWidgets('asks only for the classes ticked, one by one', (tester) async {
    final docs = _Docs();
    await pump(tester, docs);
    expect(download(tester).onPressed, isNull);
    // A class without a photo cannot be ticked, and offers to add proof.
    expect(tester.widget<Checkbox>(checkboxOf('none')).onChanged, isNull);
    expect(find.text('Add proof'), findsOne);

    await tester.tap(checkboxOf('online'));
    await tester.pumpAndSettle();
    expect(download(tester).label, 'Download 1 class (2 photos)');
    await tester.tap(
      find.byKey(const ValueKey<String>('photo-sessions-download')),
    );
    await tester.pumpAndSettle();

    expect(docs.asked.single, <String>['online']);
    expect(find.textContaining('No photos found'), findsOne);
  });

  testWidgets('selects every class with photos of the type shown', (
    tester,
  ) async {
    await pump(tester, _Docs());

    await tester.tap(find.text('Face to face 1'));
    await tester.pumpAndSettle();
    expect(
      find.byKey(const ValueKey<String>('photo-session-online')),
      findsNothing,
    );
    await tester.tap(find.text('Select all with photos'));
    await tester.pumpAndSettle();

    expect(download(tester).label, 'Download 1 class (3 photos)');
  });

  test('the class record is only told about columns that differ', () async {
    final requests = <RequestOptions>[];
    final dio = Dio()
      ..interceptors.add(
        InterceptorsWrapper(
          onRequest: (request, handler) {
            requests.add(request);
            handler.resolve(
              Response<dynamic>(requestOptions: request, data: <int>[1]),
            );
          },
        ),
      );
    final docs = DocsApi(dio);

    await docs.classRecord('sec-1', format: 'csv');
    expect(requests.last.queryParameters.containsKey('layout'), isFalse);
    await docs.classRecord(
      'sec-1',
      format: 'docx',
      layout: ClassRecordLayout.weekDate,
    );
    expect(requests.last.queryParameters['layout'], 'week-date');
    await docs.proofPhotos(sectionId: 'sec-1', sessionIds: <String>['a', 'b']);
    expect(requests.last.queryParameters['sessionIds'], 'a,b');
  });

  test('a professor adds proof on the class day or later, never before', () {
    // 1:00 AM on 2 October on campus is still 1 October in UTC.
    final now = DateTime.utc(2026, 10, 1, 17);
    expect(canProfessorAddProof(date: '2026-10-02', now: now), isTrue);
    expect(canProfessorAddProof(date: '2026-09-01', now: now), isTrue);
    expect(canProfessorAddProof(date: '2026-10-03', now: now), isFalse);
  });
}
