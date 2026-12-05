/// The choices a professor picks from when generating a QR code, so nobody
/// types minutes by hand. Mirrors `shared/src/constants/qr-timing.ts`.
library;

/// Face-to-face class: how long the QR counts students present (1–15 min).
const List<int> qrValidityMinuteChoices = [1, 2, 3, 5, 10, 15];

/// Face-to-face class: how long scans still count, as late, after the QR's time.
const List<int> qrGraceMinuteChoices = [0, 5, 10, 15, 30, 60];

/// Online class: how long each of the two QR codes stays open (1–60 min).
const List<int> onlineCheckpointMinuteChoices = [
  1,
  3,
  5,
  10,
  15,
  20,
  30,
  45,
  60,
];

/// Online class: optional late window after the start-of-class QR's time.
const List<int> onlineStartGraceMinuteChoices = [0, 5, 10, 15, 30];

/// Online class: the timer each QR starts with.
const int onlineCheckpointDefaultMinutes = 10;

/// "None" for no grace, otherwise "10 min".
String minuteChoiceLabel(int minutes) => minutes == 0 ? 'None' : '$minutes min';

/// The closest offered choice to a saved value.
int nearestMinuteChoice(num value, List<int> choices) {
  var best = choices.first;
  for (final choice in choices) {
    if ((choice - value).abs() < (best - value).abs()) best = choice;
  }
  return best;
}

/// The school's QR timing from Institution Settings (the student handbook
/// values), counted from the moment the QR is actually started. With
/// [locked] on, professors use exactly these values and the server refuses
/// others. Mirrors `SchoolQrTiming` in `shared/src/constants/qr-timing.ts`.
class SchoolQrTiming {
  const SchoolQrTiming({
    this.locked = false,
    this.validityMinutes = 15,
    this.graceMinutes = 15,
    this.onlineMinutes = onlineCheckpointDefaultMinutes,
    this.onlineGraceMinutes = 0,
  });

  /// Reads the setting rows (`key` → `value`); missing or odd values keep the
  /// defaults.
  factory SchoolQrTiming.fromValues(Map<String, String> values) {
    int read(String key, int fallback, int min, int max) {
      final raw = (values[key] ?? '').trim();
      if (!RegExp(r'^\d+$').hasMatch(raw)) return fallback;
      return int.parse(raw).clamp(min, max);
    }

    const d = SchoolQrTiming();
    return SchoolQrTiming(
      locked: values['qr_timing_locked']?.trim() == 'true',
      validityMinutes: read(
        'default_qr_validity_minutes',
        d.validityMinutes,
        1,
        15,
      ),
      graceMinutes: read('default_grace_period_minutes', d.graceMinutes, 0, 60),
      onlineMinutes: read(
        'default_online_checkpoint_minutes',
        d.onlineMinutes,
        1,
        60,
      ),
      onlineGraceMinutes: read(
        'default_online_start_grace_minutes',
        d.onlineGraceMinutes,
        0,
        30,
      ),
    );
  }

  final bool locked;
  final int validityMinutes;
  final int graceMinutes;
  final int onlineMinutes;
  final int onlineGraceMinutes;
}

/// The offered choices plus the school's own value, sorted.
List<int> withMinuteChoice(List<int> choices, int value) =>
    ({...choices, value}.toList()..sort());

/// What the QR prompts say when the school locked the timing.
const String schoolTimingNote =
    'Your school sets these times (student handbook). They count from the '
    'moment you start the QR.';
