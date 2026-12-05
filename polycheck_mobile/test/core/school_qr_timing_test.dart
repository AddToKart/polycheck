import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/utils/qr_timing.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/qr_share.dart';

void main() {
  test('school QR timing defaults to the handbook values', () {
    const timing = SchoolQrTiming();
    expect(timing.locked, isFalse);
    expect(timing.validityMinutes, 15);
    expect(timing.graceMinutes, 15);
    expect(timing.onlineMinutes, 10);
    expect(timing.onlineGraceMinutes, 0);
  });

  test('school QR timing reads and clamps the settings', () {
    final timing = SchoolQrTiming.fromValues({
      'qr_timing_locked': 'true',
      'default_qr_validity_minutes': '7',
      'default_grace_period_minutes': '90',
      'default_online_checkpoint_minutes': 'x',
      'default_online_start_grace_minutes': '5',
    });
    expect(timing.locked, isTrue);
    expect(timing.validityMinutes, 7);
    expect(timing.graceMinutes, 60);
    expect(timing.onlineMinutes, 10);
    expect(timing.onlineGraceMinutes, 5);
    expect(withMinuteChoice(qrValidityMinuteChoices, 7), [
      1,
      2,
      3,
      5,
      7,
      10,
      15,
    ]);
  });

  test('shared QR text lists the PIN and the code only when given', () {
    final text = qrShareText(
      subjectName: 'Ethics',
      online: true,
      pin: '1234',
      code: 'abc',
    );
    expect(text, contains('PolyCheck attendance: Ethics'));
    expect(text, contains('PIN: 1234'));
    expect(text, contains('Class code (if you cannot scan): abc'));
    final plain = qrShareText(subjectName: 'Ethics', online: false);
    expect(plain, isNot(contains('PIN')));
    expect(plain, isNot(contains('Class code')));
  });
}
