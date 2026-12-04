import '../../../core/api/it_api.dart';

/// Wording and small rules for the IT console, the same as the website's
/// `frontend/src/lib/it-console.ts`.
const Map<String, String> itRoleLabels = <String, String>{
  'student': 'Student',
  'teacher': 'Professor',
  'super_admin': 'Administrator',
};

String itRoleLabel(String role) => itRoleLabels[role] ?? role;

/// What each account action does, and when to use it.
({String explain, String when}) itActionCopy(ItAccountAction action) =>
    switch (action) {
      ItAccountAction.disable => (
        explain:
            'The person is signed out on every device and cannot sign in '
            'until the account is turned back on.',
        when:
            'Use it for a stolen phone or laptop, a shared password, or '
            'sign-ins the person does not recognise.',
      ),
      ItAccountAction.enable => (
        explain: 'The person can sign in again with their current password.',
        when:
            'Use it once the problem that got the account disabled is '
            'sorted out.',
      ),
      ItAccountAction.signOut => (
        explain:
            'Every phone and browser signed in to this account is signed out. '
            'The password stays the same.',
        when:
            'Use it when the person left themselves signed in on a shared or '
            'lost device.',
      ),
      ItAccountAction.resetPassword => (
        explain:
            'A new temporary password is shown to you once. The person is '
            'signed out everywhere and must choose a new password when they '
            'sign in.',
        when:
            'Use it when the person forgot their password and cannot reset it '
            'by email. Hand it over in person.',
      ),
    };

const Map<String, String> itActivityLabels = <String, String>{
  'disabled': 'Disabled an account',
  'enabled': 'Turned an account back on',
  'signed_out': 'Signed an account out everywhere',
  'password_reset': 'Issued a temporary password',
  'session_ended': 'Ended one sign-in session',
};

const Map<String, String> itActivityVerbs = <String, String>{
  'disabled': 'disabled the account of',
  'enabled': 'turned back on the account of',
  'signed_out': 'signed out everywhere',
  'password_reset': 'issued a temporary password to',
  'session_ended': 'ended one sign-in session of',
};

enum ItBadgeTone { alert, warn, good, plain }

class ItBadge {
  const ItBadge(this.label, this.tone);
  final String label;
  final ItBadgeTone tone;
}

/// The short labels beside an account's name, most urgent first.
List<ItBadge> itAccountBadges(ItAccount account, DateTime now) {
  final badges = <ItBadge>[];
  if (!account.isActive) {
    badges.add(const ItBadge('Disabled', ItBadgeTone.alert));
  }
  if (account.activationPending) {
    badges.add(const ItBadge('Invited, not activated', ItBadgeTone.warn));
  }
  if (account.mustChangePassword) {
    badges.add(const ItBadge('Must change password', ItBadgeTone.warn));
  }
  final cooldown = DateTime.tryParse(account.deviceCooldownUntil ?? '');
  if (cooldown != null && cooldown.isAfter(now)) {
    badges.add(const ItBadge('Phone change waiting', ItBadgeTone.warn));
  }
  if (account.isItCoordinator) {
    badges.add(const ItBadge('IT coordinator', ItBadgeTone.plain));
  }
  if (account.role != 'student') {
    badges.add(
      account.mfaEnabled
          ? const ItBadge('Two-step on', ItBadgeTone.good)
          : const ItBadge('No two-step', ItBadgeTone.warn),
    );
  }
  return badges;
}

String _plural(int count, String one, String many) =>
    '$count ${count == 1 ? one : many}';

/// "Signed in on 1 phone and 2 browsers", or "Not signed in anywhere".
String itDevicesSentence(ItAccount account) {
  if (account.activeSessions == 0) return 'Not signed in anywhere';
  final parts = <String>[
    if (account.mobileSessions > 0)
      _plural(account.mobileSessions, 'phone', 'phones'),
    if (account.webSessions > 0)
      _plural(account.webSessions, 'browser', 'browsers'),
    if (account.otherSessions > 0)
      _plural(account.otherSessions, 'other device', 'other devices'),
  ];
  if (parts.isEmpty) {
    return 'Signed in on ${_plural(account.activeSessions, 'device', 'devices')}';
  }
  if (parts.length == 1) return 'Signed in on ${parts.first}';
  return 'Signed in on ${parts.sublist(0, parts.length - 1).join(', ')} '
      'and ${parts.last}';
}

/// "just now", "5 min ago", "3 h ago", "2 days ago"; "in 4 days" ahead.
String itTimeAgo(String? iso, DateTime now) {
  final at = DateTime.tryParse(iso ?? '');
  if (at == null) return iso == null || iso.isEmpty ? 'never' : 'unknown';
  final diff = now.difference(at);
  final future = diff.isNegative;
  final minutes = (diff.inSeconds.abs() / 60).round();
  String say(int amount, String unit, {bool plain = false}) {
    final words = plain || amount == 1 ? '$amount $unit' : '$amount ${unit}s';
    return future ? 'in $words' : '$words ago';
  }

  if (minutes < 1) return future ? 'in a moment' : 'just now';
  if (minutes < 60) return say(minutes, 'min', plain: true);
  final hours = (minutes / 60).round();
  if (hours < 24) return say(hours, 'h', plain: true);
  final days = (hours / 24).round();
  if (days < 60) return say(days, 'day');
  return say((days / 30).round(), 'month');
}

/// The device kinds the session filter offers.
const Map<String, String> itDeviceLabels = <String, String>{
  'mobile': 'Phone app',
  'web': 'Web browser',
  'unknown': 'Unknown device',
};
