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
