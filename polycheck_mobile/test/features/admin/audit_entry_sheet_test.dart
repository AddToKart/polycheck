import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_models.dart';
import 'package:polycheck_mobile/src/core/api/api_providers.dart';
import 'package:polycheck_mobile/src/core/api/audit_api.dart';
import 'package:polycheck_mobile/src/core/models/api.dart';
import 'package:polycheck_mobile/src/core/models/user.dart';
import 'package:polycheck_mobile/src/core/providers/session_provider.dart';
import 'package:polycheck_mobile/src/core/router/router_decision.dart';
import 'package:polycheck_mobile/src/core/theme/brand_theme.dart';
import 'package:polycheck_mobile/src/features/admin/domain/admin_access.dart';
import 'package:polycheck_mobile/src/features/admin/presentation/audit_logs_screen.dart';
import 'package:polycheck_mobile/src/features/admin/presentation/widgets/audit_entry_sheet.dart';

import '../../helpers/auth_harness.dart';

const _entry = AuditLogEntry(
  id: 'audit-77',
  actorId: 'prof-1',
  actorName: 'Juan Dela Cruz',
  actorRole: 'teacher',
  action: 'PATCH /api/attendance/:id/status',
  entityType: 'attendance',
  entityId: 'rec-42',
  outcome: AuditOutcome.succeeded,
  ipAddress: '203.0.113.9',
  createdAt: '2026-12-04T01:30:00.000Z',
  summary: 'Changed an attendance mark',
  severity: 'review',
  flag: 'Attendance changed by hand',
);

class _OneEntryApi extends AuditApi {
  _OneEntryApi() : super(Dio());

  @override
  Future<AuditLogPage> getAuditLogs([
    AuditLogFilters filters = const AuditLogFilters(),
  ]) async => const AuditLogPage(
    items: <AuditLogEntry>[_entry],
    total: 1,
    totalPages: 1,
  );
}

void main() {
  testWidgets('tapping a row opens the full record with IP and raw action', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.5;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          sessionProvider.overrideWith(() => FakeSessionController(testAdmin)),
          auditApiProvider.overrideWithValue(_OneEntryApi()),
        ],
        child: MaterialApp(
          theme: BrandTheme.light,
          home: const AuditLogsScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('audit-row-audit-77')));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('audit-entry-sheet')), findsOneWidget);
    expect(find.text('203.0.113.9'), findsOneWidget);
    expect(find.text('PATCH /api/attendance/:id/status'), findsOneWidget);
    expect(find.text('rec-42'), findsOneWidget);
    expect(find.text('prof-1'), findsOneWidget);
    expect(find.byKey(const ValueKey('audit-copy-details')), findsOneWidget);
  });

  test('copy text carries what an investigator needs', () {
    final text = auditEntryText(_entry);
    expect(text, contains('IP address: 203.0.113.9'));
    expect(text, contains('Action: PATCH /api/attendance/:id/status'));
    expect(text, contains('Target: attendance rec-42'));
    expect(text, contains('Highlighted: Review — Attendance changed by hand'));
  });

  test('IT coordinators get the audit log and the IT console', () {
    const coordinator = User(
      id: 'it-1',
      fullName: 'Ivy IT',
      role: UserRole.teacher,
      isItCoordinator: true,
    );
    final access = adminAccessFor(coordinator);
    expect(access.canOpen(AdminSection.auditLogs), isTrue);
    expect(access.canOpen(AdminSection.itConsole), isTrue);
    expect(access.canOpen(AdminSection.users), isFalse);
    expect(itCoordinatorAdminPaths, contains('/admin/it-console'));
    expect(itCoordinatorAdminPaths, contains('/admin/audit-logs'));
  });
}
