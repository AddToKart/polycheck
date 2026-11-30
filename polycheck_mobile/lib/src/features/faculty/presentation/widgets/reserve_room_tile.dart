import 'package:flutter/material.dart';

import '../../../../core/polycheck_core.dart';

/// "Reserve this room". Only a room picked from the room list can be reserved.
class ReserveRoomTile extends StatelessWidget {
  const ReserveRoomTile({
    super.key,
    required this.value,
    required this.onChanged,
    required this.catalogRoom,
    this.recurring = false,
  });

  final bool value;
  final ValueChanged<bool> onChanged;
  final bool catalogRoom;

  /// More than one class is being created.
  final bool recurring;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final muted = Theme.of(
      context,
    ).textTheme.bodySmall?.copyWith(color: tokens.muted);
    if (!catalogRoom) {
      return Text(
        'Pick a room from the list to reserve it. A typed room name cannot be '
        'reserved.',
        style: muted,
      );
    }
    return Container(
      decoration: BoxDecoration(border: Border.all(color: tokens.borderSubtle)),
      // Its own surface, so the tap highlight shows on the card behind it.
      child: Material(
        type: MaterialType.transparency,
        child: SwitchListTile(
          key: const ValueKey<String>('reserve-room'),
          contentPadding: const EdgeInsets.symmetric(horizontal: 12),
          value: value,
          onChanged: onChanged,
          title: Text(
            'Reserve this room',
            style: Theme.of(
              context,
            ).textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600),
          ),
          subtitle: Text(
            value
                ? 'No other professor can book it during '
                      '${recurring ? 'these class times' : 'this class time'}. '
                      'Closing attendance does not free it; if you finish early, '
                      'use Release room on the class page.'
                : 'The class shows this room but does not hold it, so another '
                      'professor can reserve it for the same time.',
            style: muted,
          ),
        ),
      ),
    );
  }
}
