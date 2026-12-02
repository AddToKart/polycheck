import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/features/student/data/scan_location.dart';

class _FakeGps implements GpsSource {
  final List<bool> opened = <bool>[];
  final List<bool> prompts = <bool>[];
  StreamController<GpsReading>? active;
  Object? accessError;

  @override
  Future<void> ensureAccess({required bool prompt}) async {
    prompts.add(prompt);
    final error = accessError;
    if (error != null) throw error;
  }

  @override
  Stream<GpsReading> readings({required bool platformGps}) {
    opened.add(platformGps);
    // An async onCancel closes on the fake clock, as the plugin stream does.
    final controller = StreamController<GpsReading>(onCancel: () async {});
    active = controller;
    return controller.stream;
  }

  bool get running => active?.hasListener ?? false;

  void send(double accuracy, {double latitude = 14.8697}) {
    active!.add(
      GpsReading(
        latitude: latitude,
        longitude: 120.9991,
        accuracyMeters: accuracy,
        isMocked: false,
        fixedAt: DateTime.utc(2026, 12, 2, 1),
      ),
    );
  }
}

/// The eventual answer of a request, without blocking the fake clock.
class _Answer {
  _Answer(Future<ScanLocation> future) {
    unawaited(
      future.then<void>(
        (value) => location = value,
        onError: (Object value) => error = value,
      ),
    );
  }

  ScanLocation? location;
  Object? error;
}

void main() {
  late _FakeGps gps;
  late Duration age;

  ScanLocationFinder finder() =>
      ScanLocationFinder(source: gps, fixAge: (_) => age);

  setUp(() {
    gps = _FakeGps();
    age = Duration.zero;
  });

  testWidgets('waits past poor positions for a good one, then stops GPS', (
    tester,
  ) async {
    final reader = finder();
    final answer = _Answer(reader.current());
    await tester.pump();

    gps.send(400);
    await tester.pump(const Duration(seconds: 30));
    gps.send(90);
    await tester.pump();
    expect(answer.location, isNull);
    expect(
      reader.progress.value,
      const GpsProgress(waiting: true, accuracyMeters: 90),
    );

    gps.send(12);
    await tester.pump();

    expect(answer.location?.accuracyMeters, 12);
    expect(gps.running, isFalse);
    expect(reader.progress.value, isNull);
  });

  testWidgets('a first position slower than 20 seconds is still accepted', (
    tester,
  ) async {
    final answer = _Answer(finder().current());
    await tester.pump(const Duration(seconds: 60));
    expect(answer.error, isNull);

    gps.send(20);
    await tester.pump();

    expect(answer.location, isNotNull);
  });

  testWidgets('tries the phone own GPS when Google returns nothing', (
    tester,
  ) async {
    final answer = _Answer(finder().current());
    await tester.pump(const Duration(seconds: 19));
    expect(gps.opened, <bool>[false]);

    await tester.pump(const Duration(seconds: 2));
    expect(gps.opened, <bool>[false, true]);

    gps.send(15);
    await tester.pump();
    expect(answer.location, isNotNull);
  });

  testWidgets('keeps Google when it is answering, however poorly', (
    tester,
  ) async {
    final reader = finder();
    final answer = _Answer(reader.current());
    await tester.pump();
    gps.send(300);
    await tester.pump(const Duration(seconds: 40));

    expect(gps.opened, <bool>[false]);
    reader.release();
    await tester.pump();
    expect(answer.error, isNotNull);
  });

  testWidgets('switches to the phone own GPS when Google fails', (
    tester,
  ) async {
    final answer = _Answer(finder().current());
    await tester.pump();

    gps.active!.addError(StateError('location settings unavailable'));
    await tester.pump();
    expect(gps.opened, <bool>[false, true]);

    gps.send(10);
    await tester.pump();
    expect(answer.location, isNotNull);
  });

  testWidgets('says so when no position ever arrives', (tester) async {
    final answer = _Answer(finder().current());
    await tester.pump();
    await tester.pump(locationFixTimeLimit);
    await tester.pump();

    expect(
      answer.error,
      isA<ScanLocationException>().having(
        (error) => error.message,
        'message',
        noGpsFixMessage,
      ),
    );
    expect(gps.running, isFalse);
  });

  testWidgets('hands back the last position when it never gets accurate', (
    tester,
  ) async {
    final answer = _Answer(finder().current());
    await tester.pump();
    gps.send(180, latitude: 14.9);
    await tester.pump(locationFixTimeLimit);
    await tester.pump();

    expect(
      answer.error,
      isA<ScanLocationInaccurate>().having(
        (error) => error.location.latitude,
        'latitude',
        14.9,
      ),
    );
  });

  testWidgets('ignores an old remembered position', (tester) async {
    final answer = _Answer(finder().current());
    await tester.pump();
    age = const Duration(minutes: 10);
    gps.send(5);
    await tester.pump();
    expect(answer.location, isNull);

    age = Duration.zero;
    gps.send(8);
    await tester.pump();
    expect(answer.location?.accuracyMeters, 8);
  });

  testWidgets('warming up never asks for permission, and a recent position '
      'answers the scan at once', (tester) async {
    final reader = finder();
    await reader.warmUp();
    expect(gps.prompts, <bool>[false]);
    gps.send(9);
    await tester.pump();
    expect(reader.progress.value?.ready, isTrue);

    final answer = _Answer(reader.current());
    await tester.pump();

    expect(answer.location?.accuracyMeters, 9);
    expect(gps.running, isTrue, reason: 'the scanner is still open');
    reader.release();
    await tester.pump();
    expect(gps.running, isFalse);
  });

  testWidgets('does not reuse a position once it is no longer recent', (
    tester,
  ) async {
    final reader = finder();
    await reader.warmUp();
    gps.send(9);
    await tester.pump(reusableFixAge + const Duration(seconds: 1));

    final answer = _Answer(reader.current());
    await tester.pump();
    expect(answer.location, isNull);

    gps.send(11);
    await tester.pump();
    expect(answer.location?.accuracyMeters, 11);
    reader.release();
    await tester.pump(reusableFixAge);
  });

  testWidgets('warming up without access leaves GPS off', (tester) async {
    gps.accessError = const ScanLocationException('no access');
    final reader = finder();

    await reader.warmUp();

    expect(gps.opened, isEmpty);
    expect(reader.progress.value, isNull);
  });

  testWidgets('leaving the scanner cancels a waiting check-in', (tester) async {
    final reader = finder();
    final answer = _Answer(reader.current());
    await tester.pump();

    reader.release();
    await tester.pump();

    expect(
      answer.error,
      isA<ScanLocationException>().having(
        (error) => error.message,
        'message',
        locationCancelledMessage,
      ),
    );
    expect(gps.running, isFalse);
  });

  test('reads a fix timestamp from either the phone or the true clock', () {
    final truly = DateTime.utc(2026, 12, 2, 1);
    // The phone clock is five minutes fast and the fix carries satellite time.
    expect(
      locationFixAge(
        fixedAt: truly,
        deviceNow: truly.add(const Duration(minutes: 5, seconds: 2)),
        trustedNow: truly.add(const Duration(seconds: 2)),
      ),
      const Duration(seconds: 2),
    );
    // The same wrong clock, with a fix stamped by the phone.
    expect(
      locationFixAge(
        fixedAt: truly.add(const Duration(minutes: 5)),
        deviceNow: truly.add(const Duration(minutes: 5, seconds: 3)),
        trustedNow: truly.add(const Duration(seconds: 3)),
      ),
      const Duration(seconds: 3),
    );
    // A really old fix is old whichever clock is right.
    expect(
      locationFixAge(
        fixedAt: truly.subtract(const Duration(minutes: 20)),
        deviceNow: truly.add(const Duration(minutes: 5)),
        trustedNow: truly,
      ),
      greaterThan(maxLocationAgeMs),
    );
  });
}
