import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_models.dart';
import 'package:polycheck_mobile/src/core/api/api_providers.dart';
import 'package:polycheck_mobile/src/core/api/audit_api.dart';
import 'package:polycheck_mobile/src/core/providers/session_provider.dart';
import 'package:polycheck_mobile/src/core/theme/brand_theme.dart';
import 'package:polycheck_mobile/src/features/admin/presentation/audit_logs_screen.dart';

import '../../helpers/auth_harness.dart';

class FakeLedgerAuditApi extends AuditApi {
  FakeLedgerAuditApi(this.result, {this.last}) : super(Dio());

  final LedgerVerifyResult result;
  final LedgerLastCheck? last;
  int logLoads = 0;

  @override
  Future<AuditLogPage> getAuditLogs([
    AuditLogFilters filters = const AuditLogFilters(),
  ]) async {
    logLoads++;
    return const AuditLogPage();
  }

  @override
  Future<LedgerVerifyResult> verifyLedger() async => result;

  @override
  Future<LedgerLastCheck?> getLastLedgerCheck() async => last;
}

LedgerVerifyResult decode(Map<String, dynamic> json) =>
    LedgerVerifyResult.fromJson(json);

Future<FakeLedgerAuditApi> pumpAuditLogs(
  WidgetTester tester,
  LedgerVerifyResult result, {
  LedgerLastCheck? last,
}) async {
  tester.view.physicalSize = const Size(1080, 3200);
  tester.view.devicePixelRatio = 2.5;
  addTearDown(tester.view.reset);
  final api = FakeLedgerAuditApi(result, last: last);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        sessionProvider.overrideWith(() => FakeSessionController(testAdmin)),
        auditApiProvider.overrideWithValue(api),
      ],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: const AuditLogsScreen(),
      ),
    ),
  );
  await tester.pumpAndSettle();
  return api;
}

Future<void> runCheck(WidgetTester tester) async {
  await tester.tap(find.byKey(const ValueKey('tamper-check-run')));
  await tester.pumpAndSettle();
}

const _verified = <String, dynamic>{
  'status': 'verified',
  'verified': true,
  'recordsChecked': 3145,
  'sessionsChecked': 189,
  'unhashedRecords': 0,
};

void main() {
  testWidgets('explains the check in plain words and says it never ran', (
    tester,
  ) async {
    await pumpAuditLogs(tester, decode(_verified));

    expect(find.text('Tamper check'), findsOneWidget);
    expect(find.text('Check attendance records'), findsOneWidget);
    expect(find.textContaining('never been checked'), findsOneWidget);
    expect(
      find.textContaining(RegExp('ledger|hash', caseSensitive: false)),
      findsNothing,
    );
  });

  testWidgets('shows who last checked and warns when it is over a day old', (
    tester,
  ) async {
    await pumpAuditLogs(
      tester,
      decode(_verified),
      last: LedgerLastCheck(
        checkedAt: '2026-11-01T02:00:00.000Z',
        checkedByName: 'Ana Cruz',
        result: decode(_verified),
      ),
    );

    expect(
      find.textContaining('by Ana Cruz · 3,145 records intact'),
      findsOneWidget,
    );
    expect(find.textContaining('more than a day ago'), findsOneWidget);
    expect(find.byKey(const ValueKey('ledger-verify-result')), findsNothing);
  });

  testWidgets('an intact result gives counts and refreshes the list', (
    tester,
  ) async {
    final api = await pumpAuditLogs(tester, decode(_verified));
    final loadsBefore = api.logLoads;

    await runCheck(tester);

    expect(find.text('All attendance records are intact'), findsOneWidget);
    expect(
      find.textContaining('3,145 records in 189 classes were checked'),
      findsOneWidget,
    );
    expect(api.logLoads, greaterThan(loadsBefore));
  });

  testWidgets('records saved before protection are not shown as an error', (
    tester,
  ) async {
    await pumpAuditLogs(
      tester,
      decode(<String, dynamic>{
        'status': 'insufficient_data',
        'verified': false,
        'recordsChecked': 0,
        'sessionsChecked': 0,
        'unhashedRecords': 16,
      }),
    );

    await runCheck(tester);

    expect(find.text('No records are protected yet'), findsOneWidget);
    expect(
      find.textContaining('16 records: These records were saved before'),
      findsOneWidget,
    );
    expect(find.byKey(const ValueKey('tamper-share-report')), findsNothing);
  });

  testWidgets('a failure names the class and student and offers the report', (
    tester,
  ) async {
    await pumpAuditLogs(
      tester,
      decode(<String, dynamic>{
        'status': 'broken',
        'verified': false,
        'recordsChecked': 10,
        'sessionsChecked': 2,
        'unhashedRecords': 0,
        'brokenAt': <String, dynamic>{
          'sessionId': 'sess-1',
          'recordId': 'rec-9',
          'reason': 'hash_mismatch',
          'details': <String, dynamic>{
            'subjectCode': 'IT 101',
            'subjectName': 'Programming',
            'studentName': 'Juan Dela Cruz',
          },
        },
      }),
    );

    await runCheck(tester);

    expect(
      find.text('A changed or deleted attendance record was found'),
      findsOneWidget,
    );
    expect(
      find.text('This attendance record was changed after it was saved.'),
      findsOneWidget,
    );
    expect(find.textContaining('Juan Dela Cruz'), findsWidgets);
    expect(find.textContaining('Do not edit or delete'), findsOneWidget);
    expect(find.byKey(const ValueKey('tamper-share-report')), findsOneWidget);
    expect(find.textContaining('rec-9'), findsOneWidget);
  });
}
