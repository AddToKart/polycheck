/**
 * The choices a professor picks from when generating a QR code, so nobody types minutes by hand.
 * Mirrored in `polycheck_mobile/lib/src/core/utils/qr_timing.dart` (keep the two lists equal).
 */

/** Face-to-face class: how long the QR counts students present (the server allows 1–15 minutes). */
export const QR_VALIDITY_MINUTE_CHOICES = [1, 2, 3, 5, 10, 15] as const

/** Face-to-face class: how long scans still count, as late, after the QR's time (0–60 minutes). */
export const QR_GRACE_MINUTE_CHOICES = [0, 5, 10, 15, 30, 60] as const

/** Online class: how long each of the two QR codes stays open (the server allows 1–60 minutes). */
export const ONLINE_CHECKPOINT_MINUTE_CHOICES = [1, 3, 5, 10, 15, 20, 30, 45, 60] as const

/** Online class: optional late window after the start-of-class QR's time. The end-of-class QR has none. */
export const ONLINE_START_GRACE_MINUTE_CHOICES = [0, 5, 10, 15, 30] as const

/** Online class: the timer each QR starts with. */
export const ONLINE_CHECKPOINT_DEFAULT_MINUTES = 10

/** "None" for no grace, otherwise "10 min". */
export function minuteChoiceLabel(minutes: number): string {
  return minutes === 0 ? 'None' : `${minutes} min`
}

/** The closest offered choice to a saved value, so an older session's odd value still preselects something. */
export function nearestMinuteChoice(value: number, choices: readonly number[]): number {
  return choices.reduce((best, choice) => (Math.abs(choice - value) < Math.abs(best - value) ? choice : best), choices[0])
}
