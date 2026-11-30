import 'package:flutter/material.dart';

import '../../../../core/polycheck_core.dart';

/// Shows who reserved the room and when. A reservation cannot be booked over,
/// so the only way on is another room or time.
Future<void> showRoomTakenDialog(
  BuildContext context, {
  required String roomCode,
  required List<RoomOverlapConflict> conflicts,
}) {
  return showCampusDialog<void>(
    context,
    title: '$roomCode is reserved',
    description:
        'Another class has this room at the times below, so it cannot be booked. '
        'Pick another room or time. If a reservation looks wrong, ask an '
        'administrator to cancel it.',
    actionBuilders: [
      (dialogContext) => TextButton(
        key: const ValueKey('room-taken-close'),
        onPressed: () => Navigator.of(dialogContext).pop(),
        child: const Text('Pick another room or time'),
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
}

class _ConflictTile extends StatelessWidget {
  const _ConflictTile({required this.conflict});

  final RoomOverlapConflict conflict;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Container(
      key: ValueKey('room-taken-${conflict.date}-${conflict.startTime}'),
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
