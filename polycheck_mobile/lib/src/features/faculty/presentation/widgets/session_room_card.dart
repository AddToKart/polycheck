import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';

Widget _heading(BuildContext context, String title) => Text(
  title.toUpperCase(),
  style: Theme.of(context).textTheme.labelSmall?.copyWith(
    fontWeight: FontWeight.w800,
    letterSpacing: 0.8,
  ),
);

/// Whether the class page has anything to say about its room: only a listed
/// room can be reserved, and a time that has passed frees itself.
bool showsRoomCard(Session session, DateTime now) =>
    session.mode != SessionMode.online &&
    session.roomId != null &&
    !isClassTimeOver(date: session.date, endTime: session.endTime, now: now);

/// The professor's hold on the class's room. Closing attendance never changes
/// it; these buttons do.
class SessionRoomCard extends ConsumerStatefulWidget {
  const SessionRoomCard({
    super.key,
    required this.session,
    required this.onChanged,
  });

  final Session session;
  final ValueChanged<Session> onChanged;

  @override
  ConsumerState<SessionRoomCard> createState() => _SessionRoomCardState();
}

class _SessionRoomCardState extends ConsumerState<SessionRoomCard> {
  bool _saving = false;
  String? _failure;

  Future<void> _change(bool reserve) async {
    if (_saving) return;
    setState(() {
      _saving = true;
      _failure = null;
    });
    try {
      final updated = await ref
          .read(sessionsApiProvider)
          .setRoomReservation(widget.session.id, reserved: reserve);
      if (!mounted) return;
      widget.onChanged(updated);
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _failure = error.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _confirmRelease() async {
    final room = widget.session.room ?? 'the room';
    final confirmed = await showCampusDialog<bool>(
      context,
      title: 'Release $room?',
      description:
          'Another professor will be able to book it for the rest of this time. '
          'You can reserve it again only if nobody else has.',
      actionBuilders: [
        (dialogContext) => TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(false),
          child: const Text('Keep the room'),
        ),
        (dialogContext) => TextButton(
          key: const ValueKey<String>('room-release-confirm'),
          onPressed: () => Navigator.of(dialogContext).pop(true),
          child: const Text('Release room'),
        ),
      ],
    );
    if (confirmed == true && mounted) await _change(false);
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final session = widget.session;
    final room = session.room ?? 'The room';
    final time =
        '${formatDisplayDate(session.date)}, ${formatTimeRange(session.startTime, session.endTime)}';
    final released = session.roomReleasedAt != null;
    final reserved = session.roomReserved && !released;
    final started =
        session.isActive ||
        session.autoEndAt != null ||
        session.endedAt != null;
    // A started class shows its room as occupied even without a reservation.
    final canRelease = reserved || (started && !released);

    return CampusCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _heading(
            context,
            reserved
                ? '$room is reserved'
                : released
                ? '$room is released'
                : '$room is not reserved',
          ),
          const SizedBox(height: 6),
          Text(
            reserved
                ? 'No other professor can book it on $time. Closing attendance '
                      'keeps it; release it if you finish early.'
                : released
                ? 'Other professors can book it on $time.'
                : 'Your class uses it on $time, but another professor can '
                      'still reserve it.',
            style: text.bodySmall?.copyWith(color: tokens.muted),
          ),
          if (_failure != null) ...<Widget>[
            const SizedBox(height: 8),
            Text(
              _failure!,
              style: text.bodySmall?.copyWith(
                color: Theme.of(context).colorScheme.error,
              ),
            ),
          ],
          if (!reserved) ...<Widget>[
            const SizedBox(height: 12),
            CampusButton(
              key: const ValueKey<String>('room-reserve'),
              label: released ? 'Reserve again' : 'Reserve this room',
              loading: _saving,
              onPressed: _saving ? null : () => _change(true),
            ),
          ],
          if (canRelease) ...<Widget>[
            const SizedBox(height: 12),
            CampusButton(
              key: const ValueKey<String>('room-release'),
              label: 'Release room',
              variant: CampusButtonVariant.outline,
              onPressed: _saving ? null : _confirmRelease,
            ),
          ],
        ],
      ),
    );
  }
}

/// The meeting of an online class. It can be added or changed at any time, also
/// before class.
class OnlineMeetingCard extends StatelessWidget {
  const OnlineMeetingCard({
    super.key,
    required this.session,
    required this.onEdit,
  });

  final Session session;
  final VoidCallback onEdit;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final link = session.meetingLink;
    return CampusCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _heading(context, 'Online meeting'),
          const SizedBox(height: 6),
          if (link == null)
            Text(
              'No meeting link yet. Add it so enrolled students get a Join '
              'class button and the monitoring form can print it.',
              style: text.bodySmall?.copyWith(color: tokens.muted),
            )
          else ...<Widget>[
            Text(
              session.onlinePlatform ?? 'Platform not named',
              style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 2),
            SelectableText(link, style: text.bodySmall),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: () async {
                  await Clipboard.setData(ClipboardData(text: link));
                  if (context.mounted) {
                    CampusToast.showIn(context, 'Link copied.');
                  }
                },
                icon: const Icon(Icons.copy, size: 16),
                label: const Text('Copy link'),
              ),
            ),
          ],
          const SizedBox(height: 8),
          CampusButton(
            key: const ValueKey<String>('meeting-edit'),
            label: link == null ? 'Add meeting link' : 'Change meeting',
            variant: link == null
                ? CampusButtonVariant.primary
                : CampusButtonVariant.outline,
            onPressed: onEdit,
          ),
        ],
      ),
    );
  }
}
