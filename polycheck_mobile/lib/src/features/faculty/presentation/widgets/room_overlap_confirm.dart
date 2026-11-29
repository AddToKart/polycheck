import 'package:flutter/material.dart';

import '../../../../core/polycheck_core.dart';

/// D-B gate: an occupied room is never silently overlapped.
///
/// The teacher sees exactly which class occupies the room (subject · section ·
/// teacher · time) and must press "Use anyway", which the server records as an
/// audited `session.room_overlap_acknowledged`. "Pick another room" closes the
/// dialog so the caller can keep the form open for a different choice.
///
/// Returns true only when the teacher chose "Use anyway".
Future<bool> showRoomOverlapConfirm(
  BuildContext context, {
  required String roomCode,
  required List<RoomOverlapConflict> conflicts,
  bool busy = false,
}) async {
  final confirmed = await showCampusDialog<bool>(
    context,
    title: '$roomCode is already booked',
    description:
        'Another class occupies this room at the times below. You can pick a '
        'different room, or teach here anyway — the overlap is recorded '
        'under your name.',
    barrierDismissible: !busy,
    actionBuilders: [
      (dialogContext) => TextButton(
        key: const ValueKey('room-overlap-cancel'),
        onPressed: busy ? null : () => Navigator.of(dialogContext).pop(false),
        child: const Text('Pick another room'),
      ),
      (dialogContext) => TextButton(
        key: const ValueKey('room-overlap-confirm'),
        onPressed: busy ? null : () => Navigator.of(dialogContext).pop(true),
        style: TextButton.styleFrom(
          foregroundColor: Theme.of(dialogContext).colorScheme.error,
        ),
        child: const Text('Use anyway'),
      ),
    ],
    child: conflicts.isEmpty
        ? null
        : Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final conflict in conflicts)
                Container(
                  key: ValueKey(
                    'room-overlap-${conflict.date}-${conflict.startTime}',
                  ),
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    border: Border.all(
                      color: BrandTheme.of(context).borderSubtle,
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${conflict.date} · ${conflict.startTime}–'
                        '${conflict.endTime}'
                        '${conflict.live ? ' · Live' : ''}',
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: BrandTheme.of(context).muted,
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
                ),
            ],
          ),
  );
  return confirmed ?? false;
}
