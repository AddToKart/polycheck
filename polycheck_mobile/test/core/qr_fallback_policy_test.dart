import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/models/session.dart';
import 'package:polycheck_mobile/src/core/rules/qr_fallback_policy.dart';

QRTokenPayload _payload(SessionMode mode, {bool allowCodeEntry = false}) =>
    QRTokenPayload(
      version: 1,
      sessionId: 'sess-1',
      sectionId: 'sec-1',
      issuedAt: 0,
      validityMinutes: 5,
      gracePeriodMinutes: 15,
      teacherId: 'teacher-1',
      teacherName: 'Prof. Cruz',
      mode: mode,
      allowCodeEntry: allowCodeEntry,
    );

void main() {
  group('typing or uploading the QR code', () {
    test('online classes always allow it', () {
      expect(codeEntryAllowed(_payload(SessionMode.online)), isTrue);
    });

    test(
      'a face-to-face class allows it only when the professor turned it on',
      () {
        expect(codeEntryAllowed(_payload(SessionMode.inPerson)), isFalse);
        expect(
          codeEntryAllowed(
            _payload(SessionMode.inPerson, allowCodeEntry: true),
          ),
          isTrue,
        );
      },
    );

    test('an older QR without the field means no', () {
      final legacy = QRTokenPayload.fromJson(<String, dynamic>{
        'version': 1,
        'sessionId': 's',
        'sectionId': 'c',
        'issuedAt': 0,
        'validityMinutes': 5,
        'gracePeriodMinutes': 15,
        'teacherId': 't',
        'teacherName': 'T',
      });
      expect(codeEntryAllowed(legacy), isFalse);
    });

    test('the refusal says what to do instead', () {
      expect(codeEntryNotAllowedMessage, contains('Scan the QR code'));
      expect(codeEntryNotAllowedMessage, isNot(contains('token')));
    });
  });
}
