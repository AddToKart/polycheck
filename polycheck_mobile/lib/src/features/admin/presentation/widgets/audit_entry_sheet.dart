import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../core/models/api.dart';
import '../../../../core/theme/brand_theme.dart';
import '../../../../core/utils/audit_activity.dart';
import '../../../../core/utils/display_format.dart';
import '../../../../core/widgets/campus_bottom_sheet.dart';
import '../../../../core/widgets/campus_button.dart';
import '../../../../core/widgets/campus_toast.dart';

const Map<String, String> _roles = <String, String>{
  'student': 'Student',
  'teacher': 'Professor',
  'super_admin': 'Administrator',
  'system': 'System',
};

String _outcome(AuditOutcome outcome) => switch (outcome) {
  AuditOutcome.succeeded => 'Succeeded',
  AuditOutcome.failed => 'Refused or failed',
  AuditOutcome.initiated => 'Unfinished (no result was recorded)',
};

/// Plain-text record for the clipboard (mirrors the website's Copy details).
String auditEntryText(AuditLogEntry entry) {
  final highlight = entry.flag == null
      ? null
      : '${entry.severity == 'critical' ? 'Rule broken' : 'Review'} — ${entry.flag}';
  return <String>[
    'PolyCheck audit entry ${entry.id}',
    'When: ${formatDateTime(entry.createdAt)} (Philippine time) · '
        '${entry.createdAt} UTC',
    'Who: ${entry.actorName} (${_roles[entry.actorRole] ?? entry.actorRole})'
        ' · account ${entry.actorId}',
    'IP address: ${entry.ipAddress ?? 'not recorded'}',
    'What: ${entry.summary ?? describeAuditAction(entry.action)}',
    'Action: ${entry.action}',
    if (entry.context != null) 'About: ${entry.context}',
    if (entry.detail != null) 'Detail: ${entry.detail}',
    'Target: ${entry.entityType}${entry.entityId == null ? '' : ' ${entry.entityId}'}',
    'Result: ${_outcome(entry.outcome)}',
    if (highlight != null) 'Highlighted: $highlight',
  ].join('\n');
}

/// The full record behind one audit row, as a tall sheet. [onOpen] is the
/// separate "open the thing it was about" action, when the app has a screen
/// for it.
Future<void> showAuditEntrySheet(
  BuildContext context,
  AuditLogEntry entry, {
  VoidCallback? onOpen,
}) {
  return showCampusBottomSheet<void>(
    context,
    title: 'Audit entry',
    maxHeight: MediaQuery.of(context).size.height * 0.92,
    child: _AuditEntryDetails(entry: entry, onOpen: onOpen),
  );
}

class _AuditEntryDetails extends StatelessWidget {
  const _AuditEntryDetails({required this.entry, this.onOpen});

  final AuditLogEntry entry;
  final VoidCallback? onOpen;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final critical = entry.severity == 'critical';
    const alarm = Color(0xFFB91C1C);
    return Column(
      key: const ValueKey('audit-entry-sheet'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Text(
          entry.summary ?? describeAuditAction(entry.action),
          style: text.titleMedium?.copyWith(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 8),
        if (entry.flag != null) ...<Widget>[
          Container(
            color: critical ? alarm : tokens.gold,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            child: Text(
              '${critical ? 'Rule broken' : 'Review'}: ${entry.flag}',
              style: text.bodySmall?.copyWith(
                color: critical ? Colors.white : tokens.deepMaroon,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          const SizedBox(height: 10),
        ],
        _section(context, 'When', <(String, String, bool)>[
          ('Philippine time', formatDateTime(entry.createdAt), false),
          ('Exact (UTC)', entry.createdAt, true),
        ]),
        _section(context, 'Who', <(String, String, bool)>[
          (
            'Name',
            entry.actorName.isEmpty ? 'Unknown account' : entry.actorName,
            false,
          ),
          ('Role', _roles[entry.actorRole] ?? entry.actorRole, false),
          ('Account ID', entry.actorId, true),
          (
            'IP address',
            entry.ipAddress ?? 'Not recorded',
            entry.ipAddress != null,
          ),
        ]),
        _section(context, 'What', <(String, String, bool)>[
          (
            'In plain words',
            entry.summary ?? describeAuditAction(entry.action),
            false,
          ),
          if (entry.context != null) ('About', entry.context!, false),
          if (entry.detail != null) ('Detail', entry.detail!, false),
          ('Recorded action', entry.action, true),
        ]),
        _section(context, 'Target', <(String, String, bool)>[
          ('Kind', entry.entityType, false),
          ('ID', entry.entityId ?? '—', entry.entityId != null),
        ]),
        _section(context, 'Result', <(String, String, bool)>[
          ('Outcome', _outcome(entry.outcome), false),
          ('Entry ID', entry.id, true),
        ]),
        const SizedBox(height: 4),
        CampusButton(
          key: const ValueKey('audit-copy-details'),
          label: 'Copy details',
          icon: Icons.copy,
          variant: CampusButtonVariant.outline,
          onPressed: () async {
            await Clipboard.setData(ClipboardData(text: auditEntryText(entry)));
            if (context.mounted) {
              CampusToast.showIn(
                context,
                'Details copied.',
                tone: CampusToastTone.success,
              );
            }
          },
        ),
        if (onOpen != null) ...<Widget>[
          const SizedBox(height: 8),
          CampusButton(
            label: 'Open ${entry.entityType}',
            icon: Icons.open_in_new,
            onPressed: () {
              Navigator.of(context).pop();
              onOpen!();
            },
          ),
        ],
      ],
    );
  }

  Widget _section(
    BuildContext context,
    String title,
    List<(String, String, bool)> facts,
  ) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            title.toUpperCase(),
            style: text.labelSmall?.copyWith(
              color: tokens.maroon,
              fontWeight: FontWeight.w800,
              letterSpacing: 1.2,
            ),
          ),
          const SizedBox(height: 4),
          DecoratedBox(
            decoration: BoxDecoration(
              border: Border.all(color: tokens.borderSubtle),
            ),
            child: Column(
              children: <Widget>[
                for (final (label, value, mono) in facts)
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 7,
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        SizedBox(
                          width: 112,
                          child: Text(
                            label,
                            style: text.bodySmall?.copyWith(
                              color: tokens.muted,
                            ),
                          ),
                        ),
                        Expanded(
                          child: SelectableText(
                            value,
                            style: text.bodySmall?.copyWith(
                              fontFamily: mono ? 'monospace' : null,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
