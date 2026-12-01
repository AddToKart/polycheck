import 'package:flutter/material.dart';

import '../../../../core/polycheck_core.dart';
import 'meeting_fields.dart';

/// How one class met, as typed on the monthly screen and not saved yet. Mirrors
/// the web `MeetingDraft`.
class MeetingDraft {
  MeetingDraft(this.item)
    : online = item.online,
      link = TextEditingController(text: item.details.meetingLink ?? ''),
      platform = TextEditingController(text: item.details.onlinePlatform ?? '');

  /// The class as last loaded, which the typed values are compared with.
  MonitoringClass item;
  bool online;
  final TextEditingController link;
  final TextEditingController platform;

  bool get changed {
    if (online != item.online) return true;
    if (!online) return false;
    return link.text.trim() != (item.details.meetingLink ?? '').trim() ||
        platform.text.trim() != (item.details.onlinePlatform ?? '').trim();
  }

  bool get hasProblem => online && meetingLinkIssue(link.text) != null;

  /// Bumped whenever the text is replaced from outside, so the fields start
  /// over (they remember which platform name they filled in).
  int revision = 0;

  void fill({
    required bool online,
    required String link,
    required String platform,
  }) {
    this.online = online;
    this.link.text = link;
    this.platform.text = platform;
    revision += 1;
  }

  void reset() {
    revision += 1;
    online = item.online;
    link.text = item.details.meetingLink ?? '';
    platform.text = item.details.onlinePlatform ?? '';
  }

  void dispose() {
    link.dispose();
    platform.dispose();
  }
}

/// One class of the month. An online class has its platform and meeting link
/// right here, so a whole month can be filled in and saved in one go.
class MonthClassCard extends StatelessWidget {
  const MonthClassCard({
    super.key,
    required this.draft,
    required this.label,
    required this.canEdit,
    required this.onChanged,
    required this.onDetails,
    required this.onProof,
    required this.onClassForm,
    this.onCopyMeeting,
  });

  final MeetingDraft draft;
  final String label;
  final bool canEdit;

  /// Something typed or switched.
  final VoidCallback onChanged;

  /// Offered when this class has a meeting and other online classes lack one.
  final VoidCallback? onCopyMeeting;
  final VoidCallback onDetails;
  final VoidCallback onProof;
  final VoidCallback onClassForm;

  @override
  Widget build(BuildContext context) {
    final item = draft.item;
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final small = text.bodySmall?.copyWith(color: tokens.muted);
    final warning = text.bodySmall?.copyWith(
      color: tokens.isDark ? tokens.gold : tokens.maroon,
      fontWeight: FontWeight.w600,
    );
    final canSwitch =
        canEdit &&
        !item.alwaysOnline &&
        (item.canMarkHeldOnline || item.details.heldOnline);
    final proof = draft.online ? 'proof' : 'photo';
    final fallback = item.meetingLink;

    return CampusCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            label,
            style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 2),
          Text(item.attendance.line, style: text.bodySmall),
          if (draft.changed) Text('Not saved yet', style: warning),
          const SizedBox(height: 6),
          if (canSwitch)
            Wrap(
              spacing: 8,
              children: <Widget>[
                for (final (value, name) in <(bool, String)>[
                  (false, 'Face to face'),
                  (true, 'Held online'),
                ])
                  ChoiceChip(
                    key: ValueKey<String>(
                      'monitoring-${value ? 'online' : 'room'}-${item.sessionId}',
                    ),
                    label: Text(name),
                    selected: draft.online == value,
                    onSelected: (_) {
                      draft.online = value;
                      onChanged();
                    },
                    shape: const RoundedRectangleBorder(
                      borderRadius: BorderRadius.zero,
                    ),
                    visualDensity: VisualDensity.compact,
                  ),
              ],
            )
          else
            Align(
              alignment: Alignment.centerLeft,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(
                  border: Border.all(color: tokens.borderSubtle),
                ),
                child: Text(
                  draft.online ? 'ONLINE DELIVERY' : 'FACE TO FACE',
                  style: text.labelSmall?.copyWith(
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.6,
                  ),
                ),
              ),
            ),
          if (draft.online && canEdit) ...<Widget>[
            const SizedBox(height: 10),
            MeetingFields(
              key: ValueKey<String>(
                'meeting-fields-${item.sessionId}-${draft.revision}',
              ),
              keyPrefix: 'meeting-${item.sessionId}',
              link: draft.link,
              platform: draft.platform,
              onChanged: onChanged,
              hint: draft.link.text.isEmpty && fallback != null
                  ? 'Left empty, the form prints: $fallback'
                  : null,
            ),
            if (onCopyMeeting != null)
              TextButton.icon(
                key: ValueKey<String>('monitoring-copy-${item.sessionId}'),
                onPressed: onCopyMeeting,
                icon: const Icon(Icons.copy_all_outlined, size: 16),
                label: const Text(
                  'Use for the other online classes without one',
                ),
              ),
          ] else ...<Widget>[
            const SizedBox(height: 2),
            Text(
              draft.online
                  ? <String>[
                      item.platform ?? 'No platform yet',
                      item.meetingLink ?? 'no link yet',
                    ].join(' · ')
                  : item.room ?? '',
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: small,
            ),
          ],
          if (!draft.changed)
            for (final note in item.warnings)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Icon(
                      Icons.warning_amber_outlined,
                      size: 14,
                      color: warning?.color,
                    ),
                    const SizedBox(width: 4),
                    Expanded(child: Text(note, style: warning)),
                  ],
                ),
              ),
          Wrap(
            spacing: 8,
            children: <Widget>[
              TextButton.icon(
                key: ValueKey<String>('monitoring-proof-${item.sessionId}'),
                onPressed: onProof,
                icon: Icon(
                  draft.online
                      ? Icons.screenshot_monitor_outlined
                      : Icons.photo_camera_outlined,
                  size: 16,
                ),
                label: Text(
                  item.photoCount == 0
                      ? 'Add $proof'
                      : '${item.photoCount} $proof'
                            '${item.photoCount == 1 ? '' : 's'}',
                ),
              ),
              if (canEdit)
                TextButton.icon(
                  key: ValueKey<String>('monitoring-details-${item.sessionId}'),
                  onPressed: onDetails,
                  icon: const Icon(Icons.edit_outlined, size: 16),
                  label: const Text('Activities'),
                ),
              TextButton.icon(
                key: ValueKey<String>(
                  'monitoring-class-form-${item.sessionId}',
                ),
                onPressed: onClassForm,
                icon: const Icon(Icons.assignment_outlined, size: 16),
                label: const Text('Class form'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
