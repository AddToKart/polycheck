import 'package:drift/drift.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/api_providers.dart';
import '../api/sessions_api.dart';
import '../database/app_database.dart';
import '../models/api.dart';
import '../models/session.dart';
import '../models/user.dart';
import '../network/api_error.dart';
import '../providers/session_provider.dart';
import '../providers/trusted_clock.dart';
import '../utils/token_crypto.dart';

final facultyQrActivationQueueProvider = Provider<FacultyQrActivationQueue>(
  (ref) => FacultyQrActivationQueue(
    database: ref.watch(appDatabaseProvider),
    api: ref.watch(sessionsApiProvider),
    currentTeacherId: () {
      final user = ref.read(sessionProvider).user;
      return user?.role == UserRole.teacher ? user?.id : null;
    },
  ),
);

/// Persists the exact teacher-signed token before showing it to students.
class FacultyQrActivationQueue {
  FacultyQrActivationQueue({
    required this.database,
    required this.api,
    required this.currentTeacherId,
  });

  final AppDatabase database;
  final SessionsApi api;
  final String? Function() currentTeacherId;
  final _draining = <String, Future<void>>{};

  Future<PendingFacultyActivationRow?> read(String userId, String sessionId) {
    return (database.select(database.pendingFacultyActivations)..where(
          (row) => row.userId.equals(userId) & row.sessionId.equals(sessionId),
        ))
        .getSingleOrNull();
  }

  Future<Session> save({
    required String userId,
    required Session session,
    required String token,
    required String signingPublicKey,
    required DateTime deviceNow,
    TeacherActivationLocation? location,
  }) async {
    if (currentTeacherId() != userId ||
        session.teacherId != userId ||
        session.mode != SessionMode.inPerson ||
        session.geofence == null ||
        session.isActive ||
        session.endedAt != null ||
        session.qrToken != null ||
        session.teacherPublicKey != signingPublicKey) {
      throw const ApiRequestError(
        message:
            'Open this in-person session online and prepare this phone for offline QR.',
        status: 400,
      );
    }
    final offset = await database.readClockOffsetMs();
    final measuredAt = await database.readClockOffsetAt();
    if (offset == null ||
        measuredAt == null ||
        deviceNow.toUtc().difference(measuredAt) >
            TrustedClockNotifier.maxPersistedAge) {
      throw const ApiRequestError(
        message:
            'Connect once to refresh the attendance clock before generating an offline QR.',
        status: 400,
      );
    }
    final payload = decodeTokenPayload(token);
    final now = deviceNow.millisecondsSinceEpoch + offset;
    if (payload == null ||
        payload.sessionId != session.id ||
        payload.sectionId != session.sectionId ||
        payload.teacherId != userId ||
        payload.mode != SessionMode.inPerson ||
        payload.issuedAt > now + 30 * 1000 ||
        !isTokenInValidityWindow(payload, now).valid ||
        !await verifyToken(token, signingPublicKey)) {
      throw const ApiRequestError(
        message:
            'The QR could not be verified for this session. Generate a new QR.',
        status: 400,
      );
    }
    return database.transaction(() async {
      if (currentTeacherId() != userId) {
        throw const ApiRequestError(
          message: 'Your account changed. Open the session again.',
          status: 401,
        );
      }
      final existing = await read(userId, session.id);
      if (existing != null) {
        if (existing.lastError == null) {
          final queued = localSession(session, existing);
          if (queued.isActive) return queued;
        }
        throw const ApiRequestError(
          message:
              'An earlier activation needs to be resolved online before you can start this session.',
          status: 409,
        );
      }
      await database.upsertSessions(userId, [session]);
      await database
          .into(database.pendingFacultyActivations)
          .insert(
            PendingFacultyActivationsCompanion.insert(
              userId: userId,
              sessionId: session.id,
              token: token,
              latitude: Value(location?.latitude),
              longitude: Value(location?.longitude),
              locationOverride: Value(location?.overrideFlag ?? false),
              queuedAt: deviceNow.toUtc(),
            ),
          );
      return _applyToken(session, token, payload);
    });
  }

  /// The server's active or ended session wins over the local projection.
  Session localSession(Session session, PendingFacultyActivationRow? queued) {
    if (queued == null ||
        queued.lastError != null ||
        session.isActive ||
        session.endedAt != null ||
        session.qrToken != null ||
        session.teacherId != queued.userId ||
        session.mode != SessionMode.inPerson) {
      return session;
    }
    final payload = decodeTokenPayload(queued.token);
    if (payload == null ||
        payload.sessionId != session.id ||
        payload.sectionId != session.sectionId ||
        payload.teacherId != session.teacherId) {
      return session;
    }
    return _applyToken(session, queued.token, payload);
  }

  Session _applyToken(Session session, String token, QRTokenPayload payload) {
    final issuedAt = DateTime.fromMillisecondsSinceEpoch(
      payload.issuedAt,
      isUtc: true,
    );
    return session.copyWith(
      isActive: true,
      qrToken: token,
      qrGeneratedAt: issuedAt.toIso8601String(),
      qrTokenExpiresAt: issuedAt
          .add(Duration(minutes: payload.validityMinutes))
          .toIso8601String(),
      qrValidityMinutes: payload.validityMinutes,
      gracePeriodMinutes: payload.gracePeriodMinutes,
    );
  }

  Future<void> drain(String userId) {
    if (currentTeacherId() != userId) return Future<void>.value();
    return _draining.putIfAbsent(
      userId,
      () => _drain(userId).whenComplete(() {
        _draining.remove(userId);
      }),
    );
  }

  Future<void> _drain(String userId) async {
    final rows =
        await (database.select(database.pendingFacultyActivations)
              ..where(
                (row) => row.userId.equals(userId) & row.lastError.isNull(),
              )
              ..orderBy([(row) => OrderingTerm.asc(row.queuedAt)]))
            .get();
    for (final row in rows) {
      if (currentTeacherId() != userId) return;
      final payload = decodeTokenPayload(row.token);
      if (payload == null) {
        await _markFailed(row, 'The saved QR could not be read.');
        continue;
      }
      try {
        final activated = await api.activateSession(
          row.sessionId,
          validityMinutes: payload.validityMinutes,
          gracePeriodMinutes: payload.gracePeriodMinutes,
          token: row.token,
          teacherLocation: row.latitude == null || row.longitude == null
              ? null
              : TeacherActivationLocation(
                  latitude: row.latitude!,
                  longitude: row.longitude!,
                  overrideFlag: row.locationOverride,
                ),
        );
        await complete(userId, activated, row.token);
      } on ApiRequestError catch (error) {
        if (_shouldRetry(error)) return;
        if (error.status == 409 && !error.isTeacherLocationRejected) {
          try {
            final remote = await api.getSession(row.sessionId);
            final token = remote.qrToken;
            if (token == row.token ||
                (token != null &&
                    parseActivatedQrProof(token)?.teacherToken == row.token)) {
              await complete(userId, remote, row.token);
              continue;
            }
          } on ApiRequestError catch (lookupError) {
            if (_shouldRetry(lookupError)) return;
          }
        }
        await _markFailed(row, error.message);
      }
    }
  }

  Future<void> complete(String userId, Session session, String token) async {
    if (currentTeacherId() != userId) return;
    await database.transaction(() async {
      await database.upsertSessions(userId, [session]);
      await (database.delete(database.pendingFacultyActivations)..where(
            (row) =>
                row.userId.equals(userId) &
                row.sessionId.equals(session.id) &
                row.token.equals(token),
          ))
          .go();
    });
  }

  Future<void> _markFailed(
    PendingFacultyActivationRow activation,
    String message,
  ) async {
    await (database.update(database.pendingFacultyActivations)..where(
          (row) =>
              row.userId.equals(activation.userId) &
              row.sessionId.equals(activation.sessionId) &
              row.token.equals(activation.token),
        ))
        .write(PendingFacultyActivationsCompanion(lastError: Value(message)));
  }

  bool _shouldRetry(ApiRequestError error) =>
      error.isNetworkFailure ||
      error.status == 401 ||
      error.status == 408 ||
      error.status == 429 ||
      error.isPasswordChangeRequired;
}
