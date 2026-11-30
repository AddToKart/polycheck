import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';
import '../../../../core/utils/legal_links.dart';

/// Opens an online class's meeting. Shows nothing without a link or after the
/// class is over.
class JoinClassButton extends ConsumerWidget {
  const JoinClassButton({
    super.key,
    required this.session,
    this.padding = EdgeInsets.zero,
  });

  final Session session;

  /// Applied only when the button is shown.
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final link = joinableMeetingLink(
      online: session.mode == SessionMode.online,
      meetingLink: session.meetingLink,
      date: session.date,
      endTime: session.endTime,
      isActive: session.isActive,
      now: ref
          .watch(trustedClockProvider)
          .now(deviceNow: ref.watch(deviceNowProvider)),
    );
    if (link == null) return const SizedBox.shrink();
    final platform = session.onlinePlatform;
    return Padding(
      padding: padding,
      child: CampusButton(
        key: ValueKey<String>('join-class-${session.id}'),
        label: platform == null ? 'Join class' : 'Join class on $platform',
        icon: Icons.videocam_outlined,
        // The same opener as other web links: if the phone cannot open it, the
        // student gets the address to copy.
        onPressed: () =>
            openLegalLink(context, ref, title: 'Meeting link', url: link),
      ),
    );
  }
}
