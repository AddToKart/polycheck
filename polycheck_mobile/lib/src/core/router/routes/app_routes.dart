/// Canonical route paths shared by the router, guards, and auth screens.
abstract final class AppRoutes {
  static const String portal = '/';
  static const String studentLogin = '/login/student';
  static const String facultyLogin = '/login/faculty';
  static const String forgotPassword = '/forgot-password';
  static const String forcePasswordChange = '/force-password-change';
  static const String maintenance = '/maintenance';

  /// Two-step sign-in setup: forced for roles that require it, also opened
  /// from the profile by staff who choose to turn it on.
  static const String mfaSetup = '/mfa-setup';

  /// Cold-start restore gate (FLR-02).
  ///
  /// Protected routes are never rendered while the session is
  /// `unknown`/`restoring`/`authenticating`; the guard parks the requested
  /// location here as `?redirect=<target>` and resolves it once the session
  /// state is authoritative.
  static const String boot = '/boot';

  static const String profile = '/profile';
  static const String assistant = '/assistant';

  /// Shared authenticated surfaces registered by the surface wave.
  ///
  /// `/profile?tab=...` stays the canonical shape; the standalone aliases
  /// below exist for deep links and notification destinations.
  static const String notifications = '/notifications';
  static const String privacy = '/privacy';
  static const String profileReports = '/profile/reports';

  static const String studentHome = '/student/dashboard';
  static const String facultyHome = '/faculty/dashboard';
  static const String adminHome = '/admin/dashboard';

  static const String studentPrefix = '/student';
  static const String facultyPrefix = '/faculty';
  static const String adminPrefix = '/admin';

  static const Set<String> authPaths = <String>{
    portal,
    studentLogin,
    facultyLogin,
    forgotPassword,
    maintenance,
  };

  static const Set<String> sharedPaths = <String>{
    profile,
    assistant,
    notifications,
    privacy,
    profileReports,
  };

  /// Every registered administrator console route.
  ///
  /// Designation-scoped subsets are enforced by the guard; unknown
  /// `/admin/*` paths redirect instead of dead-ending on the error screen.
  static const Set<String> adminPaths = <String>{
    '/admin/dashboard',
    '/admin/users',
    '/admin/settings',
    '/admin/audit-logs',
    '/admin/server-status',
    '/admin/system-reports',
    '/admin/search',
    '/admin/subjects',
    '/admin/subjects/create',
    '/admin/rooms',
    '/admin/reports',
    '/admin/it-console',
  };

  /// Console detail screens with a parameter: any path under these prefixes
  /// passes the guard for the roles allowed into the console itself.
  static const List<String> adminPathPrefixes = <String>['/admin/sections/'];

  static const Set<String> loginPaths = <String>{studentLogin, facultyLogin};
}
