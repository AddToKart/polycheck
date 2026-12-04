import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/api/api_providers.dart';
import '../../../core/models/mfa.dart';
import '../../../core/network/api_error.dart';
import '../../../core/providers/maintenance_provider.dart';
import '../../../core/providers/session_provider.dart';
import '../../../core/router/router_decision.dart';
import '../../../core/theme/brand_theme.dart';
import '../../../core/widgets/campus_button.dart';
import '../../../core/widgets/campus_text_field.dart';
import 'widgets/auth_shell.dart';

/// Faculty / staff sign-in (email + password). Staff keep multi-device access.
class FacultyLoginScreen extends ConsumerStatefulWidget {
  const FacultyLoginScreen({super.key, this.redirect, this.reason});

  final String? redirect;
  final String? reason;

  @override
  ConsumerState<FacultyLoginScreen> createState() => _FacultyLoginScreenState();
}

class _FacultyLoginScreenState extends ConsumerState<FacultyLoginScreen> {
  final TextEditingController _emailController = TextEditingController();
  final TextEditingController _passwordController = TextEditingController();
  final TextEditingController _codeController = TextEditingController();

  /// Set once the password was accepted and a two-step code is needed.
  MfaChallenge? _challenge;
  bool _useBackupCode = false;
  String? _codeNote;

  String? _emailError;
  String? _passwordError;
  String? _error;
  bool _submitting = false;

  bool get _showsExpiredNotice =>
      widget.reason == 'expired' || ref.read(sessionProvider).expiredAt != null;

  @override
  void initState() {
    super.initState();
    if (widget.reason == 'expired') {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ref.read(sessionProvider.notifier).clearExpiredReason();
      });
    }
  }

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    _codeController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final maintenance = ref.watch(maintenanceProvider);
    final tokens = BrandTheme.of(context);
    final textTheme = Theme.of(context).textTheme;
    final challenge = _challenge;
    if (challenge != null) return _codeStep(challenge);

    return AuthShell(
      eyebrow: 'Faculty & staff access',
      title: 'Sign in',
      subtitle:
          'Use your institutional email. Staff accounts may stay signed in on '
          'the web dashboard and mobile app at the same time.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_showsExpiredNotice) ...[
            const AuthInfoBanner(
              message:
                  'Your session was replaced or revoked. Sign in again to '
                  'continue.',
              icon: Icons.lock_clock_outlined,
            ),
            const SizedBox(height: 14),
          ],
          if (maintenance.enabled) ...[
            AuthInfoBanner(
              message:
                  'PolyCheck is under scheduled maintenance. Only exempt '
                  'administrators can sign in right now.',
              icon: Icons.build_outlined,
            ),
            const SizedBox(height: 14),
          ],
          CampusTextField(
            controller: _emailController,
            label: 'Institutional email',
            hint: 'name@example.edu.ph',
            prefixIcon: Icons.alternate_email,
            errorText: _emailError,
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.username],
            onChanged: (_) {
              if (_emailError != null) setState(() => _emailError = null);
            },
          ),
          const SizedBox(height: 14),
          CampusTextField(
            controller: _passwordController,
            label: 'Password',
            obscure: true,
            prefixIcon: Icons.lock_outline,
            errorText: _passwordError,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.password],
            onChanged: (_) {
              if (_passwordError != null) setState(() => _passwordError = null);
            },
            onSubmitted: (_) => _submit(),
          ),
          const SizedBox(height: 20),
          if (_error != null) ...[
            AuthErrorBanner(message: _error!),
            const SizedBox(height: 14),
          ],
          CampusButton(
            label: _submitting ? 'Verifying...' : 'Sign in',
            loading: _submitting,
            onPressed: _submitting ? null : _submit,
          ),
          const SizedBox(height: 14),
          Text(
            'Need an account? Your administrator creates faculty and staff '
            'accounts.',
            style: textTheme.bodySmall?.copyWith(
              color: tokens.muted,
              height: 1.45,
            ),
          ),
        ],
      ),
    );
  }

  bool _validate() {
    final email = _emailController.text.trim();
    final password = _passwordController.text;
    final emailError = email.isEmpty
        ? 'Enter your institutional email.'
        : (!email.contains('@') || !email.contains('.')
              ? 'Enter a valid email address.'
              : null);
    final passwordError = password.isEmpty ? 'Enter your password.' : null;
    setState(() {
      _emailError = emailError;
      _passwordError = passwordError;
      _error = null;
    });
    return emailError == null && passwordError == null;
  }

  /// Second step: the same email and password go again with the code; the
  /// server keeps nothing between the two requests.
  Widget _codeStep(MfaChallenge challenge) {
    return AuthShell(
      eyebrow: 'Two-step sign-in',
      title: _useBackupCode ? 'Use a backup code' : 'Enter your code',
      subtitle: _useBackupCode
          ? 'Type one of the backup codes you saved when you turned on '
                'two-step sign-in. Each works once.'
          : 'Open your authenticator app and type the 6-digit code shown '
                'for PolyCheck.',
      showBack: false,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          CampusTextField(
            key: const ValueKey('mfa-login-code'),
            controller: _codeController,
            label: _useBackupCode ? 'Backup code' : 'Code',
            hint: _useBackupCode ? 'ABCD-EFGH' : '123456',
            keyboardType: _useBackupCode
                ? TextInputType.text
                : TextInputType.number,
            textCapitalization: TextCapitalization.characters,
            maxLength: _useBackupCode ? 9 : 6,
            inputFormatters: _useBackupCode
                ? null
                : [FilteringTextInputFormatter.digitsOnly],
            autofillHints: const [AutofillHints.oneTimeCode],
            prefixIcon: Icons.pin_outlined,
            onSubmitted: (_) => _submit(),
          ),
          const SizedBox(height: 12),
          if (_codeNote != null) ...[
            AuthInfoBanner(message: _codeNote!, icon: Icons.mark_email_read),
            const SizedBox(height: 12),
          ],
          if (_error != null) ...[
            AuthErrorBanner(message: _error!),
            const SizedBox(height: 12),
          ],
          CampusButton(
            key: const ValueKey('mfa-login-submit'),
            label: _submitting ? 'Checking...' : 'Verify and sign in',
            loading: _submitting,
            onPressed: _submitting ? null : _submit,
          ),
          const SizedBox(height: 8),
          TextButton.icon(
            icon: const Icon(Icons.key_outlined),
            label: Text(
              _useBackupCode
                  ? 'Use the code from my app instead'
                  : 'Lost your phone? Use a backup code',
            ),
            onPressed: () => setState(() {
              _useBackupCode = !_useBackupCode;
              _codeController.clear();
              _error = null;
            }),
          ),
          if (challenge.canEmail)
            TextButton.icon(
              icon: const Icon(Icons.mail_outline),
              label: Text(
                challenge.emailHint == null
                    ? 'Email me a code'
                    : 'Email me a code at ${challenge.emailHint}',
              ),
              onPressed: _submitting ? null : () => _sendEmailCode(challenge),
            ),
          TextButton(
            onPressed: _submitting ? null : _backToPassword,
            child: const Text('Back to sign in'),
          ),
        ],
      ),
    );
  }

  void _backToPassword() {
    setState(() {
      _challenge = null;
      _codeController.clear();
      _passwordController.clear();
      _codeNote = null;
      _error = null;
      _useBackupCode = false;
    });
  }

  Future<void> _sendEmailCode(MfaChallenge challenge) async {
    setState(() {
      _error = null;
      _codeNote = null;
    });
    try {
      final sentTo = await ref
          .read(sessionApiProvider)
          .requestMfaEmailCode(challenge.token);
      if (!mounted) return;
      setState(() {
        _useBackupCode = false;
        _codeNote =
            'A code was sent to $sentTo. It can take a minute to arrive '
            'and works for 10 minutes.';
      });
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() => _error = error.message);
    }
  }

  Future<void> _submit() async {
    if (_submitting) return;
    final challenge = _challenge;
    final code = _codeController.text.trim();
    if (challenge != null) {
      final ready = _useBackupCode
          ? code.replaceAll(RegExp(r'[\s-]'), '').length == 8
          : code.length == 6;
      if (!ready) {
        setState(
          () => _error = _useBackupCode
              ? 'A backup code has 8 letters and numbers, like ABCD-EFGH.'
              : 'Type the 6-digit code.',
        );
        return;
      }
    } else if (!_validate()) {
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final user = await ref
          .read(sessionProvider.notifier)
          .loginFaculty(
            email: _emailController.text.trim(),
            password: _passwordController.text,
            mfaCode: challenge == null ? null : code,
          );
      if (!mounted) return;
      _challenge = null;
      _codeController.clear();
      if (user.mustChangePassword) return;
      final role = resolveAppRole(
        user,
        officerPresident: false,
        officerQac: false,
      );
      final destination =
          resolvePostLoginDestination(
            redirect: widget.redirect,
            role: role,
            user: user,
          ) ??
          roleHome(role);
      context.go(destination);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      if (error.isMfaRequired) {
        setState(() {
          // First time: switch to the code step. A second mfa_required means
          // the step expired on the server.
          if (_challenge != null) {
            _error = 'This sign-in step expired. Go back and sign in again.';
          }
          _challenge = MfaChallenge(
            token: error.mfaToken ?? '',
            methods: error.mfaMethods ?? const ['totp', 'backup_code'],
            emailHint: error.emailHint,
          );
        });
        return;
      }
      setState(() {
        if (_challenge != null) {
          _codeController.clear();
          _error = error.message.isEmpty
              ? 'That code did not work.'
              : error.message;
        } else if (error.isUnauthorized) {
          _error = 'Invalid email or password.';
        } else if (error.isNetworkFailure) {
          _error =
              'Cannot reach the PolyCheck server. Check your connection and '
              'try again.';
        } else {
          _error = error.message.isEmpty
              ? 'Unable to sign in. Please try again.'
              : error.message;
        }
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error =
            'Unable to sign in. Please check your connection and try again.';
      });
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }
}
