import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/api/api_providers.dart';
import '../../../../core/models/mfa.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/providers/session_provider.dart';
import '../../../../core/router/routes/app_routes.dart';
import '../../../../core/theme/brand_theme.dart';
import '../../../../core/widgets/campus_button.dart';
import '../../../../core/widgets/campus_dialog.dart';
import '../../../../core/widgets/campus_text_field.dart';
import '../../../../core/widgets/campus_toast.dart';

/// Profile section for staff: turn two-step sign-in on, make new backup codes,
/// or turn it off when the role allows.
class TwoStepPanel extends ConsumerStatefulWidget {
  const TwoStepPanel({super.key});

  @override
  ConsumerState<TwoStepPanel> createState() => _TwoStepPanelState();
}

class _TwoStepPanelState extends ConsumerState<TwoStepPanel> {
  /// Owned here so it outlives the code dialog's exit animation.
  final TextEditingController _code = TextEditingController();
  MfaStatus? _status;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final status = await ref.read(sessionApiProvider).mfaStatus();
      if (mounted) setState(() => _status = status);
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _error = error.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not load two-step sign-in.');
    }
  }

  Future<void> _turnOn() async {
    await context.push<bool>(AppRoutes.mfaSetup);
    if (mounted) await _load();
  }

  Future<String?> _askCode(String title, String description) async {
    _code.clear();
    final ok = await showCampusDialog<bool>(
      context,
      title: title,
      description: description,
      child: CampusTextField(
        key: const ValueKey('two-step-code'),
        controller: _code,
        label: 'Code from your app',
        hint: '123456',
        keyboardType: TextInputType.number,
        maxLength: 6,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
      ),
      actionBuilders: <CampusDialogActionBuilder>[
        (dialogContext) => TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(false),
          child: const Text('Cancel'),
        ),
        (dialogContext) => CampusButton(
          label: 'Confirm',
          expand: false,
          height: 44,
          onPressed: () => Navigator.of(dialogContext).pop(true),
        ),
      ],
    );
    final code = sixDigits(_code.text);
    if (ok != true) return null;
    if (code.length != 6) {
      setState(() => _error = 'Type the 6-digit code from your app.');
      return null;
    }
    return code;
  }

  Future<void> _regenerate() async {
    final code = await _askCode(
      'Make new backup codes',
      'Your old backup codes stop working.',
    );
    if (code == null || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final codes = await ref
          .read(sessionApiProvider)
          .regenerateMfaBackupCodes(code);
      if (!mounted) return;
      await _showCodes(codes);
      await _load();
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _disable() async {
    final code = await _askCode(
      'Turn off two-step sign-in',
      'Your account will sign in with the password only.',
    );
    if (code == null || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final status = await ref.read(sessionApiProvider).disableMfa(code);
      try {
        await ref.read(sessionProvider.notifier).refreshMe();
      } catch (_) {
        // The next profile read picks it up.
      }
      if (!mounted) return;
      setState(() => _status = status);
      CampusToast.showIn(
        context,
        'Two-step sign-in is off.',
        tone: CampusToastTone.info,
      );
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _showCodes(List<String> codes) {
    return showCampusDialog<void>(
      context,
      title: 'Your new backup codes',
      description:
          'Each signs you in once if you lose your phone. They will not be '
          'shown again.',
      child: SelectableText(
        codes.join('\n'),
        style: const TextStyle(
          fontFamily: 'monospace',
          fontSize: 16,
          fontWeight: FontWeight.w700,
          height: 1.6,
        ),
      ),
      actionBuilders: <CampusDialogActionBuilder>[
        (dialogContext) => TextButton(
          onPressed: () => Clipboard.setData(
            ClipboardData(
              text: 'PolyCheck backup codes\n\n${codes.join('\n')}\n',
            ),
          ),
          child: const Text('Copy'),
        ),
        (dialogContext) => CampusButton(
          label: 'I saved them',
          expand: false,
          height: 44,
          onPressed: () => Navigator.of(dialogContext).pop(),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final status = _status;
    return Container(
      key: const ValueKey('two-step-panel'),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: tokens.surface,
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                status?.enabled == true
                    ? Icons.verified_user
                    : Icons.shield_outlined,
                color: status?.enabled == true ? Colors.green : tokens.muted,
              ),
              const SizedBox(width: 8),
              Text(
                'Two-step sign-in',
                style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700),
              ),
            ],
          ),
          const SizedBox(height: 6),
          if (status == null && _error == null)
            Text('Loading…', style: text.bodySmall)
          else if (status != null && status.enabled) ...[
            Text(
              'On. Signing in asks for a code from your authenticator app.',
              style: text.bodySmall,
            ),
            Text(
              '${status.backupCodesRemaining} of 10 backup codes left.'
              '${status.backupCodesRemaining <= 3 ? ' Make new ones soon.' : ''}',
              style: text.bodySmall,
            ),
            if (status.required)
              Text(
                'Your account must keep it on.',
                style: text.bodySmall?.copyWith(color: tokens.muted),
              ),
          ] else if (status != null)
            Text(
              'Off. Add a code from your phone at sign-in, so a stolen '
              'password alone cannot get into your account.',
              style: text.bodySmall,
            ),
          if (_error != null) ...[
            const SizedBox(height: 6),
            Text(
              _error!,
              style: text.bodySmall?.copyWith(color: tokens.maroon),
            ),
          ],
          const SizedBox(height: 12),
          if (status == null)
            CampusButton(
              label: 'Try again',
              variant: CampusButtonVariant.outline,
              onPressed: _load,
            )
          else if (!status.enabled)
            CampusButton(
              key: const ValueKey('two-step-turn-on'),
              label: 'Turn on two-step sign-in',
              icon: Icons.verified_user_outlined,
              onPressed: _busy ? null : _turnOn,
            )
          else ...[
            CampusButton(
              label: 'Make new backup codes',
              icon: Icons.key_outlined,
              variant: CampusButtonVariant.outline,
              loading: _busy,
              onPressed: _busy ? null : _regenerate,
            ),
            if (!status.required) ...[
              const SizedBox(height: 8),
              CampusButton(
                label: 'Turn off',
                variant: CampusButtonVariant.outline,
                onPressed: _busy ? null : _disable,
              ),
            ],
          ],
        ],
      ),
    );
  }
}
