/// Wording for the attendance tamper check (the "ledger verify" in code).
/// Mirrors `shared/src/constants/tamper-check.ts`; `tamper_check_test.dart`
/// fails when the two drift. Never say hash, chain, anchor or ledger here.
library;

import '../api/api_models.dart';
import 'display_format.dart';

const String tamperCheckTitle = 'Tamper check';

const String tamperCheckButton = 'Check attendance records';

const String tamperCheckSummary =
    'Makes sure no attendance record was changed or deleted after it was saved. It only reads; nothing is changed.';

const List<String> tamperCheckHow = <String>[
  'Every time attendance is saved, PolyCheck gives the record a seal made from the record itself and the record saved before it in the same class, like links in a chain.',
  'If someone later edits a record directly in the database, its seal no longer matches. If someone deletes one, the next record points at a link that is gone. Each night PolyCheck also writes down how many records each day had, so deleting the last records of a day is noticed too.',
  'This check reopens every record and tests every seal. Marks a professor changes through PolyCheck are not tampering: those go through the normal screens and are listed in this audit log.',
];

const int tamperCheckStaleHours = 24;

const Map<String, String> tamperBreakReasons = <String, String>{
  'hash_mismatch': 'This attendance record was changed after it was saved.',
  'link_mismatch':
      'An attendance record saved before this one in the same class is missing: it was deleted after it was saved.',
  'anchor_mismatch':
      'A day now has fewer attendance records than PolyCheck counted that night: records were deleted afterwards.',
};

const String tamperBreakUnknown =
    'An attendance record did not pass the check.';

const String tamperBrokenGuidance =
    'Do not edit or delete any attendance record. Download the report and give it to the system administrator; it is the evidence.';

const String tamperNothingYet =
    'No attendance has been recorded yet, so there is nothing to check.';

const String tamperUnprotected =
    'These records were saved before tamper protection was turned on, so they cannot be checked. Records saved from now on are protected.';

String tamperBreakReason(String? reason) =>
    (reason == null ? null : tamperBreakReasons[reason]) ?? tamperBreakUnknown;

/// `verified`, `broken` or `insufficient_data`; older servers sent only
/// `verified`.
String tamperStatusOf(LedgerVerifyResult result) =>
    result.status ?? (result.verified ? 'verified' : 'broken');

String tamperResultTitle(LedgerVerifyResult result) {
  switch (tamperStatusOf(result)) {
    case 'verified':
      return 'All attendance records are intact';
    case 'broken':
      return 'A changed or deleted attendance record was found';
    default:
      return result.unhashedRecords > 0
          ? 'No records are protected yet'
          : 'Nothing to check yet';
  }
}

String tamperCount(int value) {
  final digits = value.abs().toString();
  final buffer = StringBuffer();
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) buffer.write(',');
    buffer.write(digits[i]);
  }
  return value < 0 ? '-$buffer' : buffer.toString();
}

/// Same text as the website's downloadable report.
String tamperCheckReport(LedgerVerifyResult result, {String? checkedBy}) {
  final lines = <String>['PolyCheck attendance tamper check', ''];
  final checkedAt = result.checkedAt;
  if (checkedAt != null) {
    lines.add('Checked: ${formatDateTime(checkedAt)} campus time ($checkedAt)');
  }
  if (checkedBy != null && checkedBy.isNotEmpty) {
    lines.add('Checked by: $checkedBy');
  }
  lines.add('Result: ${tamperResultTitle(result)}');
  lines.add(
    'Records checked: ${tamperCount(result.recordsChecked)} in '
    '${tamperCount(result.sessionsChecked)} classes',
  );
  if (result.unhashedRecords > 0) {
    lines.add(
      'Older records saved before protection began (not checked): '
      '${tamperCount(result.unhashedRecords)}',
    );
  }
  final broken = result.brokenAt;
  if (broken != null) {
    final details = broken.details;
    lines
      ..add('')
      ..add('What was found: ${tamperBreakReason(broken.reason)}');
    final subject = <String?>[
      details?.subjectCode,
      details?.subjectName,
    ].whereType<String>().where((part) => part.isNotEmpty).join(' ');
    if (subject.isNotEmpty) lines.add('Subject: $subject');
    if (details?.sectionName != null) {
      lines.add('Section: ${details!.sectionName}');
    }
    if (details?.sessionDate != null) {
      lines.add(
        'Class date: ${details!.sessionDate}'
        '${details.startTime == null ? '' : ' ${details.startTime}'}',
      );
    }
    if (details?.studentName != null) {
      lines.add(
        'Student: ${details!.studentName}'
        '${details.studentNumber == null ? '' : ' (${details.studentNumber})'}',
      );
    }
    lines
      ..add('')
      ..add('What to do: $tamperBrokenGuidance')
      ..add('')
      ..add('For the investigator')
      ..add(
        'Record ID: ${broken.recordId.isEmpty ? 'unknown' : broken.recordId}',
      )
      ..add(
        'Class ID: ${broken.sessionId.isEmpty ? 'unknown' : broken.sessionId}',
      )
      ..add('Reason code: ${broken.reason}');
  }
  lines
    ..add('')
    ..add('How the check works')
    ..addAll(tamperCheckHow);
  return '${lines.join('\n')}\n';
}
