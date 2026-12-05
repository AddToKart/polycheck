import 'package:dio/dio.dart';
import 'package:drift/native.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/data/teacher_signing_key.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/session_cockpit_screen.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../helpers/auth_harness.dart';

class OfflineSessionsApi extends SessionsApi {
  OfflineSessionsApi() : super(Dio());

  static const failure = ApiRequestError(message: 'No connection', status: 0);
  String? attemptedToken;

  @override
  Future<Session> getSession(String id) async => throw failure;

  @override
  Future<Session> activateSession(
    String sessionId, {
    required int validityMinutes,
    int? gracePeriodMinutes,
    required String token,
    bool offlineProof = false,
    TeacherActivationLocation? teacherLocation,
  }) async {
    attemptedToken = token;
    throw failure;
  }
}

class EmptyAttendanceApi extends AttendanceApi {
  EmptyAttendanceApi() : super(Dio());

  @override
  Future<List<ScanAttemptView>> getScanAttempts({String? sessionId}) async =>
      [];
}

class EmptyProofsApi extends ProofsApi {
  EmptyProofsApi() : super(Dio());

  @override
  Future<List<ProofOfClass>> getProofsOfClass(String sessionId) async => [];
}

class OfflineClockApi extends SessionApi {
  OfflineClockApi() : super(Dio());

  @override
  Future<DateTime> healthTimestamp() async => throw OfflineSessionsApi.failure;
}

void main() {
  testWidgets(
    'professor can open a cached session and display a QR without the API',
    (tester) async {
      final database = AppDatabase.forTesting(NativeDatabase.memory());
      addTearDown(database.close);
      final keys = TeacherSigningKeyService(store: InMemorySigningKeyStore());
      final now = DateTime.now().toUtc();
      final api = OfflineSessionsApi();
      const geolocation = MethodChannel('flutter.baseflow.com/geolocator');
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(geolocation, (_) async => false);
      addTearDown(() => messenger.setMockMethodCallHandler(geolocation, null));
      final session = await tester.runAsync(() async {
        final key = await keys.getOrCreate(testFaculty.id);
        final cached = Session(
          id: 'offline-session',
          sectionId: 'sec-1',
          teacherId: testFaculty.id,
          subjectName: 'Software Engineering',
          date: formatCampusDate(now),
          startTime: '00:00',
          endTime: '23:59',
          teacherPublicKey: key.publicKey,
          geofence: const GeofenceConfig(
            latitude: 14.6,
            longitude: 121,
            radiusMeters: 50,
          ),
        );
        await database.writeClockOffset(0, updatedAt: now);
        await database.upsertSessions(testFaculty.id, [cached]);
        return cached;
      });

      tester.view.physicalSize = const Size(1080, 3000);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            appDatabaseProvider.overrideWithValue(database),
            sessionProvider.overrideWith(
              () => FakeSessionController(testFaculty),
            ),
            tokenStoreProvider.overrideWithValue(MemoryTokenStore()),
            sessionsApiProvider.overrideWithValue(api),
            attendanceApiProvider.overrideWithValue(EmptyAttendanceApi()),
            proofsApiProvider.overrideWithValue(EmptyProofsApi()),
            sessionApiProvider.overrideWithValue(OfflineClockApi()),
            teacherSigningKeyServiceProvider.overrideWithValue(keys),
            deviceNowProvider.overrideWithValue(() => now),
          ],
          child: MaterialApp(
            home: SessionCockpitScreen(sessionId: session!.id),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Start class & generate QR'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(TextButton, 'Start class'));
      for (
        var frame = 0;
        frame < 50 && find.byType(QrImageView).evaluate().isEmpty;
        frame++
      ) {
        await tester.pump(const Duration(milliseconds: 100));
        // Crypto and SQLite can complete on the real event loop.
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 10)),
        );
      }

      expect(find.byType(QrImageView), findsOneWidget);
      final saved = await tester.runAsync(
        () => database.select(database.pendingFacultyActivations).getSingle(),
      );
      expect(api.attemptedToken, isNotEmpty);
      expect(saved?.token, api.attemptedToken);
      expect(
        find.textContaining('Activation saved on this phone'),
        findsWidgets,
      );
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump(const Duration(seconds: 1));
    },
  );
}
