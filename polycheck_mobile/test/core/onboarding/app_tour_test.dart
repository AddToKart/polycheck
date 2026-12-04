import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/onboarding/app_tour_overlay.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';

import '../../helpers/auth_harness.dart';

class MemoryTourStore implements AppTourProgressStore {
  final Map<String, AppTourOutcome> values = <String, AppTourOutcome>{};

  String _key(String userId, AppTourRole role) => '${role.name}:$userId';

  @override
  Future<AppTourOutcome?> read(String userId, AppTourRole role) async =>
      values[_key(userId, role)];

  @override
  Future<void> write(
    String userId,
    AppTourRole role,
    AppTourOutcome outcome,
  ) async {
    values[_key(userId, role)] = outcome;
  }
}

class MemoryWhatsNewStore implements AppWhatsNewStore {
  final Set<String> seenKeys = <String>{};

  @override
  Future<bool> seen(String userId, AppTourRole role) async =>
      seenKeys.contains('${role.name}:$userId');

  @override
  Future<void> markSeen(String userId, AppTourRole role) async {
    seenKeys.add('${role.name}:$userId');
  }
}

void main() {
  test('tour content covers each role, IT steps and what is new', () {
    final studentCopy = studentAppTourSteps
        .map((step) => '${step.title} ${step.description}')
        .join(' ');
    final facultyCopy = facultyAppTourSteps
        .map((step) => '${step.title} ${step.description}')
        .join(' ');

    expect(appTourRoleFor(testStudent), AppTourRole.student);
    expect(appTourRoleFor(testFaculty), AppTourRole.faculty);
    expect(appTourRoleFor(testAdmin), AppTourRole.admin);
    expect(
      appTourStepsFor(AppTourRole.admin).map((step) => step.id),
      contains('admin-settings'),
    );
    expect(
      appTourStepsFor(
        AppTourRole.faculty,
        itCoordinator: true,
      ).map((step) => step.id),
      contains('it-console'),
    );
    expect(
      appWhatsNewFor(AppTourRole.student).map((step) => step.id),
      contains('student-online-classes'),
    );
    expect(studentCopy, contains('offline'));
    expect(studentCopy, contains('QAC'));
    expect(studentCopy, contains('Attendance History'));
    expect(facultyCopy, contains('signed QR'));
    expect(facultyCopy, contains('document exports'));
    expect(facultyCopy, contains('at-risk students'));
  });

  testWidgets(
    'student tour waits for setup, remembers Skip and can be replayed',
    (tester) async {
      final store = MemoryTourStore();

      Future<void> pump({bool blocked = false}) async {
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              sessionProvider.overrideWith(
                () => FakeSessionController(testStudent),
              ),
              appTourProgressStoreProvider.overrideWithValue(store),
            ],
            child: MaterialApp(
              home: AppTourHost(
                blocked: blocked,
                child: const Scaffold(body: Text('Student dashboard')),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
      }

      await pump(blocked: true);
      expect(find.text('Your attendance workspace'), findsNothing);
      await pump();
      expect(find.text('Your attendance workspace'), findsOneWidget);

      await tester.tap(find.text('Skip tour'));
      await tester.pumpAndSettle();
      expect(find.text('Your attendance workspace'), findsNothing);
      expect(store.values['student:${testStudent.id}'], AppTourOutcome.skipped);

      await tester.pumpWidget(const SizedBox.shrink());
      await pump();
      expect(find.text('Your attendance workspace'), findsNothing);

      final host = tester.element(find.byType(AppTourHost));
      ProviderScope.containerOf(
        host,
      ).read(appTourReplayProvider.notifier).request();
      await tester.pumpAndSettle();
      expect(find.text('Your attendance workspace'), findsOneWidget);
    },
  );

  testWidgets('every step keeps Next reachable on a narrow phone', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    AppTourOutcome? outcome;

    await tester.pumpWidget(
      MaterialApp(
        theme: BrandTheme.light,
        home: Stack(
          fit: StackFit.expand,
          children: <Widget>[
            const Scaffold(),
            AppTourOverlay(
              steps: facultyAppTourSteps,
              home: '/',
              navigate: (_) {},
              onExit: (value) async => outcome = value,
            ),
          ],
        ),
      ),
    );

    for (var i = 0; i < facultyAppTourSteps.length; i++) {
      await tester.pumpAndSettle(const Duration(seconds: 1));
      expect(tester.takeException(), isNull, reason: 'step ${i + 1}');
      final last = i == facultyAppTourSteps.length - 1;
      final button = find.text(last ? 'Finish' : 'Next');
      await tester.ensureVisible(button);
      await tester.pumpAndSettle();
      expect(button.hitTestable(), findsOneWidget, reason: 'step ${i + 1}');
      await tester.tap(button);
    }
    await tester.pumpAndSettle();

    expect(outcome, AppTourOutcome.completed);
  });

  testWidgets('someone who finished the tour sees What’s new once', (
    tester,
  ) async {
    final store = MemoryTourStore()
      ..values['student:${testStudent.id}'] = AppTourOutcome.completed;
    final news = MemoryWhatsNewStore();

    Future<void> pump() async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            sessionProvider.overrideWith(
              () => FakeSessionController(testStudent),
            ),
            appTourProgressStoreProvider.overrideWithValue(store),
            appWhatsNewStoreProvider.overrideWithValue(news),
          ],
          child: const MaterialApp(
            home: AppTourHost(child: Scaffold(body: Text('Student dashboard'))),
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    await pump();
    expect(find.text('What’s new in PolyCheck'), findsOneWidget);
    await tester.tap(find.text('Skip tour'));
    await tester.pumpAndSettle();
    expect(news.seenKeys, contains('student:${testStudent.id}'));
    // The main tour's outcome is kept as it was.
    expect(store.values['student:${testStudent.id}'], AppTourOutcome.completed);

    await tester.pumpWidget(const SizedBox.shrink());
    await pump();
    expect(find.text('What’s new in PolyCheck'), findsNothing);
  });

  testWidgets('super admins get their own short tour', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          sessionProvider.overrideWith(() => FakeSessionController(testAdmin)),
          appTourProgressStoreProvider.overrideWithValue(MemoryTourStore()),
          appWhatsNewStoreProvider.overrideWithValue(MemoryWhatsNewStore()),
        ],
        child: const MaterialApp(
          home: AppTourHost(child: Scaffold(body: Text('Admin dashboard'))),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Your administrator console'), findsOneWidget);
  });
}
