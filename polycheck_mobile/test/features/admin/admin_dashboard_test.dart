import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_providers.dart';
import 'package:polycheck_mobile/src/core/api/dashboard_api.dart';
import 'package:polycheck_mobile/src/core/models/admin_monitoring.dart';
import 'package:polycheck_mobile/src/core/models/dashboard.dart';
import 'package:polycheck_mobile/src/core/models/user.dart';
import 'package:polycheck_mobile/src/core/providers/session_provider.dart';
import 'package:polycheck_mobile/src/core/theme/brand_theme.dart';
import 'package:polycheck_mobile/src/features/admin/presentation/admin_dashboard_screen.dart';
import 'package:polycheck_mobile/src/features/surface/presentation/widgets/sign_out_tile.dart';

import '../../helpers/auth_harness.dart';

class FakeDashboardApi extends DashboardApi {
  FakeDashboardApi(this.overview) : super(Dio());

  final AdminOverview overview;

  @override
  Future<AdminOverview> getAdminOverview() async => overview;
}

const overview = AdminOverview(
  scope: AdminScopeKind.institution,
  counts: AdminOverviewCounts(
    activeFaculty: 12,
    disabledFaculty: 1,
    activeStudents: 340,
    disabledStudents: 4,
    activeSessions: 3,
    pendingDisputes: 2,
  ),
  health: AdminOverviewHealth(
    status: AdminOverviewHealthStatus.ok,
    timestamp: '2026-11-10T08:00:00Z',
    database: true,
    redis: true,
  ),
);

const plainTeacher = User(
  id: 'teacher',
  fullName: 'Plain Teacher',
  role: UserRole.teacher,
  department: 'CCIS',
);

Future<void> pumpDashboard(
  WidgetTester tester, {
  required User? user,
  AdminOverview? data = overview,
}) async {
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        sessionProvider.overrideWith(() => FakeSessionController(user)),
        dashboardApiProvider.overrideWithValue(
          FakeDashboardApi(data ?? overview),
        ),
      ],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: const AdminDashboardScreen(),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

/// The page itself; the class tabs scroll sideways inside it.
final Finder _page = find.byType(Scrollable).first;

void main() {
  testWidgets('renders counts, health, and console entries', (tester) async {
    await pumpDashboard(tester, user: testAdmin);

    expect(find.text('Monitoring'), findsOneWidget);
    expect(find.text('Institution scope'), findsOneWidget);
    expect(find.text('Classes running now'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('ACTIVE FACULTY'),
      250,
      scrollable: _page,
    );
    expect(find.text('12'), findsOneWidget);
    expect(find.text('340'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('User management'),
      250,
      scrollable: _page,
    );
    expect(find.text('User management'), findsOneWidget);
  });

  testWidgets('today comes first: running classes and plain activity', (
    tester,
  ) async {
    await pumpDashboard(
      tester,
      user: testAdmin,
      data: overview.copyWith(
        monitoring: const AdminMonitoring(
          date: '2026-11-10',
          liveClasses: [
            AdminLiveClass(
              sessionId: 'live-1',
              sectionId: 'sec-1',
              subjectName: 'Sample Subject',
              sectionName: '4-1',
              teacherName: 'Sample Professor',
              startTime: '09:00',
              endTime: '10:30',
              checkedIn: 12,
              classSize: 40,
            ),
          ],
          attendanceToday: {'present': 9, 'absent': 1},
        ),
      ),
    );

    expect(find.text('90%'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('12 of 40 checked in'),
      200,
      scrollable: _page,
    );
    expect(find.text('9:00 AM – 10:30 AM · No room recorded'), findsOneWidget);
  });

  testWidgets('the dashboard has a light and dark switch and no back arrow', (
    tester,
  ) async {
    await pumpDashboard(tester, user: testAdmin);

    expect(find.byKey(const ValueKey('admin-back-fallback')), findsNothing);
    expect(find.byType(BackButton), findsNothing);
    expect(
      find.byKey(const ValueKey<String>('theme-mode-toggle')),
      findsOneWidget,
    );
    expect(find.byTooltip('Switch to dark theme'), findsOneWidget);
  });

  testWidgets('the super admin can sign out', (tester) async {
    await pumpDashboard(tester, user: testAdmin);

    await tester.tap(find.byKey(const ValueKey('admin-sign-out')));
    await tester.pumpAndSettle();
    expect(find.text('Sign out?'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();

    await tester.scrollUntilVisible(
      find.byType(ProfileSignOutTile),
      300,
      scrollable: _page,
    );
    expect(find.byType(ProfileSignOutTile), findsOneWidget);
  });

  testWidgets('plain teachers are refused the administrator console', (
    tester,
  ) async {
    await pumpDashboard(tester, user: plainTeacher);

    expect(find.text('Administrator access required'), findsOneWidget);
    expect(find.text('Institution scope'), findsNothing);
    expect(find.text('Back to my home'), findsOneWidget);
  });
}
