import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_models.dart';
import 'package:polycheck_mobile/src/core/utils/tamper_check.dart';

void main() {
  final shared = File(
    '../shared/src/constants/tamper-check.ts',
  ).readAsStringSync().replaceAll('\r\n', '\n');

  test('the app says exactly what the website says', () {
    for (final sentence in <String>[
      tamperCheckTitle,
      tamperCheckButton,
      tamperCheckSummary,
      ...tamperCheckHow,
      ...tamperBreakReasons.values,
      tamperBreakUnknown,
      tamperBrokenGuidance,
      tamperNothingYet,
      tamperUnprotected,
    ]) {
      expect(shared, contains('"$sentence"'), reason: sentence);
    }
    expect(
      shared,
      contains('TAMPER_CHECK_STALE_HOURS = $tamperCheckStaleHours;'),
    );
  });

  test('the report names the class and student before the ids', () {
    const result = LedgerVerifyResult(
      verified: false,
      status: 'broken',
      recordsChecked: 300,
      sessionsChecked: 9,
      checkedAt: '2026-12-04T02:00:00.000Z',
      brokenAt: LedgerBreak(
        sessionId: 'sess-9',
        recordId: 'rec-77',
        reason: 'hash_mismatch',
        details: LedgerBreakDetails(
          subjectCode: 'IT 101',
          studentName: 'Juan Dela Cruz',
          studentNumber: '2024-00001-MN-0',
        ),
      ),
    );
    final report = tamperCheckReport(result, checkedBy: 'Ana Cruz');
    expect(report, contains('Checked by: Ana Cruz'));
    expect(
      report,
      contains(
        'What was found: This attendance record was changed after it was saved.',
      ),
    );
    expect(report, contains('Student: Juan Dela Cruz (2024-00001-MN-0)'));
    expect(
      report.indexOf('Student:'),
      lessThan(report.indexOf('Record ID: rec-77')),
    );
  });
}
