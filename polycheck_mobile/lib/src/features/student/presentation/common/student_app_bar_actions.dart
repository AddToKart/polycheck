import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/theme/theme_mode_provider.dart';
import '../../../../core/onboarding/app_tour_target.dart';
import '../../student_paths.dart';

/// The header of the student tab screens: notifications, and a menu for the rest, so the
/// page title keeps its room. The surfaces are owned by the surface wave; this only routes.
class StudentAppBarActions {
  const StudentAppBarActions._();

  static List<Widget> build(BuildContext context) {
    return <Widget>[
      AppTourTarget(
        id: 'student-notifications',
        child: IconButton(
          tooltip: 'Notifications',
          onPressed: () => context.push(StudentPaths.notifications),
          icon: const Icon(Icons.notifications_none_outlined),
        ),
      ),
      const _StudentMoreButton(),
    ];
  }
}

class _StudentMoreButton extends ConsumerWidget {
  const _StudentMoreButton();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    PopupMenuItem<String> item(String value, IconData icon, String label) =>
        PopupMenuItem<String>(
          value: value,
          child: Row(
            children: [
              Icon(icon, size: 20),
              const SizedBox(width: 12),
              Flexible(child: Text(label)),
            ],
          ),
        );
    return AppTourTarget(
      id: 'student-more',
      child: PopupMenuButton<String>(
        key: const ValueKey<String>('student-more-button'),
        tooltip: 'More',
        icon: const Icon(Icons.more_vert),
        onSelected: (value) {
          switch (value) {
            case 'assistant':
              context.push(StudentPaths.assistant);
            case 'profile':
              context.push(StudentPaths.profile);
            case 'theme':
              ref
                  .read(themeModeProvider.notifier)
                  .set(isDark ? ThemeMode.light : ThemeMode.dark);
          }
        },
        itemBuilder: (context) => [
          item('assistant', Icons.auto_awesome_outlined, 'Assistant'),
          item('profile', Icons.person_outline, 'Profile'),
          item(
            'theme',
            isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
            isDark ? 'Switch to light theme' : 'Switch to dark theme',
          ),
        ],
      ),
    );
  }
}
