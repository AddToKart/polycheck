import 'package:go_router/go_router.dart';

import '../../../features/admin/domain/admin_settings.dart';
import '../../../features/admin/presentation/admin_dashboard_screen.dart';
import '../../../features/admin/presentation/admin_reports_screen.dart';
import '../../../features/admin/presentation/admin_rooms_screen.dart';
import '../../../features/admin/presentation/admin_section_inspector_screen.dart';
import '../../../features/faculty/presentation/monitoring_form_screen.dart';
import '../../../features/admin/presentation/admin_subjects_screen.dart';
import '../../../features/admin/presentation/audit_logs_screen.dart';
import '../../../features/admin/presentation/global_search_screen.dart';
import '../../../features/admin/presentation/server_status_screen.dart';
import '../../../features/admin/presentation/it_console_screen.dart';
import '../../../features/admin/presentation/settings_screen.dart';
import '../../../features/admin/presentation/system_reports_screen.dart';
import '../../../features/admin/presentation/users_screen.dart';
import '../../../features/admin/presentation/widgets/admin_shell.dart';
import '../../../features/faculty/presentation/subject_create_screen.dart';

/// Super-admin / designation console routes (Phase 3.5 + W6 catalog).
///
/// Every console screen rides ONE [AdminShell] (persistent, designation-aware
/// bottom navigation), so deep links and section switches keep the same
/// chrome. Visibility is enforced by `adminAccessFor` inside every screen and
/// by `canOpenAdminPath` in the router guard, which sits above this shell; the
/// shell only renders the bar when the account's filtered section list has at
/// least two entries (a single-section console stays
/// popup-only).
///
/// `/admin/subjects/create` renders the same [SubjectCreateScreen] the faculty
/// suite uses (it stays for admins under D-A); its back behavior handles both
/// hosts because it never assumes a specific parent route.
final List<RouteBase> adminRoutes = <RouteBase>[
  ShellRoute(
    builder: (context, state, child) =>
        AdminShell(location: state.uri.path, child: child),
    routes: <RouteBase>[
      GoRoute(
        path: '/admin/dashboard',
        builder: (context, state) => const AdminDashboardScreen(),
      ),
      GoRoute(
        path: '/admin/users',
        builder: (context, state) => const AdminUsersScreen(),
      ),
      GoRoute(
        path: '/admin/settings',
        builder: (context, state) => AdminSettingsScreen(
          initialTab: SettingsTab.tryParse(state.uri.queryParameters['tab']),
        ),
      ),
      GoRoute(
        path: '/admin/audit-logs',
        builder: (context, state) => const AuditLogsScreen(),
      ),
      GoRoute(
        path: '/admin/server-status',
        builder: (context, state) => const ServerStatusScreen(),
      ),
      GoRoute(
        path: '/admin/it-console',
        builder: (context, state) => const ItConsoleScreen(),
      ),
      GoRoute(
        path: '/admin/system-reports',
        builder: (context, state) => const SystemReportsScreen(),
      ),
      GoRoute(
        path: '/admin/search',
        builder: (context, state) => const GlobalSearchScreen(),
      ),
      GoRoute(
        path: '/admin/subjects',
        builder: (context, state) => const AdminSubjectsScreen(),
      ),
      GoRoute(
        path: '/admin/subjects/create',
        builder: (context, state) =>
            const SubjectCreateScreen(returnTo: '/admin/subjects'),
      ),
      GoRoute(
        path: '/admin/reports',
        builder: (context, state) => const AdminReportsScreen(),
      ),
      GoRoute(
        path: '/admin/rooms',
        builder: (context, state) => const AdminRoomsScreen(),
      ),
    ],
  ),
  // Detail screens ride outside the shell: no console bottom bar on an
  // inspector, matching how faculty detail screens leave their tabs.
  GoRoute(
    path: '/admin/sections/:id/monitoring-form',
    builder: (context, state) =>
        MonitoringFormScreen(sectionId: state.pathParameters['id']!),
  ),
  GoRoute(
    path: '/admin/sections/:id',
    builder: (context, state) =>
        AdminSectionInspectorScreen(sectionId: state.pathParameters['id']!),
  ),
];
