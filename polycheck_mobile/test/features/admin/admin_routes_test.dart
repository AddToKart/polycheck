import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:polycheck_mobile/src/core/router/routes/admin_routes.dart';

/// SW-A: all console screens ride ONE `AdminShell`, so the table is a
/// single `ShellRoute` whose children are the `GoRoute`s (W6 adds the
/// subject catalog + room catalog surfaces and the admin-hosted create form).
void main() {
  test('ships every administrator console route inside one shell', () {
    expect(adminRoutes.length, 1);
    final shell = adminRoutes.single;
    expect(shell, isA<ShellRoute>());

    final routes = (shell as ShellRoute).routes;
    final paths = routes.whereType<GoRoute>().map((route) => route.path);
    expect(
      paths,
      containsAll(<String>[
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
      ]),
    );
    expect(routes.length, 10);
  });

  test('settings arrives as a deep-linkable tab query', () {
    final shell = adminRoutes.single as ShellRoute;
    final settings = shell.routes.whereType<GoRoute>().firstWhere(
      (route) => route.path == '/admin/settings',
    );
    expect(settings.builder, isNotNull);
  });
}
