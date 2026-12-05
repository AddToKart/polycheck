import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/utils/short_class_code.dart';

void main() {
  test(
    'matches the TypeScript fixture (shared/src/utils/short-class-code.test.ts)',
    () {
      expect(shortClassCodeRaw('polycheck-parity-fixture'), 'QRDKAPJT');
    },
  );

  test('shows XXXX-XXXX and reads what a student types', () {
    expect(shortClassCode('abc'), 'RBW3-FHWH');
    expect(normalizeShortClassCode(' k7mq-2xpa '), 'K7MQ2XPA');
    expect(normalizeShortClassCode('K7MQ 2XPA'), 'K7MQ2XPA');
    expect(normalizeShortClassCode('K0MQ2XPA'), isNull);
    expect(normalizeShortClassCode('eyJhIjoxfQ.c2ln'), isNull);
  });
}
