import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/models/attendance_import.dart';
import 'package:polycheck_mobile/src/core/utils/attendance_import_notice.dart';

void main() {
  final shared = File(
    '../shared/src/types/attendance-import.ts',
  ).readAsStringSync().replaceAll('\r\n', '\n');

  test('the app shows exactly the AI reading notice the website shows', () {
    final start = shared.indexOf('export const AI_SHEET_NOTICE_POINTS');
    final end = shared.indexOf('export const AI_SHEET_NOTICE_CONFIRMATION');
    final points = <String>[
      for (final match in RegExp(
        "'([^'\n]+)'",
      ).allMatches(shared.substring(start, end)))
        match.group(1)!,
    ];

    expect(aiSheetNoticePoints, points);
    expect(shared, contains("'$aiSheetNoticeConfirmation'"));
    expect(
      shared,
      contains("AI_SHEET_NOTICE_VERSION = '$aiSheetNoticeVersion'"),
    );
  });

  test('uses the same limits as the server', () {
    expect(shared, contains('fileBytes: 8 * 1024 * 1024'));
    expect(AttendanceImportLimits.fileBytes, 8 * 1024 * 1024);
    expect(shared, contains('aiPages: ${AttendanceImportLimits.aiPages},'));
    expect(shared, contains('imageBytes: 2 * 1024 * 1024'));
    expect(
      shared,
      contains('imageLongSide: ${AttendanceImportLimits.imageLongSide},'),
    );
    expect(shared, contains('cellChars: ${AttendanceImportLimits.cellChars},'));
  });
}
