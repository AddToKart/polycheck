import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/database/session_cache.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/core/sync/faculty_qr_activation_queue.dart';
import 'package:polycheck_mobile/src/features/faculty/data/teacher_signing_key.dart';

class FakeActivationApi extends SessionsApi {
  FakeActivationApi() : super(Dio());

  int posts = 0;
  String? sentToken;
  TeacherActivationLocation? sentLocation;
  ApiRequestError? error;
  late Session remote;

  @override
  Future<Session> activateSession(
    String sessionId, {
    required int validityMinutes,
    int? gracePeriodMinutes,
    required String token,
    bool offlineProof = false,
    TeacherActivationLocation? teacherLocation,
  }) async {
    posts++;
    sentToken = token;
    sentLocation = teacherLocation;
    if (error != null) throw error!;
    return remote;
  }

  @override
  Future<Session> getSession(String id) async => remote;
}

void main() {
  const teacher = User(
    id: 'prof-1',
    fullName: 'Professor',
    role: UserRole.teacher,
  );
  final now = DateTime.utc(2026, 12, 1, 2);
  late AppDatabase database;
  late FakeActivationApi api;
  late FacultyQrActivationQueue queue;
  late Session session;
  late String token;
  late String currentOwner;

  setUp(() async {
    database = AppDatabase.forTesting(NativeDatabase.memory());
    await database.writeClockOffset(0, updatedAt: now);
    api = FakeActivationApi();
    currentOwner = teacher.id;
    queue = FacultyQrActivationQueue(
      database: database,
      api: api,
      currentTeacherId: () => currentOwner,
    );
    final keys = TeacherSigningKeyService(store: InMemorySigningKeyStore());
    final key = await keys.getOrCreate(teacher.id);
    session = Session(
      id: 'session-1',
      sectionId: 'section-1',
      subjectName: 'Systems',
      date: '2026-12-01',
      teacherId: teacher.id,
      teacherPublicKey: key.publicKey,
      geofence: const GeofenceConfig(
        latitude: 14.6,
        longitude: 121,
        radiusMeters: 50,
      ),
    );
    token = await keys.signPayload(
      buildInPersonTokenPayload(
        session: session,
        teacher: teacher,
        issuedAtMs: now.millisecondsSinceEpoch,
        validityMinutes: 5,
        gracePeriodMinutes: 10,
      ),
      key,
    );
  });

  tearDown(() async => database.close());

  Future<Session> save({TeacherActivationLocation? location}) => queue.save(
    userId: teacher.id,
    session: session,
    token: token,
    signingPublicKey: session.teacherPublicKey!,
    deviceNow: now,
    location: location,
  );

  test(
    'projects a locally signed QR and retains the exact activation until reconnect',
    () async {
      const location = TeacherActivationLocation(
        latitude: 14.6,
        longitude: 121,
      );
      final local = await save(location: location);
      expect(local.qrToken, token);
      expect(local.isActive, isTrue);
      expect(
        local.qrTokenExpiresAt,
        now.add(const Duration(minutes: 5)).toIso8601String(),
      );

      // Reopening the cockpit or rebuilding its controller uses the durable row.
      final base = (await readCachedSession(database, teacher.id, session.id))!;
      final restarted = FacultyQrActivationQueue(
        database: database,
        api: api,
        currentTeacherId: () => currentOwner,
      );
      final saved = await restarted.read(teacher.id, session.id);
      expect(base.isActive, isFalse);
      expect(restarted.localSession(base, saved).qrToken, token);

      api.error = const ApiRequestError(message: 'offline', status: 0);
      await restarted.drain(teacher.id);
      expect((await restarted.read(teacher.id, session.id))?.token, token);

      currentOwner = 'different-professor';
      await restarted.drain(teacher.id);
      expect(api.posts, 1);

      currentOwner = teacher.id;
      api.error = null;
      api.remote = local;
      await Future.wait([
        restarted.drain(teacher.id),
        restarted.drain(teacher.id),
      ]);
      expect(api.posts, 2);
      expect(api.sentToken, token);
      expect(api.sentLocation?.latitude, location.latitude);
      expect(await restarted.read(teacher.id, session.id), isNull);
      expect(
        (await readCachedSession(database, teacher.id, session.id))?.isActive,
        isTrue,
      );
    },
  );

  test(
    'reconciles when an online student has already activated the same QR',
    () async {
      api.remote = await save();
      api.error = const ApiRequestError(message: 'already active', status: 409);

      await queue.drain(teacher.id);

      expect(api.posts, 1);
      expect(await queue.read(teacher.id, session.id), isNull);
      expect(
        (await readCachedSession(database, teacher.id, session.id))?.qrToken,
        token,
      );
    },
  );

  test(
    'keeps a server rejection for the professor and removes the local active state',
    () async {
      await save();
      api.error = const ApiRequestError(
        message: 'QR token signature is invalid',
        status: 400,
      );

      await queue.drain(teacher.id);
      await queue.drain(teacher.id);

      final saved = await queue.read(teacher.id, session.id);
      expect(api.posts, 1);
      expect(saved?.lastError, 'QR token signature is invalid');
      expect(queue.localSession(session, saved).isActive, isFalse);
    },
  );

  test(
    'refuses to queue if this phone key differs from the last synced key',
    () async {
      await expectLater(
        queue.save(
          userId: teacher.id,
          session: session,
          token: token,
          signingPublicKey: 'other-key',
          deviceNow: now,
        ),
        throwsA(isA<ApiRequestError>()),
      );
      expect(await queue.read(teacher.id, session.id), isNull);
    },
  );
}
