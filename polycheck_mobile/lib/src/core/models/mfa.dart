/// Two-step sign-in (authenticator app + backup codes) for staff accounts.
/// Mirrors `shared/src/types/mfa.ts`.
library;

/// `GET /auth/mfa`.
class MfaStatus {
  const MfaStatus({
    required this.enabled,
    required this.required,
    required this.backupCodesRemaining,
    required this.emailFallbackAvailable,
    this.enabledAt,
  });

  factory MfaStatus.fromJson(Map<String, dynamic> json) => MfaStatus(
    enabled: json['enabled'] == true,
    required: json['required'] == true,
    enabledAt: json['enabledAt'] is String ? json['enabledAt'] as String : null,
    backupCodesRemaining: json['backupCodesRemaining'] is num
        ? (json['backupCodesRemaining'] as num).toInt()
        : 0,
    emailFallbackAvailable: json['emailFallbackAvailable'] == true,
  );

  final bool enabled;

  /// The account's role requires it; it cannot be turned off.
  final bool required;
  final String? enabledAt;
  final int backupCodesRemaining;
  final bool emailFallbackAvailable;
}

/// `POST /auth/mfa/setup`: valid 30 minutes until confirmed.
class MfaSetupStart {
  const MfaSetupStart({
    required this.secret,
    required this.otpauthUrl,
    required this.accountLabel,
  });

  factory MfaSetupStart.fromJson(Map<String, dynamic> json) => MfaSetupStart(
    secret: '${json['secret'] ?? ''}',
    otpauthUrl: '${json['otpauthUrl'] ?? ''}',
    accountLabel: '${json['accountLabel'] ?? ''}',
  );

  /// Base32 key grouped in fours, for typing into the app by hand.
  final String secret;

  /// Shown as a QR code for the authenticator app to scan.
  final String otpauthUrl;
  final String accountLabel;
}

/// The sign-in step after the password, from a 401 `mfa_required` answer.
class MfaChallenge {
  const MfaChallenge({
    required this.token,
    required this.methods,
    this.emailHint,
  });

  final String token;
  final List<String> methods;
  final String? emailHint;

  bool get canEmail => methods.contains('email');
}

/// Keeps digits only, so a pasted `123 456` still works.
String sixDigits(String value) {
  final digits = value.replaceAll(RegExp(r'\D'), '');
  return digits.length > 6 ? digits.substring(0, 6) : digits;
}
