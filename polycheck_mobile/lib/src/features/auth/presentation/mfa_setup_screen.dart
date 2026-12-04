import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../../core/api/api_providers.dart';
import '../../../core/models/mfa.dart';
import '../../../core/network/api_error.dart';
import '../../../core/providers/session_provider.dart';
import '../../../core/router/router_decision.dart';
import '../../../core/router/routes/app_routes.dart';
import '../../../core/theme/brand_theme.dart';
import '../../../core/widgets/campus_button.dart';
import '../../../core/widgets/campus_loading.dart';
import '../../../core/widgets/campus_text_field.dart';
import 'widgets/auth_shell.dart';

/// Turns on two-step sign-in: scan a QR code with an authenticator app, type
/// the code it shows, then keep the one-time backup codes.
///
/// Forced for super admins (and professors when the institution requires it)
/// before anything else; staff can also open it from their profile.
class MfaSetupScreen extends ConsumerStatefulWidget {
  const MfaSetupScreen({super.key});

  @override
  ConsumerState<MfaSetupScreen> createState() => _MfaSetupScreenState();
}

class _MfaSetupScreenState extends ConsumerState<MfaSetupScreen> {
  final TextEditingController _code = TextEditingController();
  MfaSetupStart? _setup;
  List<String>? _backupCodes;
  String? _error;
  bool _busy = false;
  bool _saved = false;

  @override
  void initState() {
    super.initState();
    _start();
  }

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final setup = await ref.read(sessionApiProvider).startMfaSetup();
      if (!mounted) return;
      setState(() => _setup = setup);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() => _error = error.message);
    } catch (_) {
      if (!mounted) return;
      setState(() => _error = 'Could not start the setup. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirm() async {
    final code = sixDigits(_code.text);
    if (code.length != 6) {
      setState(() => _error = 'Type the 6-digit code your app shows.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final codes = await ref.read(sessionApiProvider).enableMfa(code);
      if (!mounted) return;
      setState(() => _backupCodes = codes);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      _code.clear();
      setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _finish() async {
    setState(() => _busy = true);
    try {
      await ref.read(sessionProvider.notifier).refreshMe();
    } catch (_) {
      // The next profile read picks the change up.
    }
    if (!mounted) return;
    final user = ref.read(sessionProvider).user;
    if (context.canPop()) {
      context.pop(true);
      return;
    }
    final role = user == null
        ? null
        : resolveAppRole(user, officerPresident: false, officerQac: false);
    context.go(role == null ? AppRoutes.portal : roleHome(role));
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(sessionProvider).user;
    if (user == null) {
      return const Scaffold(body: CampusLoading(label: 'Checking session.'));
    }
    final forced = user.mfaSetupRequired;
    final codes = _backupCodes;
    if (codes != null) return _backupView(codes);

    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final setup = _setup;
    return AuthShell(
      eyebrow: 'Two-step sign-in',
      title: 'Connect an authenticator app',
      subtitle: forced
          ? (user.role.name == 'superAdmin'
                ? 'Administrator accounts must use two-step sign-in.'
                : 'Your institution requires two-step sign-in for '
                      'professors.')
          : 'Add a code from your phone at sign-in, so a stolen password '
                'alone cannot get into your account.',
      showBack: !forced,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            '1. Install Google Authenticator or Microsoft Authenticator.\n'
            '2. Add an account and scan this QR code (or enter the key).\n'
            '3. Type the 6-digit code the app shows for PolyCheck.',
            style: text.bodyMedium?.copyWith(height: 1.5),
          ),
          const SizedBox(height: 16),
          if (setup == null)
            SizedBox(
              height: 200,
              child: Center(
                child: _busy
                    ? const CircularProgressIndicator()
                    : CampusButton(
                        label: 'Try again',
                        variant: CampusButtonVariant.outline,
                        expand: false,
                        onPressed: _start,
                      ),
              ),
            )
          else ...[
            Container(
              color: Colors.white,
              padding: const EdgeInsets.all(12),
              child: Center(
                child: QrImageView(
                  key: const ValueKey('mfa-setup-qr'),
                  data: setup.otpauthUrl,
                  size: 200,
                  padding: EdgeInsets.zero,
                  backgroundColor: Colors.white,
                  semanticsLabel: 'QR code for your authenticator app',
                ),
              ),
            ),
            const SizedBox(height: 10),
            Text(
              'Can’t scan? Choose “enter a setup key” and type:',
              style: text.bodySmall?.copyWith(color: tokens.muted),
            ),
            const SizedBox(height: 4),
            Row(
              children: [
                Expanded(
                  child: SelectableText(
                    setup.secret,
                    key: const ValueKey('mfa-setup-secret'),
                    style: text.titleMedium?.copyWith(
                      fontFamily: 'monospace',
                      fontWeight: FontWeight.w700,
                      color: tokens.maroon,
                      letterSpacing: 1.2,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Copy key',
                  icon: const Icon(Icons.copy),
                  onPressed: () => Clipboard.setData(
                    ClipboardData(text: setup.secret.replaceAll(' ', '')),
                  ),
                ),
              ],
            ),
            Text(
              'Account: ${setup.accountLabel} · time-based',
              style: text.bodySmall?.copyWith(color: tokens.muted),
            ),
          ],
          const SizedBox(height: 18),
          CampusTextField(
            controller: _code,
            label: 'Code from the app',
            hint: '123456',
            keyboardType: TextInputType.number,
            maxLength: 6,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            autofillHints: const [AutofillHints.oneTimeCode],
            prefixIcon: Icons.pin_outlined,
            onChanged: (_) => setState(() => _error = null),
            onSubmitted: (_) => _confirm(),
          ),
          const SizedBox(height: 12),
          if (_error != null) ...[
            AuthErrorBanner(message: _error!),
            const SizedBox(height: 12),
          ],
          CampusButton(
            key: const ValueKey('mfa-setup-confirm'),
            label: 'Turn on two-step sign-in',
            loading: _busy && setup != null,
            onPressed: setup == null || _busy ? null : _confirm,
          ),
          if (forced) ...[
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: _busy
                    ? null
                    : () => ref.read(sessionProvider.notifier).logout(),
                child: const Text('Sign out instead'),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _backupView(List<String> codes) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    return AuthShell(
      eyebrow: 'Two-step sign-in is on',
      title: 'Save your backup codes',
      subtitle:
          'If you lose your phone, each code signs you in once. Keep them '
          'somewhere safe, away from your phone. They will not be shown '
          'again.',
      showBack: false,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            key: const ValueKey('mfa-backup-codes'),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              border: Border.all(color: tokens.borderSubtle),
              color: tokens.surface,
            ),
            child: Wrap(
              spacing: 18,
              runSpacing: 10,
              children: [
                for (final code in codes)
                  Text(
                    code,
                    style: text.titleMedium?.copyWith(
                      fontFamily: 'monospace',
                      fontWeight: FontWeight.w700,
                      letterSpacing: 1.2,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          CampusButton(
            label: 'Copy all codes',
            icon: Icons.copy,
            variant: CampusButtonVariant.outline,
            onPressed: () => Clipboard.setData(
              ClipboardData(
                text:
                    'PolyCheck backup codes (each works once)\n\n'
                    '${codes.join('\n')}\n',
              ),
            ),
          ),
          const SizedBox(height: 12),
          CheckboxListTile(
            key: const ValueKey('mfa-backup-saved'),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _saved,
            onChanged: (value) => setState(() => _saved = value ?? false),
            title: const Text('I saved these codes somewhere safe.'),
          ),
          const SizedBox(height: 8),
          CampusButton(
            key: const ValueKey('mfa-backup-continue'),
            label: 'Continue',
            loading: _busy,
            onPressed: _saved && !_busy ? _finish : null,
          ),
        ],
      ),
    );
  }
}
