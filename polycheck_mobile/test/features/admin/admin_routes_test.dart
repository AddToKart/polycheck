import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:polycheck_mobile/src/core/router/routes/admin_routes.dart';

/// SW-A: all console screens ride ONE `AdminShell`, so the table is a
/// single `ShellRoute` whose children are the `GoRoute`s (W6 adds the
/// subject catalog + room catalog surfaces and the admin-hosted create form).
/// Inspector detail screens ride OUTSIDE the shell, like faculty detail
/// screens leave their tabs.
void main() {
  test('ships every administrator console route inside one shell', () {
    final shell = adminRoutes.whereType<ShellRoute>().single;
    final routes = shell.routes;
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
        '/admin/reports',
      ]),
    );
    expect(routes.length, 11);
  });

  test('settings arrives as a deep-linkable tab query', () {
    final shell = adminRoutes.whereType<ShellRoute>().single;
    final settings = shell.routes.whereType<GoRoute>().firstWhere(
      (route) => route.path == '/admin/settings',
    );
    expect(settings.builder, isNotNull);
  });

  test('the section inspector rides outside the console shell', () {
    final inspector = adminRoutes.whereType<GoRoute>().firstWhere(
      (route) => route.path == '/admin/sections/:id',
    );
    expect(inspector.builder, isNotNull);
  });
}
