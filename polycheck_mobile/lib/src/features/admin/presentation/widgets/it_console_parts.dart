import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/api/api_providers.dart';
import '../../../../core/api/it_api.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/theme/brand_theme.dart';
import '../../../../core/utils/display_format.dart';
import '../../../../core/widgets/campus_button.dart';
import '../../../../core/widgets/campus_dialog.dart';
import '../../../../core/widgets/campus_text_field.dart';
import '../../../../core/widgets/campus_toast.dart';
import '../../../../core/widgets/lively.dart';
import '../../domain/it_console_copy.dart';
import 'credential_result_dialog.dart';

const Color _alarm = Color(0xFFB91C1C);
const Color _good = Color(0xFF047857);

const List<String> _quickReasons = <String>[
  'Phone or laptop lost or stolen',
  'Sign-ins the person does not recognise',
  'Forgot password, confirmed in person',
  'Left signed in on a shared computer',
];

/// Asks why before an IT change; the reason is saved in the audit log. The
/// controller is owned by the caller so it outlives the dialog's exit.
Future<String?> askItReason(
  BuildContext context,
  TextEditingController controller, {
  required String title,
  required String explain,
  String? when,
  required String person,
  required String verb,
  bool destructive = false,
}) async {
  controller.clear();
  final ok = await showCampusDialog<bool>(
    context,
    title: title,
    description: '$person. $explain',
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (when != null) ...<Widget>[
          _HintBox(when),
          const SizedBox(height: 10),
        ],
        CampusTextField(
          key: const ValueKey('it-reason'),
          controller: controller,
          label: 'Reason (saved in the audit log)',
          hint: 'For example: phone stolen, reported in person',
          maxLength: 300,
        ),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: <Widget>[
            for (final quick in _quickReasons)
              ActionChip(
                label: Text(quick),
                visualDensity: VisualDensity.compact,
                shape: const RoundedRectangleBorder(),
                onPressed: () => controller.text = quick,
              ),
          ],
        ),
      ],
    ),
    actionBuilders: <CampusDialogActionBuilder>[
      (dialogContext) => TextButton(
        onPressed: () => Navigator.of(dialogContext).pop(false),
        child: const Text('Cancel'),
      ),
      (dialogContext) => CampusButton(
        label: verb,
        expand: false,
        height: 44,
        variant: destructive
            ? CampusButtonVariant.destructive
            : CampusButtonVariant.primary,
        onPressed: () => Navigator.of(dialogContext).pop(true),
      ),
    ],
  );
  if (ok != true) return null;
  final reason = controller.text.trim();
  if (reason.length < 5) {
    if (context.mounted) {
      CampusToast.showIn(
        context,
        'Say why, in at least 5 characters. Nothing was changed.',
        tone: CampusToastTone.warning,
      );
    }
    return null;
  }
  return reason;
}

/// Runs one account action after asking why. True when it went through.
Future<bool> runItAccountAction(
  BuildContext context,
  WidgetRef ref,
  TextEditingController reasonController,
  ItAccount account,
  ItAccountAction action,
) async {
  final copy = itActionCopy(action);
  final reason = await askItReason(
    context,
    reasonController,
    title: action.title,
    explain: copy.explain,
    when: copy.when,
    person: account.fullName,
    verb: action.verb,
    destructive: action == ItAccountAction.disable,
  );
  if (reason == null || !context.mounted) return false;
  try {
    final password = await ref
        .read(itApiProvider)
        .act(account.id, action, reason);
    if (!context.mounted) return true;
    if (password != null) {
      await showCredentialResultDialog(
        context,
        accountName: account.fullName,
        identifier: account.studentId ?? account.email ?? account.id,
        temporaryPassword: password,
      );
    } else {
      CampusToast.showIn(
        context,
        '${action.title}: done for ${account.fullName}.',
        tone: CampusToastTone.success,
      );
    }
    return true;
  } on ApiRequestError catch (error) {
    if (context.mounted) {
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
    return false;
  }
}

/// Ends one device's session after asking why. True when it went through.
Future<bool> runItEndSession(
  BuildContext context,
  WidgetRef ref,
  TextEditingController reasonController,
  ItSession session,
) async {
  final reason = await askItReason(
    context,
    reasonController,
    title: 'End this sign-in session',
    explain:
        'They are signed out on this one device '
        '(${session.deviceLabel ?? itDeviceLabels[session.deviceKind] ?? 'unknown device'}). '
        'Their other devices stay signed in and the password does not change.',
    when:
        'Use it for one device you do not trust. To sign out every device, '
        'use Sign out everywhere on the account.',
    person: session.userName,
    verb: 'End session',
  );
  if (reason == null || !context.mounted) return false;
  try {
    await ref.read(itApiProvider).endSession(session.id, reason);
    if (context.mounted) {
      CampusToast.showIn(
        context,
        '${session.userName} was signed out on that device.',
        tone: CampusToastTone.success,
      );
    }
    return true;
  } on ApiRequestError catch (error) {
    if (context.mounted) {
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
    return false;
  }
}

class _HintBox extends StatelessWidget {
  const _HintBox(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
      decoration: BoxDecoration(
        color: tokens.gold.withValues(alpha: 0.14),
        border: Border(left: BorderSide(color: tokens.gold, width: 3)),
      ),
      child: Text(text, style: Theme.of(context).textTheme.bodySmall),
    );
  }
}

/// The labels beside an account's name.
class ItBadgeWrap extends StatelessWidget {
  const ItBadgeWrap({super.key, required this.badges});
  final List<ItBadge> badges;

  @override
  Widget build(BuildContext context) {
    if (badges.isEmpty) return const SizedBox.shrink();
    final tokens = BrandTheme.of(context);
    final style = Theme.of(context).textTheme.labelSmall?.copyWith(
      fontWeight: FontWeight.w800,
      letterSpacing: 0.4,
    );
    return Wrap(
      spacing: 4,
      runSpacing: 4,
      children: <Widget>[
        for (final badge in badges)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
            decoration: BoxDecoration(
              color: switch (badge.tone) {
                ItBadgeTone.alert => _alarm,
                ItBadgeTone.warn => tokens.gold.withValues(alpha: 0.22),
                ItBadgeTone.good => _good.withValues(alpha: 0.12),
                ItBadgeTone.plain => tokens.campus,
              },
              border: Border.all(
                color: switch (badge.tone) {
                  ItBadgeTone.alert => _alarm,
                  ItBadgeTone.warn => tokens.gold,
                  ItBadgeTone.good => _good.withValues(alpha: 0.5),
                  ItBadgeTone.plain => tokens.borderSubtle,
                },
              ),
            ),
            child: Text(
              badge.label.toUpperCase(),
              style: style?.copyWith(
                fontSize: 10,
                color: switch (badge.tone) {
                  ItBadgeTone.alert => Colors.white,
                  ItBadgeTone.warn =>
                    tokens.isDark ? tokens.gold : tokens.deepMaroon,
                  ItBadgeTone.good =>
                    tokens.isDark ? const Color(0xFF6EE7B7) : _good,
                  ItBadgeTone.plain => tokens.muted,
                },
              ),
            ),
          ),
      ],
    );
  }
}

/// A square icon for the kind of device.
class ItDeviceTile extends StatelessWidget {
  const ItDeviceTile(this.kind, {super.key, this.size = 40});
  final String kind;
  final double size;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final accent = tokens.isDark ? tokens.gold : tokens.maroon;
    return Container(
      width: size,
      height: size,
      color: accent.withValues(alpha: 0.08),
      child: Icon(
        switch (kind) {
          'mobile' => Icons.smartphone,
          'web' => Icons.computer,
          _ => Icons.device_unknown_outlined,
        },
        size: size * 0.48,
        color: accent,
      ),
    );
  }
}

BoxDecoration _cardDecoration(BuildContext context, {bool alert = false}) {
  final tokens = BrandTheme.of(context);
  return BoxDecoration(
    color: alert ? _alarm.withValues(alpha: 0.05) : tokens.surface,
    border: Border.all(color: tokens.borderSubtle),
  );
}

/// One account: who, what state it is in, and where it is signed in.
class ItAccountCard extends StatelessWidget {
  const ItAccountCard({
    super.key,
    required this.account,
    required this.now,
    required this.onTap,
  });

  final ItAccount account;
  final DateTime now;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final identity = <String>[
      itRoleLabel(account.role),
      ?account.studentId,
      ?account.program,
      if (account.studentId == null) ?account.email,
    ].join(' · ');
    return Material(
      color: Colors.transparent,
      child: InkWell(
        key: ValueKey('it-account-${account.id}'),
        onTap: onTap,
        child: Ink(
          decoration: _cardDecoration(context, alert: !account.isActive),
          padding: const EdgeInsets.all(12),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Opacity(
                opacity: account.isActive ? 1 : 0.55,
                child: NameMonogram(account.fullName),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      account.fullName,
                      style: text.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      identity,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: text.bodySmall,
                    ),
                    const SizedBox(height: 4),
                    ItBadgeWrap(badges: itAccountBadges(account, now)),
                    const SizedBox(height: 4),
                    Row(
                      children: <Widget>[
                        if (account.activeSessions > 0) ...<Widget>[
                          Container(width: 6, height: 6, color: _good),
                          const SizedBox(width: 5),
                        ],
                        Expanded(
                          child: Text(
                            account.lastActiveAt == null
                                ? itDevicesSentence(account)
                                : '${itDevicesSentence(account)} · used '
                                      '${itTimeAgo(account.lastActiveAt, now)}',
                            style: text.labelSmall?.copyWith(
                              color: tokens.muted,
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (account.protected)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          'Managed by a super admin',
                          style: text.labelSmall?.copyWith(
                            color: tokens.muted,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              Icon(Icons.chevron_right, color: tokens.muted),
            ],
          ),
        ),
      ),
    );
  }
}

/// One signed-in device.
class ItSessionCard extends StatelessWidget {
  const ItSessionCard({
    super.key,
    required this.session,
    required this.now,
    this.showPerson = true,
    this.onEnd,
    this.onOpenPerson,
  });

  final ItSession session;
  final DateTime now;
  final bool showPerson;
  final VoidCallback? onEnd;
  final VoidCallback? onOpenPerson;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final device =
        session.deviceLabel ??
        itDeviceLabels[session.deviceKind] ??
        'Unknown device';
    final lastUsed = DateTime.tryParse(session.lastActiveAt);
    final quiet =
        lastUsed != null && now.difference(lastUsed) > const Duration(days: 7);
    return Container(
      key: ValueKey('it-session-${session.id}'),
      decoration: _cardDecoration(context),
      padding: const EdgeInsets.all(12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          ItDeviceTile(session.deviceKind),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                if (showPerson)
                  InkWell(
                    onTap: onOpenPerson,
                    child: Text(
                      '${session.userName} · ${itRoleLabel(session.userRole)}',
                      style: text.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                Text(
                  device,
                  style: showPerson
                      ? text.bodySmall
                      : text.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
                ),
                if (session.ipAddress != null)
                  Text(
                    session.ipAddress!,
                    style: text.labelSmall?.copyWith(
                      color: tokens.muted,
                      fontFamily: 'monospace',
                    ),
                  ),
                const SizedBox(height: 4),
                Text(
                  'Signed in ${itTimeAgo(session.createdAt, now)} · used '
                  '${itTimeAgo(session.lastActiveAt, now)} · ends '
                  '${itTimeAgo(session.expiresAt, now)}',
                  style: text.labelSmall?.copyWith(color: tokens.muted),
                ),
                if (session.current || quiet) ...<Widget>[
                  const SizedBox(height: 4),
                  ItBadgeWrap(
                    badges: <ItBadge>[
                      if (session.current)
                        const ItBadge('This is you', ItBadgeTone.warn),
                      if (quiet)
                        const ItBadge('Unused 7+ days', ItBadgeTone.plain),
                    ],
                  ),
                ],
              ],
            ),
          ),
          if (!session.current && !session.protected && onEnd != null)
            TextButton.icon(
              key: ValueKey('it-end-${session.id}'),
              onPressed: onEnd,
              icon: const Icon(Icons.link_off, size: 18),
              label: const Text('End'),
              style: TextButton.styleFrom(foregroundColor: _alarm),
            ),
        ],
      ),
    );
  }
}

/// One change made from the console: who did what to whom, why, and when.
class ItActivityCard extends StatelessWidget {
  const ItActivityCard({
    super.key,
    required this.entry,
    required this.now,
    this.onOpenPerson,
  });

  final ItActivityEntry entry;
  final DateTime now;
  final VoidCallback? onOpenPerson;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final disabled = entry.kind == 'disabled';
    return InkWell(
      key: ValueKey('it-activity-${entry.id}'),
      onTap: onOpenPerson,
      child: Ink(
        decoration: _cardDecoration(context),
        padding: const EdgeInsets.all(12),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Container(
              width: 40,
              height: 40,
              color: disabled ? _alarm : tokens.maroon,
              child: Icon(
                switch (entry.kind) {
                  'disabled' => Icons.person_off_outlined,
                  'enabled' => Icons.how_to_reg_outlined,
                  'signed_out' => Icons.logout,
                  'password_reset' => Icons.key_outlined,
                  _ => Icons.link_off,
                },
                size: 20,
                color: disabled ? Colors.white : tokens.gold,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text.rich(
                    TextSpan(
                      children: <InlineSpan>[
                        TextSpan(
                          text: entry.actorName ?? 'Someone no longer listed',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        TextSpan(
                          text:
                              ' ${itActivityVerbs[entry.kind] ?? entry.kind} ',
                        ),
                        TextSpan(
                          text: entry.targetName ?? 'an account',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        if (entry.targetRole != null)
                          TextSpan(
                            text: ' (${itRoleLabel(entry.targetRole!)})',
                            style: TextStyle(color: tokens.muted),
                          ),
                      ],
                    ),
                    style: text.bodySmall,
                  ),
                  if (entry.reason != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Text(
                        '“${entry.reason}”',
                        style: text.bodySmall?.copyWith(
                          fontStyle: FontStyle.italic,
                        ),
                      ),
                    ),
                  const SizedBox(height: 2),
                  Text(
                    '${itTimeAgo(entry.at, now)} · ${formatDateTime(entry.at)}'
                    '${(entry.sessionsEnded ?? 0) > 0 ? ' · ${entry.sessionsEnded} device(s) signed out' : ''}',
                    style: text.labelSmall?.copyWith(color: tokens.muted),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
