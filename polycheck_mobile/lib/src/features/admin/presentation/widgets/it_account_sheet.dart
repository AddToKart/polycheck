import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/api/api_providers.dart';
import '../../../../core/api/it_api.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/theme/brand_theme.dart';
import '../../../../core/utils/display_format.dart';
import '../../../../core/widgets/campus_bottom_sheet.dart';
import '../../../../core/widgets/campus_button.dart';
import '../../../../core/widgets/lively.dart';
import '../../domain/it_console_copy.dart';
import 'admin_common.dart';
import 'it_console_parts.dart';

/// One person on one screen: the account, every device signed in right now,
/// and what happened to the account lately. [onChanged] runs after a change
/// so the list behind the sheet refreshes too.
Future<void> showItAccountSheet(
  BuildContext context,
  String accountId, {
  VoidCallback? onChanged,
}) {
  return showCampusBottomSheet<void>(
    context,
    title: 'Account details',
    maxHeight: MediaQuery.of(context).size.height * 0.92,
    child: ItAccountSheet(accountId: accountId, onChanged: onChanged),
  );
}

class ItAccountSheet extends ConsumerStatefulWidget {
  const ItAccountSheet({super.key, required this.accountId, this.onChanged});

  final String accountId;
  final VoidCallback? onChanged;

  @override
  ConsumerState<ItAccountSheet> createState() => _ItAccountSheetState();
}

class _ItAccountSheetState extends ConsumerState<ItAccountSheet> {
  final TextEditingController _reason = TextEditingController();
  ItAccountDetail? _detail;
  String? _error;
  DateTime _now = DateTime.now();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final detail = await ref.read(itApiProvider).account(widget.accountId);
      if (!mounted) return;
      setState(() {
        _detail = detail;
        _error = null;
        _now = DateTime.now();
      });
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  Future<void> _changed(bool done) async {
    if (!done) return;
    widget.onChanged?.call();
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final detail = _detail;
    if (_error != null && detail == null) {
      return AdminErrorState(message: _error!, onRetry: _load);
    }
    if (detail == null) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 40),
        child: AdminLoading(label: 'Reading the account…'),
      );
    }
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final account = detail.account;
    final cooldown = DateTime.tryParse(account.deviceCooldownUntil ?? '');
    return Column(
      key: const ValueKey('it-account-sheet'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Row(
          children: <Widget>[
            NameMonogram(account.fullName, size: 52),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    account.fullName,
                    style: text.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    itDevicesSentence(account),
                    style: text.bodySmall?.copyWith(color: tokens.muted),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        ItBadgeWrap(badges: itAccountBadges(account, _now)),
        if (account.protected) ...<Widget>[
          const SizedBox(height: 10),
          const AdminInfoBanner(
            icon: Icons.shield_outlined,
            message:
                'Administrator and IT coordinator accounts are changed by a '
                'super admin. You can still read them here.',
          ),
        ],
        const SizedBox(height: 14),
        _Facts(
          title: 'Account',
          facts: <(String, String)>[
            (
              'Status',
              account.isActive
                  ? 'Active: can sign in'
                  : 'Disabled: cannot sign in',
            ),
            (
              'Role',
              '${itRoleLabel(account.role)}'
                  '${account.isItCoordinator ? ' · IT coordinator' : ''}',
            ),
            if (account.studentId != null)
              ('Student number', account.studentId!),
            if (account.email != null) ('School email', account.email!),
            if (account.program != null) ('Program', account.program!),
            if (account.createdAt != null)
              ('Account made', formatDateTime(account.createdAt)),
            if (account.lastActiveAt != null)
              ('Last used', itTimeAgo(account.lastActiveAt, _now)),
          ],
        ),
        _Facts(
          title: 'Sign-in security',
          facts: <(String, String)>[
            (
              'Password',
              account.activationPending
                  ? 'Not set yet: invited and not activated'
                  : account.mustChangePassword
                  ? 'Temporary: must choose a new one at next sign-in'
                  : 'Set by the person',
            ),
            if (account.role != 'student')
              (
                'Two-step sign-in',
                account.mfaEnabled
                    ? 'On'
                    : 'Off: only a password protects this account',
              )
            else ...<(String, String)>[
              (
                'Phone',
                account.deviceBound
                    ? 'Tied to one phone'
                    : 'Not tied to a phone yet',
              ),
              if (cooldown != null && cooldown.isAfter(_now))
                (
                  'Phone change',
                  'Another phone may sign in '
                      '${itTimeAgo(account.deviceCooldownUntil, _now)}',
                ),
            ],
          ],
        ),
        _Heading('Signed in now (${detail.sessions.length})'),
        if (detail.sessions.isEmpty)
          Text(
            'Not signed in on any device.',
            style: text.bodySmall?.copyWith(color: tokens.muted),
          )
        else
          for (final session in detail.sessions)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: ItSessionCard(
                session: session,
                now: _now,
                showPerson: false,
                onEnd: () async => _changed(
                  await runItEndSession(context, ref, _reason, session),
                ),
              ),
            ),
        const SizedBox(height: 8),
        _Heading('Recent history'),
        if (detail.history.isEmpty)
          Text(
            'Nothing recorded for this account yet.',
            style: text.bodySmall?.copyWith(color: tokens.muted),
          )
        else
          for (final entry in detail.history)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Container(
                padding: const EdgeInsets.fromLTRB(10, 6, 10, 6),
                decoration: BoxDecoration(
                  border: Border(
                    left: BorderSide(color: tokens.gold, width: 3),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      entry.label,
                      style: text.bodySmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      '${entry.bySelf ? 'By the person' : 'By ${entry.actorName ?? 'someone no longer listed'}'}'
                      ' · ${formatDateTime(entry.at)}',
                      style: text.labelSmall?.copyWith(color: tokens.muted),
                    ),
                    if (entry.reason != null)
                      Text(
                        '“${entry.reason}”',
                        style: text.labelSmall?.copyWith(
                          fontStyle: FontStyle.italic,
                        ),
                      ),
                  ],
                ),
              ),
            ),
        if (!account.protected) ...<Widget>[
          const SizedBox(height: 12),
          _Heading('Actions'),
          CampusButton(
            key: const ValueKey('it-sheet-reset'),
            label: 'Issue temporary password',
            icon: Icons.key_outlined,
            variant: CampusButtonVariant.outline,
            onPressed: () async => _changed(
              await runItAccountAction(
                context,
                ref,
                _reason,
                account,
                ItAccountAction.resetPassword,
              ),
            ),
          ),
          const SizedBox(height: 8),
          CampusButton(
            key: const ValueKey('it-sheet-sign-out'),
            label: 'Sign out everywhere',
            icon: Icons.logout,
            variant: CampusButtonVariant.outline,
            onPressed: account.activeSessions == 0
                ? null
                : () async => _changed(
                    await runItAccountAction(
                      context,
                      ref,
                      _reason,
                      account,
                      ItAccountAction.signOut,
                    ),
                  ),
          ),
          const SizedBox(height: 8),
          CampusButton(
            key: const ValueKey('it-sheet-toggle'),
            label: account.isActive ? 'Disable account' : 'Turn back on',
            icon: Icons.power_settings_new,
            variant: account.isActive
                ? CampusButtonVariant.destructive
                : CampusButtonVariant.primary,
            onPressed: () async => _changed(
              await runItAccountAction(
                context,
                ref,
                _reason,
                account,
                account.isActive
                    ? ItAccountAction.disable
                    : ItAccountAction.enable,
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.title);
  final String title;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Text(
        title.toUpperCase(),
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: tokens.isDark ? tokens.gold : tokens.maroon,
          fontWeight: FontWeight.w800,
          letterSpacing: 1.1,
        ),
      ),
    );
  }
}

class _Facts extends StatelessWidget {
  const _Facts({required this.title, required this.facts});
  final String title;
  final List<(String, String)> facts;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _Heading(title),
          DecoratedBox(
            decoration: BoxDecoration(
              border: Border.all(color: tokens.borderSubtle),
            ),
            child: Column(
              children: <Widget>[
                for (var index = 0; index < facts.length; index += 1)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      border: index == 0
                          ? null
                          : Border(top: BorderSide(color: tokens.borderSubtle)),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        SizedBox(
                          width: 118,
                          child: Text(
                            facts[index].$1,
                            style: text.labelSmall?.copyWith(
                              color: tokens.muted,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        Expanded(
                          child: Text(facts[index].$2, style: text.bodySmall),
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
