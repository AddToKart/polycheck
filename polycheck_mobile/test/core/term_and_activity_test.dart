import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/utils/audit_activity.dart';
import 'package:polycheck_mobile/src/core/utils/term.dart';

void main() {
  group('school terms', () {
    test('reads different spellings of one term as the same term', () {
      const expected = Term('2026-1', '1st Semester AY 2026-2027');
      for (final name in [
        '1st Semester AY 2026-2027',
        'First Semester, AY 2026-2027',
        '  first semester  A.Y. 2026 - 2027 ',
        '1st Sem 2026–27',
      ]) {
        expect(parseTerm(name), expected, reason: name);
      }
      expect(parseTerm('2nd Semester AY 2025-2026')?.key, '2025-2');
      expect(
        parseTerm('Summer AY 2026-2027'),
        const Term('2026-3', 'Summer AY 2026-2027'),
      );
    });

    test('keeps a name it cannot read as its own term', () {
      expect(
        parseTerm('Trimester B'),
        const Term('other:trimester b', 'Trimester B'),
      );
      expect(
        parseTerm('1st Semester 2026-2030')?.key,
        'other:1st semester 2026-2030',
      );
      expect(parseTerm('   '), isNull);
      expect(parseTerm(null), isNull);
    });

    test('lists terms newest first and starts on the chosen one', () {
      final terms = listTerms([
        'Trimester B',
        '2nd Semester AY 2025-2026',
        'First Semester, AY 2026-2027',
        '1st Semester AY 2026-2027',
        '',
        'Summer AY 2025-2026',
      ]);
      expect(terms.map((term) => term.key), [
        '2026-1',
        '2025-3',
        '2025-2',
        'other:trimester b',
      ]);
      expect(
        pickCurrentTerm(terms, 'Second Semester AY 2025-2026')?.key,
        '2025-2',
      );
      expect(
        pickCurrentTerm(terms, '1st Semester AY 2030-2031')?.key,
        '2026-1',
      );
      expect(pickCurrentTerm(const [], 'Summer AY 2026-2027'), isNull);
    });
  });

  group('activity wording', () {
    test('says what was done instead of showing the web address', () {
      expect(
        describeAuditAction('POST /api/attendance/scan'),
        'Checked in to a class',
      );
      expect(
        describeAuditAction('PATCH /api/users/:userId/role'),
        'Changed an account role',
      );
      expect(
        describeAuditAction('ledger.verified'),
        'Ran the attendance tamper check',
      );
      expect(
        describeAuditAction('ai.tool.find_users'),
        'The assistant looked up information',
      );
      expect(
        describeAuditAction('DELETE /api/something-new/:id'),
        'Removed: something new',
      );
      expect(describeAuditAction(''), 'Unknown action');
    });

    test('offers the same activity types as the website', () {
      expect(auditCategories.map((item) => item.key), [
        'attendance',
        'classes',
        'schedules',
        'accounts',
        'system',
      ]);
    });
  });
}
