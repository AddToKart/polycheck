import 'package:flutter/material.dart';

import '../../../../core/api/it_api.dart';
import '../../../../core/theme/brand_theme.dart';
import '../../../../core/utils/display_format.dart';
import 'admin_common.dart';

/// Problems going on now, recently cleared ones, and every backend instance.
/// Shared by Server status and the IT console's Diagnostics tab.
class OpsHealthSection extends StatelessWidget {
  const OpsHealthSection({super.key, required this.diagnostics});

  final ItDiagnosticsView diagnostics;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final open = diagnostics.alerts.where((alert) => alert.down).toList();
    final cleared = diagnostics.alerts
        .where((alert) => !alert.down)
        .take(5)
        .toList();
    return Column(
      key: const ValueKey('ops-health-section'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        const AdminSectionLabel('Alerts'),
        const SizedBox(height: 6),
        if (open.isEmpty)
          Text(
            'No problems right now. Checks run every minute; IT coordinators '
            'and super admins are notified when one starts or clears.',
            style: text.bodySmall?.copyWith(color: Colors.green.shade700),
          )
        else
          for (final alert in open) _AlertTile(alert: alert),
        if (cleared.isNotEmpty) ...<Widget>[
          const SizedBox(height: 8),
          Text(
            'Recently cleared',
            style: text.labelMedium?.copyWith(color: tokens.muted),
          ),
          for (final alert in cleared) _AlertTile(alert: alert),
        ],
        const SizedBox(height: 14),
        AdminSectionLabel(
          'Backend instances (${diagnostics.instances.length})',
        ),
        const SizedBox(height: 6),
        for (final instance in diagnostics.instances)
          Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              border: Border.all(color: tokens.borderSubtle),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  instance.hostname,
                  style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
                ),
                Text(
                  instance.stale
                      ? 'Not reporting'
                      : !instance.databaseReady
                      ? 'Database down'
                      : !instance.redisReady
                      ? 'Redis down'
                      : 'Healthy',
                  style: text.bodySmall?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: instance.stale
                        ? Colors.orange.shade800
                        : instance.databaseReady && instance.redisReady
                        ? Colors.green.shade700
                        : const Color(0xFFB91C1C),
                  ),
                ),
                Text(
                  'Up ${(instance.uptimeSeconds / 3600).floor()} h · '
                  'p95 ${instance.latencyP95Ms == null ? '—' : '${instance.latencyP95Ms!.round()} ms'} · '
                  '${(instance.memoryRssBytes / 1048576).round()} MB · '
                  '${instance.activeSockets} sockets',
                  style: text.bodySmall,
                ),
                Text(
                  'Last report ${formatDateTime(instance.lastSeenAt)}',
                  style: text.bodySmall?.copyWith(color: tokens.muted),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class _AlertTile extends StatelessWidget {
  const _AlertTile({required this.alert});

  final SystemAlertView alert;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    const alarm = Color(0xFFB91C1C);
    return Container(
      margin: const EdgeInsets.only(top: 6),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: alert.down ? alarm.withValues(alpha: 0.08) : null,
        border: Border.all(
          color: alert.down ? alarm : BrandTheme.of(context).borderSubtle,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            alert.label,
            style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
          ),
          Text(alert.message, style: text.bodySmall),
          Text(
            'Started ${formatDateTime(alert.startedAt)}'
            '${alert.endedAt == null ? '' : ' · cleared ${formatDateTime(alert.endedAt)}'}',
            style: text.labelSmall,
          ),
        ],
      ),
    );
  }
}
