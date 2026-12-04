import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_models.dart';
import 'package:polycheck_mobile/src/core/api/api_providers.dart';
import 'package:polycheck_mobile/src/core/database/app_database.dart';
import 'package:polycheck_mobile/src/core/models/mfa.dart';
import 'package:polycheck_mobile/src/core/models/user.dart';
import 'package:polycheck_mobile/src/core/network/api_error.dart';
import 'package:polycheck_mobile/src/core/network/dio_client.dart';
import 'package:polycheck_mobile/src/core/providers/maintenance_provider.dart';
import 'package:polycheck_mobile/src/core/providers/session_provider.dart';
import 'package:polycheck_mobile/src/core/router/router_decision.dart';
import 'package:polycheck_mobile/src/core/router/routes/app_routes.dart';
import 'package:polycheck_mobile/src/core/theme/brand_theme.dart';
import 'package:polycheck_mobile/src/core/widgets/campus_button.dart';
import 'package:polycheck_mobile/src/features/auth/presentation/faculty_login_screen.dart';

import '../../helpers/auth_harness.dart';

/// Two-step sign-in in the app: the code step after the password, the forced
/// setup route, and the error fields the login screen reads.
void main() {
  RouteDecision decide(String location, User user) => decideRoute(
    location: location,
    status: SessionStatus.signedIn,
    user: user,
    maintenanceActive: false,
    hasExpiredSession: false,
    lastRole: null,
    officerPresident: false,
    officerQac: false,
  );

  group('routing', () {
    const pendingAdmin = User(
      id: 'admin-1',
      fullName: 'Admin One',
      role: UserRole.superAdmin,
      mfaSetupRequired: true,
    );
    const professor = User(
      id: 'prof-1',
      fullName: 'Prof One',
      role: UserRole.teacher,
    );
    const student = User(id: 's-1', fullName: 'Student One');

    test('an admin who must set it up can only reach the setup screen', () {
      expect(
        decide('/admin/dashboard', pendingAdmin).redirect,
        AppRoutes.mfaSetup,
      );
      expect(decide('/profile', pendingAdmin).redirect, AppRoutes.mfaSetup);
      expect(decide(AppRoutes.mfaSetup, pendingAdmin).allowed, isTrue);
      expect(decide(AppRoutes.maintenance, pendingAdmin).allowed, isTrue);
    });

    test('the password change comes before the setup', () {
      final both = pendingAdmin.copyWith(mustChangePassword: true);
      expect(
        decide('/admin/dashboard', both).redirect,
        AppRoutes.forcePasswordChange,
      );
    });

    test('staff may open the setup from the profile; students may not', () {
      expect(decide(AppRoutes.mfaSetup, professor).allowed, isTrue);
      expect(
        decide(AppRoutes.mfaSetup, student).redirect,
        AppRoutes.studentHome,
      );
    });

    test('the setup screen is never a post-login destination', () {
      expect(
        resolvePostLoginDestination(
          redirect: AppRoutes.mfaSetup,
          role: AppRole.faculty,
          user: professor,
        ),
        isNull,
      );
    });
  });

  test('reads the mfa_required answer', () {
    final error = ApiRequestError.fromDio(
      DioException(
        requestOptions: RequestOptions(path: '/auth/mobile/login/faculty'),
        response: Response<dynamic>(
          requestOptions: RequestOptions(path: '/auth/mobile/login/faculty'),
          statusCode: 401,
          data: <String, dynamic>{
            'code': 'mfa_required',
            'message': 'Enter the 6-digit code from your authenticator app.',
            'mfaToken': 'tok-1',
            'mfaMethods': ['totp', 'backup_code', 'email'],
            'emailHint': 'a***@example.edu.ph',
          },
        ),
      ),
    );
    expect(error.isMfaRequired, isTrue);
    expect(error.mfaToken, 'tok-1');
    expect(error.mfaMethods, ['totp', 'backup_code', 'email']);
    expect(error.emailHint, 'a***@example.edu.ph');
    expect(sixDigits('12 34-567'), '123456');
  });

  testWidgets('asks for a code after the password, then sends it', (
    tester,
  ) async {
    var calls = 0;
    late FakeSessionApi api;
    api = FakeSessionApi(
      onLoginFaculty: (email, password, deviceId) async {
        calls += 1;
        if (api.lastMfaCode == null) {
          throw const ApiRequestError(
            message: 'Enter the 6-digit code from your authenticator app.',
            status: 401,
            code: 'mfa_required',
            mfaToken: 'tok-1',
            mfaMethods: ['totp', 'backup_code', 'email'],
            emailHint: 'j***@example.edu.ph',
          );
        }
        return const LoginResult(
          user: User(
            id: 'prof-1',
            fullName: 'Juan Dela Cruz',
            role: UserRole.teacher,
            mfaEnabled: true,
          ),
          token: 'bearer',
        );
      },
    );
    final database = createTestDatabase();
    addTearDown(database.close);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          sessionApiProvider.overrideWithValue(api),
          tokenStoreProvider.overrideWithValue(MemoryTokenStore()),
          deviceIdentityProvider.overrideWithValue(TestDeviceIdentity()),
          appDatabaseProvider.overrideWithValue(database),
          maintenanceProvider.overrideWith(
            () => FakeMaintenanceController(const MaintenanceState()),
          ),
        ],
        child: MaterialApp(
          theme: BrandTheme.light,
          home: const FacultyLoginScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.enterText(
      find.byType(TextField).at(0),
      'juan.delacruz@example.edu.ph',
    );
    await tester.enterText(find.byType(TextField).at(1), 'ValidPassw0rd!');
    await tester.tap(find.widgetWithText(CampusButton, 'Sign in'));
    await tester.pumpAndSettle();

    expect(find.text('Enter your code'), findsOneWidget);
    expect(find.text('Email me a code at j***@example.edu.ph'), findsOneWidget);
    expect(find.text('Lost your phone? Use a backup code'), findsOneWidget);

    await tester.enterText(find.byType(TextField).first, '123456');
    await tester.tap(find.byKey(const ValueKey('mfa-login-submit')));
    await tester.pump();
    expect(calls, 2);
    expect(api.lastMfaCode, '123456');
  });
}
