import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/polycheck_core.dart';

/// True while the office manages class schedules and professors see them read-only. The server
/// enforces this; the app only hides what would be refused. If the setting cannot be read, the
/// app behaves as before and the server still has the last word.
final scheduleAdminManagedProvider = FutureProvider.autoDispose<bool>((
  ref,
) async {
  if (ref.watch(sessionProvider.select((session) => session.isSuperAdmin))) {
    return false;
  }
  try {
    return await ref.watch(sectionsApiProvider).isScheduleAdminManaged();
  } on Object catch (_) {
    return false;
  }
});

/// Shown instead of the create forms while the office manages schedules.
class ManagedByOfficeNotice extends StatelessWidget {
  const ManagedByOfficeNotice({super.key});

  @override
  Widget build(BuildContext context) {
    return const CampusCard(
      child: Text(
        'The office manages subjects, sections and schedules. If a class is '
        'missing or wrong, ask your administrator to update your schedule.',
      ),
    );
  }
}
