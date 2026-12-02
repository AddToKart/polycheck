import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../core/polycheck_core.dart';

Widget _heading(BuildContext context, String title) => Text(
  title.toUpperCase(),
  style: Theme.of(context).textTheme.labelSmall?.copyWith(
    fontWeight: FontWeight.w800,
    letterSpacing: 0.8,
  ),
);

/// Whether the class page has anything to say about its room: only a listed
/// room is monitored, and a time that has passed needs no card.
bool showsRoomCard(Session session, DateTime now) =>
    session.mode != SessionMode.online && session.roomId != null;

/// Where the class meets. Rooms are monitored, not reserved, so there is
/// nothing to hold or release: the card says what the room is doing for this
/// class.
class SessionRoomCard extends StatelessWidget {
  const SessionRoomCard({super.key, required this.session, required this.now});

  final Session session;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final room = session.room ?? 'The room';
    final time =
        '${formatDisplayDate(session.date)}, ${formatTimeRange(session.startTime, session.endTime)}';
    final started =
        session.isActive ||
        session.autoEndAt != null ||
        session.endedAt != null;
    final over = isClassTimeOver(
      date: session.date,
      endTime: session.endTime,
      now: now,
    );
    final state = over
        ? 'Finished'
        : started
        ? 'In use'
        : 'Scheduled';
    return CampusCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _heading(context, '$room · $state'),
          const SizedBox(height: 6),
          Text(
            over
                ? 'This class met in it on $time.'
                : started
                ? 'This class is using it until ${formatTime(session.endTime)}. '
                      'Closing attendance does not free it.'
                : 'This class is listed in it on $time.',
            style: text.bodySmall?.copyWith(color: tokens.muted),
          ),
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
