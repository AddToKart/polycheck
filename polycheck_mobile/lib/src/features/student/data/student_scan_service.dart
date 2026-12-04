import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/core/sync/readiness.dart';
import 'package:polycheck_mobile/src/core/utils/device_security.dart';
import 'package:uuid/uuid.dart';

import 'scan_cache.dart';
import 'scan_location.dart';
import 'student_cache.dart';

export 'scan_location.dart';

/// Server parity of the staleness decision: the fix is stale when it is more
/// than 2 minutes older than the scan, or arrived more than [maxLocationLead]
/// after it. GPS can finish after the QR is read, hence the second allowance.
bool isLocationFixStale({
  required DateTime trustedReference,
  required DateTime locationCapturedAt,
  Duration tolerance = maxLocationLead,
}) {
  final age = trustedReference.difference(locationCapturedAt);
  return age < -tolerance || age > maxLocationAgeMs;
}

String staleLocationMessage() =>
    'Location fix is stale. Acquire a fresh location and try again.';

/// Converts a fix timestamp into the trusted-clock space. [trustedNow] is the
/// trusted time when the fix was handed over.
DateTime trustedLocationCapturedAt({
  required ScanLocation location,
  required DateTime trustedNow,
}) {
  final deviceNowAtFix = location.deviceNowAtFix;
  if (deviceNowAtFix == null) {
    // No device-clock anchor (unit-test fakes): trust the captured value.
    return location.capturedAt;
  }
  return trustedNow.subtract(
    locationFixAge(
      fixedAt: location.capturedAt,
      deviceNow: deviceNowAtFix,
      trustedNow: trustedNow,
    ),
  );
}

/// Far enough outside the class area that GPS error cannot explain it.
bool _clearlyOutside(ScanLocation location, GeofenceConfig? geofence) {
  if (geofence == null) return false;
  final distance = haversineDistance(
    location.latitude,
    location.longitude,
    geofence.latitude,
    geofence.longitude,
  );
  return distance - location.accuracyMeters > geofence.radiusMeters;
}

String outsideClassAreaMessage(double distanceMeters, double radiusMeters) =>
    'You are ${distanceMeters.round()} m from the class location '
    '(${radiusMeters.round()} m geofence), so you are not checked in. Move '
    'into the class area and scan again.';

const String outsideAttemptSentNote =
    'This attempt and your location were sent to your instructor.';

const String fakeGpsMessage =
    'A fake-location (mock GPS) app is running on this phone, so you are not '
    'checked in. Turn it off and scan again.';

const String fakeGpsAttemptSentNote =
    'This attempt was reported to your instructor and recorded in the audit log.';

const String fakeGpsAttemptSavedNote =
    'This attempt is saved on this phone and will be reported to your '
    'instructor when you reconnect.';

const String outsideAttemptSavedNote =
    'This attempt and your location are saved on this phone and will be sent '
    'to your instructor when you reconnect.';

/// Whether a face-to-face class that has not ended falls on [campusDay].
bool hasInPersonClassOn(List<Session> sessions, String campusDay) {
  return sessions.any(
    (session) =>
        session.mode == SessionMode.inPerson &&
        session.date == campusDay &&
        (session.endedAt ?? '').isEmpty,
  );
}

/// Statuses that mean a check-in (or a decision about it) already exists.
const Set<AttendanceStatus> _checkedInStatuses = <AttendanceStatus>{
  AttendanceStatus.present,
  AttendanceStatus.late,
  AttendanceStatus.incomplete,
  AttendanceStatus.excused,
  AttendanceStatus.disputed,
};

/// Whether a saved record shows this student already checked in. Mirrors
/// `shared/src/utils/check-in.ts`.
///
/// Starting a class creates a `pending` row for every enrolled student before
/// anyone has scanned, so the existence of a row proves nothing.
bool attendanceAlreadySavedOnDevice({
  required List<AttendanceRecord> cachedRecords,
  required String studentId,
  required bool online,
  String? checkpoint,
}) {
  return cachedRecords.any((record) {
    if (record.studentId != studentId) return false;
    if (!online) return _checkedInStatuses.contains(record.status);
    final end = checkpoint == 'end';
    final time = end ? record.checkOutTime : record.checkInTime;
    final status = end ? record.checkOutStatus : record.checkInStatus;
    return (time ?? '').isNotEmpty || _checkedInStatuses.contains(status);
  });
}

/// Web/RN already-saved short-circuit copy.
const String alreadySavedOnDeviceMessage =
    'Attendance for this session was already saved on this device.';

/// Web/RN queue-side accuracy assertion copy (`api-client.ts:1334-1337`).
const String poorLocationAccuracyMessage =
    'Location accuracy is too poor to verify attendance';

/// Web/RN offline signature-rejection copy (`api-client.ts:1295-1299`).
const String qrTokenSignatureInvalidMessage =
    'This QR code is not from your professor’s class. Scan the one on the screen.';

/// A QR code that belongs to another class than the one this phone has saved.
const String qrCodeNotThisClassMessage =
    'This QR code is for a different class. Scan the one on your professor’s screen.';

/// Offline no-key rejection copy (SW-6). The fail-closed policy is unchanged
/// (RN parity); only the diagnosis is honest: the cached session simply never
/// carried the instructor's public key, so "signature invalid" would send the
/// student chasing the wrong problem.
const String offlineVerificationKeyMissingMessage =
    'This class is not saved on your phone yet. Connect to the internet once, '
    'then try again.';

final scanLocationReaderProvider = Provider<ScanLocationReader>((ref) {
  final deviceNow = ref.watch(deviceNowProvider);
  final finder = ScanLocationFinder(
    source: const GeolocatorGpsSource(),
    deviceNow: deviceNow,
    fixAge: (fixedAt) => locationFixAge(
      fixedAt: fixedAt,
      deviceNow: deviceNow(),
      trustedNow: ref.read(trustedClockProvider).now(deviceNow: deviceNow),
    ),
  );
  ref.onDispose(finder.release);
  return finder;
});

enum ScanOutcomeKind { success, offlineQueued, rejected, error, pinRequired }

class StudentScanOutcome {
  const StudentScanOutcome({
    required this.kind,
    required this.title,
    required this.message,
    this.status,
  });

  final ScanOutcomeKind kind;
  final String title;
  final String message;
  final AttendanceStatus? status;

  bool get isPositive =>
      kind == ScanOutcomeKind.success || kind == ScanOutcomeKind.offlineQueued;
}

String sanitizeScannedToken(String raw) {
  var token = raw.trim();
  while (token.length >= 2 &&
      ((token.startsWith('"') && token.endsWith('"')) ||
          (token.startsWith("'") && token.endsWith("'")))) {
    token = token.substring(1, token.length - 1).trim();
  }
  return token.replaceAll(RegExp(r'\s+'), '');
}

/// The full student scan pipeline: decode -> trusted-clock window -> mode ->
/// PIN -> geolocation/geofence -> device-security evidence -> POST ->
/// encrypted offline queue on transport failure (with local Ed25519
/// verification, the already-saved guard, and the queue-side
/// accuracy/staleness assertions). UI-free so it can be unit-tested without
/// a camera.
class StudentScanService {
  StudentScanService({
    required this.attendanceApi,
    required this.sessionsApi,
    required this.database,
    required this.trustedClock,
    required this.locationReader,
    required this.deviceId,
    required this.deviceNow,
    this.pinVault,
    this.deviceSecurityProber,
    String Function()? newReceiptId,
  }) : newReceiptId = newReceiptId ?? const Uuid().v4;

  final AttendanceApi attendanceApi;
  final SessionsApi sessionsApi;
  final AppDatabase database;
  final TrustedClock trustedClock;
  final ScanLocationReader locationReader;
  final Future<String> Function() deviceId;
  final DateTime Function() deviceNow;
  final AttendancePinVault? pinVault;

  /// On-device anti-cheat capture; null prober disables evidence gathering
  /// (tests may inject a scripted prober).
  final DeviceSecurityProber? deviceSecurityProber;
  final String Function() newReceiptId;

  Future<StudentScanOutcome> submitToken({
    required String rawToken,
    required User student,
    required ScanInputChannel channel,
    String? pin,
  }) async {
    final token = sanitizeScannedToken(rawToken);
    if (token.isEmpty) {
      return _rejected('Scan an instructor QR code to check in.');
    }

    final payload = decodeTokenPayload(token);
    if (payload == null) {
      return _rejected(
        'That does not look like a PolyCheck class QR code. Scan the one on your professor’s screen.',
      );
    }

    final trustedNowMs = trustedClock.nowMs(deviceNow: deviceNow);
    final validity = isTokenInValidityWindow(payload, trustedNowMs);
    if (!validity.valid) {
      return _rejected(
        'This QR code has expired. Ask your instructor to generate a new one.',
      );
    }

    if (payload.pinRequired) {
      if (pin == null || pin.trim().isEmpty) {
        return const StudentScanOutcome(
          kind: ScanOutcomeKind.pinRequired,
          title: 'MEETING PIN REQUIRED',
          message: 'Enter the 2–4 digit PIN announced in class.',
        );
      }
      if (!isValidPinFormat(pin.trim())) {
        return _rejected('Enter the 2–4 digit PIN announced in class.');
      }
    }

    Session? session;
    try {
      session = await sessionsApi.getSession(payload.sessionId);
      await database.upsertSessions(student.id, <Session>[session]);
    } catch (_) {
      session = await readCachedSession(
        database,
        student.id,
        payload.sessionId,
      );
    }

    final online =
        payload.mode == SessionMode.online ||
        session?.mode == SessionMode.online;

    double? latitude;
    double? longitude;
    double? accuracyMeters;
    double? haversineMeters;
    bool? mocked;
    DateTime? locationCapturedAt;
    // Set when the phone is outside the class area. The scan is still sent:
    // the server refuses it and keeps it as evidence for the instructor.
    ({double distance, double radius})? outside;
    // Set when a fake-location app is supplying the GPS. Never accepted, but
    // always sent: the instructor sees it on the check-in map and it goes into
    // the administrator's audit log.
    var fakeGps = false;

    if (!online) {
      ScanLocation location;
      try {
        location = await locationReader.current();
      } on ScanLocationInaccurate catch (error) {
        if (!_clearlyOutside(error.location, session?.geofence)) {
          return _rejected(error.message);
        }
        location = error.location;
      } on ScanLocationException catch (error) {
        return _rejected(error.message);
      } on Object {
        return _rejected(
          'Your location could not be verified. Turn on GPS and try again.',
        );
      }
      fakeGps = location.isMocked;

      // Judged against the moment the QR was read; GPS may have finished later.
      final capturedAt = trustedLocationCapturedAt(
        location: location,
        trustedNow: trustedClock.now(deviceNow: deviceNow),
      );
      if (!fakeGps &&
          isLocationFixStale(
            trustedReference: DateTime.fromMillisecondsSinceEpoch(
              trustedNowMs,
              isUtc: true,
            ),
            locationCapturedAt: capturedAt,
          )) {
        return _rejected(staleLocationMessage());
      }

      final geofence = session?.geofence;
      if (geofence != null) {
        final distance = haversineDistance(
          location.latitude,
          location.longitude,
          geofence.latitude,
          geofence.longitude,
        );
        haversineMeters = distance;
        if (distance > geofence.radiusMeters) {
          outside = (distance: distance, radius: geofence.radiusMeters);
        }
      }

      latitude = location.latitude;
      longitude = location.longitude;
      accuracyMeters = location.accuracyMeters;
      mocked = location.isMocked;
      locationCapturedAt = capturedAt;
    }

    final scannedAt = DateTime.fromMillisecondsSinceEpoch(
      trustedNowMs,
      isUtc: true,
    );
    final clientAttemptId = newReceiptId();
    var deviceIdValue = '';
    try {
      deviceIdValue = await deviceId();
    } catch (_) {
      deviceIdValue = '';
    }

    // Anti-cheat snapshot (A-x): rooted/hooked/emulator evidence rides on
    // every submission so the server can dispute (`rooted_device` /
    // `hook_detected` / `emulator_detected`); probe failures are closed safe.
    DeviceSecurityEvidence? deviceEvidence;
    try {
      deviceEvidence = await deviceSecurityProber?.probe();
    } on Object {
      deviceEvidence = null;
    }

    final evidence = ScanEvidenceInput(
      clientAttemptId: clientAttemptId,
      accuracyMeters: accuracyMeters,
      locationCapturedAt: locationCapturedAt?.toIso8601String(),
      mocked: mocked,
      inputChannel: channel,
      deviceSecurity: deviceEvidence,
    );

    try {
      final record = await attendanceApi.submitScan(
        sessionId: payload.sessionId,
        studentId: student.id,
        studentName: student.fullName,
        lat: latitude,
        lon: longitude,
        deviceId: deviceIdValue,
        qrToken: token,
        scannedAt: scannedAt.toIso8601String(),
        evidence: evidence,
        pin: pin?.trim(),
      );
      return _successOutcome(record, payload);
    } on ApiRequestError catch (error) {
      if (error.isNetworkFailure) {
        // A-h parity: the offline path verifies the scanned token against the
        // cached teacher public key *before* queueing an invalid signature
        // (`api-client.ts:1295-1299`). Both a missing key and a failing
        // signature still fail closed exactly like the RN clients — only the
        // diagnosis splits (SW-6): no cached key means the device was never
        // prepared for this class, not that the token was forged.
        // A class this phone already knows is checked here against its saved key and class area. A class created
        // after the phone last connected is not known yet: the check-in is still saved and the server checks it
        // (signature, class area, time) when the phone is back online. Better a saved check-in that is checked
        // later than a student turned away in the classroom.
        final cached = session;
        var knownHere = false;
        if (cached != null) {
          final proof = parseActivatedQrProof(token);
          final issuerKey = cached.qrIssuerPublicKey?.trim();
          final useIssuer =
              proof != null && isVerifiableTeacherPublicKey(issuerKey);
          final publicKeys = sessionSigningKeys(cached);
          if (useIssuer || publicKeys.isNotEmpty) {
            knownHere = true;
            var verified = false;
            if (useIssuer) {
              verified = await verifyActivatedQrProof(token, issuerKey!);
            } else {
              for (final publicKey in publicKeys) {
                verified =
                    verified ||
                    await verifyToken(proof?.teacherToken ?? token, publicKey);
              }
            }
            if (!verified) {
              return _rejected(qrTokenSignatureInvalidMessage);
            }
            if (payload.sessionId != cached.id ||
                payload.sectionId != cached.sectionId ||
                payload.teacherId != cached.teacherId ||
                payload.mode != cached.mode) {
              return _rejected(qrCodeNotThisClassMessage);
            }
            if (!online && cached.geofence == null) {
              return _rejected(
                'The class location is unavailable offline. Prepare for class while connected.',
              );
            }
            final endedAt = DateTime.tryParse(cached.endedAt ?? '');
            if (endedAt != null && scannedAt.isAfter(endedAt)) {
              return _rejected('This class had already ended.');
            }
          }
        }
        if (trustedNowMs < payload.issuedAt - 30000) {
          return _rejected('The QR attendance window has not opened.');
        }

        if (payload.pinRequired) {
          final pinHash = payload.pinHash;
          final verifiedPin =
              pinHash != null &&
              pinHash.isNotEmpty &&
              await verifyMeetingPin(pin!.trim(), pinHash);
          if (!verifiedPin) {
            return _rejected(
              'The meeting PIN could not be verified offline. Reconnect and try again.',
            );
          }
        }

        Future<void> saveToQueue() => database.enqueueAttendanceScan(
          clientReceiptId: clientAttemptId,
          userId: student.id,
          sessionId: payload.sessionId,
          studentId: student.id,
          scannedToken: token,
          checkpoint: payload.checkpoint?.wire,
          inputChannel: channel.wire,
          pinHash: payload.pinRequired ? payload.pinHash : null,
          pin: payload.pinRequired ? pin?.trim() : null,
          latitude: latitude,
          longitude: longitude,
          accuracy: accuracyMeters,
          // In-person only: `locationCapturedAt` is null for online
          // checkpoints (RA 10173), so the replay stays location-free.
          locationCapturedAt: locationCapturedAt,
          haversineDistance: haversineMeters,
          isMocked: mocked ?? false,
          scannedAtUtc: scannedAt,
        );

        if (fakeGps) {
          try {
            final waiting = await database.pendingAttendanceQueue(student.id);
            if (!waiting.any(
              (row) => row.sessionId == payload.sessionId && row.isMocked,
            )) {
              await saveToQueue();
            }
          } catch (_) {
            return _fakeGpsRejected(
              'This attempt could not be saved on this phone.',
            );
          }
          return _fakeGpsRejected(fakeGpsAttemptSavedNote);
        }

        if (outside != null) {
          final area = outside;
          try {
            // One waiting attempt per class is enough evidence.
            final waiting = await database.pendingAttendanceQueue(student.id);
            if (!waiting.any(
              (row) =>
                  row.sessionId == payload.sessionId &&
                  _isOutsideAttempt(row, area.radius),
            )) {
              await saveToQueue();
            }
          } catch (_) {
            return _outsideRejected(
              area,
              'This attempt could not be saved on this phone.',
            );
          }
          return _outsideRejected(area, outsideAttemptSavedNote);
        }

        // Queue-side assertions (RN `api-client.ts:1329-1368` parity): the
        // same accuracy + staleness walls the live check enforced, since a
        // queued scan replays the *captured* evidence later.
        if (!online && (accuracyMeters ?? 0) > maxScanLocationAccuracyMeters) {
          return _rejected(poorLocationAccuracyMessage);
        }
        if (!online &&
            isLocationFixStale(
              trustedReference: scannedAt,
              locationCapturedAt: locationCapturedAt!,
            )) {
          return _rejected(staleLocationMessage());
        }

        if (await _alreadySavedHere(
          student.id,
          payload.sessionId,
          online: online,
          checkpoint: payload.checkpoint?.wire,
          radiusMeters: cached?.geofence?.radiusMeters,
        )) {
          return _rejected(alreadySavedOnDeviceMessage);
        }

        try {
          await saveToQueue();
          if (payload.pinRequired && pin != null) {
            // Memory lane: process lifetime fast-path; the queue row also
            // carries an AES-GCM encrypted copy (cold-start parity B-7).
            pinVault?.remember(clientAttemptId, pin);
          }
        } catch (_) {
          return const StudentScanOutcome(
            kind: ScanOutcomeKind.error,
            title: 'CHECK-IN NOT SAVED',
            message:
                'The check-in could not be submitted or saved on this device. Try again.',
          );
        }
        final flagged = isDeviceSecurityFlagged(deviceEvidence);
        return StudentScanOutcome(
          kind: ScanOutcomeKind.offlineQueued,
          title: 'SAVED ON DEVICE',
          message: flagged
              ? 'You are offline, so your check-in is saved on this phone and '
                    'will be sent when you are back online. This phone was '
                    'flagged for review, so your instructor will look at it.'
              : knownHere
              ? 'You are offline, so your check-in is saved on this phone and '
                    'will be sent when you are back online. Open your '
                    'dashboard to see when it has been sent.'
              : 'You are offline, so your check-in is saved on this phone. This '
                    'class was not on your phone yet, so it will be checked '
                    'when you are back online. Open your dashboard to see when '
                    'it has been sent.',
        );
      }
      if (fakeGps && isFakeGpsRejection(error.message)) {
        return _fakeGpsRejected(fakeGpsAttemptSentNote);
      }
      if (outside != null && isOutsideAreaRejection(error.message)) {
        return _outsideRejected(outside, outsideAttemptSentNote);
      }
      return _rejected(
        error.message.trim().isEmpty
            ? 'Your check-in was rejected.'
            : error.message.trim(),
      );
    } on Object {
      return const StudentScanOutcome(
        kind: ScanOutcomeKind.error,
        title: 'CHECK-IN FAILED',
        message: 'Something went wrong while submitting your check-in.',
      );
    }
  }

  /// A check-in this phone already holds: one waiting to sync, or one the
  /// server confirmed earlier.
  Future<bool> _alreadySavedHere(
    String userId,
    String sessionId, {
    required bool online,
    String? checkpoint,
    double? radiusMeters,
  }) async {
    try {
      final waiting = await database.pendingAttendanceQueue(userId);
      if (waiting.any(
        (row) =>
            row.sessionId == sessionId &&
            (!online || row.checkpoint == checkpoint) &&
            // A saved attempt from outside, or with fake GPS, is evidence, not a check-in.
            !row.isMocked &&
            (online || !_isOutsideAttempt(row, radiusMeters)),
      )) {
        return true;
      }
      return attendanceAlreadySavedOnDevice(
        cachedRecords: await readCachedAttendanceForSession(
          database,
          userId,
          sessionId,
        ),
        studentId: userId,
        online: online,
        checkpoint: checkpoint,
      );
    } on Object {
      // A cache read failure must never lose a check-in.
      return false;
    }
  }

  StudentScanOutcome _successOutcome(
    AttendanceRecord record,
    QRTokenPayload payload,
  ) {
    final isOnline = payload.mode == SessionMode.online;
    final legStatus = isOnline && payload.checkpoint == CheckpointType.end
        ? record.checkOutStatus ?? record.status
        : record.checkInStatus ?? record.status;

    if (record.status == AttendanceStatus.disputed ||
        legStatus == AttendanceStatus.disputed) {
      return const StudentScanOutcome(
        kind: ScanOutcomeKind.success,
        title: 'FLAGGED FOR REVIEW',
        message: 'This check-in was flagged for instructor review.',
        status: AttendanceStatus.disputed,
      );
    }
    if (!record.isSynced) {
      return const StudentScanOutcome(
        kind: ScanOutcomeKind.offlineQueued,
        title: 'SAVED ON DEVICE',
        message:
            'Offline — Pending Sync. Check-in saved securely on this device and queued for sync. Confirmation may require instructor review. Open your dashboard to check sync status.',
      );
    }
    if (legStatus == AttendanceStatus.late) {
      return const StudentScanOutcome(
        kind: ScanOutcomeKind.success,
        title: 'MARKED LATE',
        message: 'Attendance recorded as late.',
        status: AttendanceStatus.late,
      );
    }
    if (legStatus == AttendanceStatus.incomplete) {
      return const StudentScanOutcome(
        kind: ScanOutcomeKind.success,
        title: 'INCOMPLETE ATTENDANCE',
        message:
            'Your check-in was recorded. Remember to scan the end-of-class code.',
        status: AttendanceStatus.incomplete,
      );
    }
    if (legStatus == AttendanceStatus.pending) {
      return const StudentScanOutcome(
        kind: ScanOutcomeKind.success,
        title: 'CHECK-IN RECORDED',
        message:
            'Your check-in was recorded. Scan the next checkpoint when announced.',
        status: AttendanceStatus.pending,
      );
    }
    if (legStatus == AttendanceStatus.absent) {
      return const StudentScanOutcome(
        kind: ScanOutcomeKind.rejected,
        title: 'CHECK-IN REJECTED',
        message: 'The server did not accept this check-in.',
        status: AttendanceStatus.absent,
      );
    }
    return StudentScanOutcome(
      kind: ScanOutcomeKind.success,
      title: 'ATTENDANCE VERIFIED',
      message: isOnline && payload.checkpoint == CheckpointType.end
          ? 'End-of-class check-out recorded.'
          : isOnline
          ? 'Start-of-class check-in recorded.'
          : 'Attendance recorded as present.',
      status: AttendanceStatus.present,
    );
  }

  bool _isOutsideAttempt(OfflineAttendanceQueueRow row, double? radiusMeters) {
    final distance = row.haversineDistance;
    return distance != null && radiusMeters != null && distance > radiusMeters;
  }

  StudentScanOutcome _outsideRejected(
    ({double distance, double radius}) outside,
    String note,
  ) {
    return StudentScanOutcome(
      kind: ScanOutcomeKind.rejected,
      title: 'OUTSIDE CLASS AREA',
      message:
          '${outsideClassAreaMessage(outside.distance, outside.radius)} $note',
    );
  }

  StudentScanOutcome _fakeGpsRejected(String note) {
    return StudentScanOutcome(
      kind: ScanOutcomeKind.rejected,
      title: 'FAKE GPS DETECTED',
      message: '$fakeGpsMessage $note',
    );
  }

  StudentScanOutcome _rejected(String message) {
    return StudentScanOutcome(
      kind: ScanOutcomeKind.rejected,
      title: 'CHECK-IN REJECTED',
      message: message,
    );
  }
}

final studentScanServiceProvider = Provider<StudentScanService>((ref) {
  return StudentScanService(
    attendanceApi: ref.watch(attendanceApiProvider),
    sessionsApi: ref.watch(sessionsApiProvider),
    database: ref.watch(appDatabaseProvider),
    trustedClock: ref.watch(trustedClockProvider),
    locationReader: ref.watch(scanLocationReaderProvider),
    deviceId: () => ref.read(deviceIdentityProvider).getOrCreate(),
    deviceNow: ref.watch(deviceNowProvider),
    pinVault: ref.watch(attendancePinVaultProvider),
    deviceSecurityProber: ref.watch(deviceSecurityProberProvider),
  );
});
