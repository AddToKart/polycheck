import 'package:flutter/material.dart';

import '../../../../core/polycheck_core.dart';

/// Rooms are monitored, not reserved, so a busy room is never refused. This
/// lists who is already there and asks once. Resolves `true` when the
/// professor chose to use the room anyway (the server records it in the audit
/// log), `false` to pick another room or time.
Future<bool> showRoomSharedDialog(
  BuildContext context, {
  required String roomCode,
  required List<RoomOverlapConflict> conflicts,
}) async {
  final useAnyway = await showCampusDialog<bool>(
    context,
    title: '$roomCode is already scheduled',
    description:
        'Another class is listed in this room at the times below. You can '
        'still use it, or pick another room or time. Using it anyway is '
        'recorded in the audit log.',
    actionBuilders: [
      (dialogContext) => TextButton(
        key: const ValueKey('room-shared-close'),
        onPressed: () => Navigator.of(dialogContext).pop(false),
        child: const Text('Pick another room or time'),
      ),
      (dialogContext) => FilledButton(
        key: const ValueKey('room-shared-confirm'),
        onPressed: () => Navigator.of(dialogContext).pop(true),
        child: const Text('Use it anyway'),
      ),
    ],
    child: conflicts.isEmpty
        ? null
        : ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 260),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final conflict in conflicts)
                    _ConflictTile(conflict: conflict),
                ],
              ),
            ),
          ),
  );
  return useAnyway ?? false;
}

class _ConflictTile extends StatelessWidget {
  const _ConflictTile({required this.conflict});

  final RoomOverlapConflict conflict;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Container(
      key: ValueKey('room-shared-${conflict.date}-${conflict.startTime}'),
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(border: Border.all(color: tokens.borderSubtle)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '${formatDisplayDate(conflict.date)} · ${formatTimeRange(conflict.startTime, conflict.endTime)}'
            '${conflict.live ? ' · Live' : ''}',
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: tokens.muted,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.6,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            [
              if (conflict.subjectName.trim().isNotEmpty)
                conflict.subjectName.trim(),
              if (conflict.sectionLabel.trim().isNotEmpty)
                conflict.sectionLabel.trim(),
              if (conflict.teacherName.trim().isNotEmpty)
                conflict.teacherName.trim(),
            ].join(' · '),
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ],
      ),
    );
  }
}
