import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';

class ScanLocation {
  const ScanLocation({
    required this.latitude,
    required this.longitude,
    required this.accuracyMeters,
    required this.isMocked,
    required this.capturedAt,
    this.deviceNowAtFix,
  });

  final double latitude;
  final double longitude;
  final double accuracyMeters;
  final bool isMocked;

  /// The fix's own timestamp. It can follow the phone's clock or the
  /// satellites' clock, depending on where the fix came from.
  final DateTime capturedAt;

  /// The device wall clock when the fix was handed over. Null on fakes that
  /// predate trust math (then the captured value is trusted as-is).
  final DateTime? deviceNowAtFix;
}

class ScanLocationException implements Exception {
  const ScanLocationException(this.message);

  final String message;

  @override
  String toString() => message;
}

/// GPS answered, but never closely enough to verify attendance. [location] is
/// the last fix, which can still prove the phone was far outside the class area.
class ScanLocationInaccurate extends ScanLocationException {
  const ScanLocationInaccurate(this.location)
    : super(poorLocationAccuracyAdvice);

  final ScanLocation location;
}

abstract interface class ScanLocationReader {
  Future<ScanLocation> current();
}

/// What the scanner can show while the phone looks for its position.
@immutable
class GpsProgress {
  const GpsProgress({required this.waiting, this.accuracyMeters});

  /// A check-in is being held until the position is good enough.
  final bool waiting;

  /// The latest fix, or null while there is none.
  final double? accuracyMeters;

  bool get ready =>
      accuracyMeters != null &&
      accuracyMeters! <= maxScanLocationAccuracyMeters;

  @override
  bool operator ==(Object other) =>
      other is GpsProgress &&
      other.waiting == waiting &&
      other.accuracyMeters == accuracyMeters;

  @override
  int get hashCode => Object.hash(waiting, accuracyMeters);
}

/// A reader that can start looking before the QR is read.
abstract interface class WarmableLocationReader implements ScanLocationReader {
  /// Null while GPS is off.
  ValueListenable<GpsProgress?> get progress;

  /// Starts looking for a position, without asking for any permission.
  Future<void> warmUp();

  /// Stops GPS. A check-in still waiting for it is cancelled.
  void release();
}

/// Live accuracy cap — the server's mobile cap
/// (`backend/src/attendance/types.ts`); fixes at or better than this pass
/// locally *and* survive server validation.
const double maxScanLocationAccuracyMeters = 50;

/// How long a check-in waits for a good enough position. Without internet the
/// phone has to find the satellites by itself, which often takes longer than
/// 20 seconds. Keep it under [maxLocationLead].
const Duration locationFixTimeLimit = Duration(seconds: 75);

/// With no position at all after this long, the phone's own location service is
/// tried instead of Google's.
const Duration platformGpsFallbackAfter = Duration(seconds: 20);

/// A position older than this on arrival is not reused for the next scan.
const Duration reusableFixAge = Duration(seconds: 10);

/// Server staleness bounds (`backend/src/attendance/types.ts`): a position may
/// be at most [maxLocationAgeMs] older than the scan, or arrive at most
/// [maxLocationLead] after it, because GPS can finish after the QR is read.
const Duration maxLocationAgeMs = Duration(minutes: 2);
const Duration maxLocationLead = Duration(seconds: 90);

const String poorLocationAccuracyAdvice =
    'Your GPS position is not accurate enough yet. Check that Precise location '
    'is on, move near a window or outside, wait a few seconds, then scan again.';

const String noGpsFixMessage =
    'No GPS position yet. Keep Location on, move near a window or outside, '
    'wait a few seconds, then scan again.';

const String locationUnverifiedMessage =
    'Your location could not be verified. Turn on GPS and try again.';

const String locationCancelledMessage = 'The location check was cancelled.';

/// How old a fix is. Its timestamp may follow the phone's clock or the true
/// (satellite) time, so a phone with a wrong clock is read whichever way gives
/// the smaller gap. An old cached fix is old either way.
Duration locationFixAge({
  required DateTime fixedAt,
  required DateTime deviceNow,
  required DateTime trustedNow,
}) {
  final byDevice = deviceNow.difference(fixedAt);
  final byTrusted = trustedNow.difference(fixedAt);
  return byDevice.abs() <= byTrusted.abs() ? byDevice : byTrusted;
}

/// One position from the phone.
@immutable
class GpsReading {
  const GpsReading({
    required this.latitude,
    required this.longitude,
    required this.accuracyMeters,
    required this.isMocked,
    required this.fixedAt,
  });

  final double latitude;
  final double longitude;
  final double accuracyMeters;
  final bool isMocked;
  final DateTime fixedAt;
}

/// The phone's location services, kept narrow so the waiting rules can be
/// tested without a phone.
abstract interface class GpsSource {
  /// Throws [ScanLocationException] when location cannot be read. [prompt]
  /// allows the permission question.
  Future<void> ensureAccess({required bool prompt});

  /// Positions as they improve. [platformGps] skips Google's location service.
  Stream<GpsReading> readings({required bool platformGps});
}

class GeolocatorGpsSource implements GpsSource {
  const GeolocatorGpsSource();

  @override
  Future<void> ensureAccess({required bool prompt}) async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw const ScanLocationException(
        'Turn on location services to verify that you are inside the class geofence.',
      );
    }
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied && prompt) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      throw const ScanLocationException(
        'Location access is required to verify that you are inside the class geofence.',
      );
    }
  }

  @override
  Stream<GpsReading> readings({required bool platformGps}) {
    return Geolocator.getPositionStream(
      locationSettings: AndroidSettings(
        accuracy: LocationAccuracy.bestForNavigation,
        intervalDuration: const Duration(seconds: 1),
        forceLocationManager: platformGps,
      ),
    ).map(
      (position) => GpsReading(
        latitude: position.latitude,
        longitude: position.longitude,
        accuracyMeters: position.accuracy,
        isMocked: position.isMocked,
        fixedAt: position.timestamp.toUtc(),
      ),
    );
  }
}

/// Waits for a position good enough to verify attendance, instead of taking the
/// first answer. GPS runs only while a check-in is waiting or the scanner has
/// warmed it up.
class ScanLocationFinder implements WarmableLocationReader {
  ScanLocationFinder({
    required this.source,
    required this.fixAge,
    DateTime Function()? deviceNow,
    this.timeLimit = locationFixTimeLimit,
    this.fallbackAfter = platformGpsFallbackAfter,
  }) : deviceNow = deviceNow ?? DateTime.now;

  final GpsSource source;
  final Duration Function(DateTime fixedAt) fixAge;
  final DateTime Function() deviceNow;
  final Duration timeLimit;
  final Duration fallbackAfter;

  final ValueNotifier<GpsProgress?> _progress = ValueNotifier<GpsProgress?>(
    null,
  );
  final List<Completer<ScanLocation>> _waiting = <Completer<ScanLocation>>[];
  StreamSubscription<GpsReading>? _subscription;
  Timer? _fallbackTimer;
  Timer? _reuseTimer;
  GpsReading? _latest;
  bool _latestReusable = false;
  bool _warm = false;
  bool _platformGps = false;

  /// Bumped by [release], so work started earlier cannot restart GPS.
  int _generation = 0;

  @override
  ValueListenable<GpsProgress?> get progress => _progress;

  @override
  Future<ScanLocation> current() async {
    final generation = _generation;
    try {
      await source.ensureAccess(prompt: true);
    } on ScanLocationException {
      rethrow;
    } on Object {
      throw const ScanLocationException(locationUnverifiedMessage);
    }
    if (generation != _generation) {
      throw const ScanLocationException(locationCancelledMessage);
    }

    final held = _latest;
    if (held != null && _latestReusable && _goodEnough(held)) {
      return _location(held);
    }

    final completer = Completer<ScanLocation>();
    _waiting.add(completer);
    final deadline = Timer(timeLimit, () {
      if (completer.isCompleted) return;
      final last = _latest;
      completer.completeError(
        last == null
            ? const ScanLocationException(noGpsFixMessage)
            : ScanLocationInaccurate(_location(last)),
      );
    });
    _publish();
    _listen();
    try {
      return await completer.future;
    } finally {
      deadline.cancel();
      _waiting.remove(completer);
      if (!_warm && _waiting.isEmpty) {
        _stop();
      } else {
        _publish();
      }
    }
  }

  @override
  Future<void> warmUp() async {
    _warm = true;
    final generation = _generation;
    try {
      await source.ensureAccess(prompt: false);
    } on Object {
      // The scan itself asks for access and explains what is wrong.
      return;
    }
    if (generation != _generation || !_warm) return;
    _listen();
    _publish();
  }

  @override
  void release() {
    _generation += 1;
    _warm = false;
    for (final completer in List<Completer<ScanLocation>>.of(_waiting)) {
      if (!completer.isCompleted) {
        completer.completeError(
          const ScanLocationException(locationCancelledMessage),
        );
      }
    }
    _stop();
  }

  void _listen() {
    if (_subscription != null) return;
    try {
      _subscription = source
          .readings(platformGps: _platformGps)
          .listen(_onReading, onError: _onError);
    } on Object catch (error) {
      _onError(error);
      return;
    }
    if (!_platformGps) {
      _fallbackTimer = Timer(fallbackAfter, () {
        if (_latest == null) unawaited(_usePlatformGps());
      });
    }
  }

  Future<void> _usePlatformGps() async {
    _platformGps = true;
    _fallbackTimer?.cancel();
    final previous = _subscription;
    if (previous == null) return;
    final generation = _generation;
    // The plugin shares one stream, so the old one must close first.
    await previous.cancel();
    if (generation != _generation || !identical(_subscription, previous)) {
      return;
    }
    _subscription = null;
    _listen();
  }

  void _onReading(GpsReading reading) {
    // Android may first hand over a remembered position.
    if (fixAge(reading.fixedAt) > maxLocationAgeMs) return;
    _latest = reading;
    _latestReusable = true;
    _reuseTimer?.cancel();
    _reuseTimer = Timer(reusableFixAge, () => _latestReusable = false);
    if (_goodEnough(reading)) {
      for (final completer in List<Completer<ScanLocation>>.of(_waiting)) {
        if (!completer.isCompleted) completer.complete(_location(reading));
      }
    }
    _publish();
  }

  void _onError(Object error) {
    debugPrint('ScanLocationFinder: location stream failed: $error');
    if (!_platformGps) {
      // Google's service can refuse without internet; the phone's own may not.
      unawaited(_usePlatformGps());
      return;
    }
    for (final completer in List<Completer<ScanLocation>>.of(_waiting)) {
      if (!completer.isCompleted) {
        completer.completeError(
          const ScanLocationException(locationUnverifiedMessage),
        );
      }
    }
    _stop();
  }

  bool _goodEnough(GpsReading reading) =>
      reading.accuracyMeters <= maxScanLocationAccuracyMeters;

  ScanLocation _location(GpsReading reading) => ScanLocation(
    latitude: reading.latitude,
    longitude: reading.longitude,
    accuracyMeters: reading.accuracyMeters,
    isMocked: reading.isMocked,
    capturedAt: reading.fixedAt,
    deviceNowAtFix: deviceNow().toUtc(),
  );

  void _publish() {
    if (_subscription == null && _waiting.isEmpty) {
      _progress.value = null;
      return;
    }
    _progress.value = GpsProgress(
      waiting: _waiting.any((completer) => !completer.isCompleted),
      accuracyMeters: _latest?.accuracyMeters,
    );
  }

  void _stop() {
    _fallbackTimer?.cancel();
    _reuseTimer?.cancel();
    final subscription = _subscription;
    _subscription = null;
    if (subscription != null) unawaited(subscription.cancel());
    _latest = null;
    _latestReusable = false;
    _platformGps = false;
    _progress.value = null;
  }
}
