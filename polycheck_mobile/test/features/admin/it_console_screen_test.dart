import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_providers.dart';
import 'package:polycheck_mobile/src/core/api/it_api.dart';
import 'package:polycheck_mobile/src/core/models/user.dart';
import 'package:polycheck_mobile/src/core/providers/session_provider.dart';
import 'package:polycheck_mobile/src/core/theme/brand_theme.dart';
import 'package:polycheck_mobile/src/features/admin/domain/it_console_copy.dart';
import 'package:polycheck_mobile/src/features/admin/presentation/it_console_screen.dart';

import '../../helpers/auth_harness.dart';

const _coordinator = User(
  id: 'it-1',
  fullName: 'Ivy IT',
  role: UserRole.teacher,
  isItCoordinator: true,
);

const _student = ItAccount(
  id: 'stu-1',
  fullName: 'Ana Reyes',
  role: 'student',
  isActive: true,
  activeSessions: 2,
  protected: false,
  studentId: '2026-00001-SM-0',
  program: 'BSIT',
  mustChangePassword: true,
  mobileSessions: 1,
  webSessions: 1,
);

class _FakeItApi extends ItApi {
  _FakeItApi() : super(Dio());

  final List<Map<String, String?>> accountQueries = <Map<String, String?>>[];

  @override
  Future<ItOverview> overview() async => const ItOverview(
    accountsTotal: 46,
    students: 40,
    professors: 5,
    disabled: 3,
    mustChangePassword: 2,
    invited: 1,
    staffWithoutTwoStep: 4,
    sessionsTotal: 12,
    peopleSignedIn: 9,
    mobileSessions: 7,
    webSessions: 5,
    startedLast24h: 4,
    twoStepLockouts24h: 0,
    actionsLast7Days: 6,
  );

  @override
  Future<ItPage<ItAccount>> accounts({
    String? q,
    String? role,
    String? status,
    String? signedIn,
    String? twoStep,
    String? setup,
    String? program,
    String? sort,
    int page = 1,
    int pageSize = 20,
  }) async {
    accountQueries.add(<String, String?>{'status': status, 'setup': setup});
    return const ItPage<ItAccount>(<ItAccount>[_student], 1);
  }

  @override
  Future<ItAccountDetail> account(String id) async => const ItAccountDetail(
    account: _student,
    sessions: <ItSession>[
      ItSession(
        id: 'sess-1',
        userId: 'stu-1',
        userName: 'Ana Reyes',
        userRole: 'student',
        deviceKind: 'mobile',
        deviceLabel: 'PolyCheck app on Android',
        createdAt: '2026-12-04T00:00:00.000Z',
        lastActiveAt: '2026-12-04T00:00:00.000Z',
        expiresAt: '2026-12-11T00:00:00.000Z',
        current: false,
        protected: false,
      ),
    ],
    history: <ItHistoryEntry>[
      ItHistoryEntry(
        id: 'h1',
        label: 'IT issued a temporary password',
        at: '2026-12-03T00:00:00.000Z',
        bySelf: false,
        actorName: 'Ivy IT',
        reason: 'Forgot password',
      ),
    ],
  );
}

void main() {
  Future<_FakeItApi> pump(WidgetTester tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.5;
    addTearDown(tester.view.reset);
    final api = _FakeItApi();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          sessionProvider.overrideWith(
            () => FakeSessionController(_coordinator),
          ),
          itApiProvider.overrideWithValue(api),
        ],
        child: MaterialApp(
          theme: BrandTheme.light,
          home: const ItConsoleScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    return api;
  }

  testWidgets('describes each account and filters from a figure', (
    tester,
  ) async {
    final api = await pump(tester);
    expect(find.text('Ana Reyes'), findsOneWidget);
    expect(find.text('MUST CHANGE PASSWORD'), findsOneWidget);
    expect(find.textContaining('1 phone and 1 browser'), findsOneWidget);

    await tester.tap(find.text('Disabled'));
    await tester.pumpAndSettle();
    expect(api.accountQueries.last['status'], 'disabled');
  });

  testWidgets('opens one account with its devices and history', (tester) async {
    await pump(tester);
    await tester.tap(find.byKey(const ValueKey('it-account-stu-1')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('it-account-sheet')), findsOneWidget);
    expect(find.text('PolyCheck app on Android'), findsOneWidget);
    expect(find.text('IT issued a temporary password'), findsOneWidget);
    expect(find.text('“Forgot password”'), findsOneWidget);
  });

  test('plain wording for devices and times', () {
    expect(itDevicesSentence(_student), 'Signed in on 1 phone and 1 browser');
    final now = DateTime.utc(2026, 12, 4, 12);
    expect(itTimeAgo('2026-12-04T11:55:00Z', now), '5 min ago');
    expect(itTimeAgo('2026-12-02T12:00:00Z', now), '2 days ago');
    expect(itTimeAgo('2026-12-06T12:00:00Z', now), 'in 2 days');
    expect(
      itAccountBadges(_student, now).map((badge) => badge.label),
      contains('Must change password'),
    );
  });
}
