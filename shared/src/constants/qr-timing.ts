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

/**
 * The school's QR timing from Institution Settings (the student handbook values), counted from the moment the QR is
 * actually started. With `locked` on, professors use exactly these values and the server refuses others.
 * The server reads the same keys in `backend/src/common/qr-timing-policy.ts`.
 */
export interface SchoolQrTiming {
  locked: boolean;
  validityMinutes: number;
  graceMinutes: number;
  onlineMinutes: number;
  onlineGraceMinutes: number;
}

export const SCHOOL_QR_TIMING_DEFAULTS: SchoolQrTiming = {
  locked: false,
  validityMinutes: 15,
  graceMinutes: 15,
  onlineMinutes: ONLINE_CHECKPOINT_DEFAULT_MINUTES,
  onlineGraceMinutes: 0,
};

export function schoolQrTimingFromSettings(rows: ReadonlyArray<{ key: string; value: string }>): SchoolQrTiming {
  const values = new Map(rows.map((row) => [row.key, String(row.value ?? "").trim()]));
  const read = (key: string, fallback: number, min: number, max: number) => {
    const raw = values.get(key) ?? "";
    if (!/^\d+$/.test(raw)) return fallback;
    return Math.min(max, Math.max(min, Number.parseInt(raw, 10)));
  };
  const d = SCHOOL_QR_TIMING_DEFAULTS;
  return {
    locked: values.get("qr_timing_locked") === "true",
    validityMinutes: read("default_qr_validity_minutes", d.validityMinutes, 1, 15),
    graceMinutes: read("default_grace_period_minutes", d.graceMinutes, 0, 60),
    onlineMinutes: read("default_online_checkpoint_minutes", d.onlineMinutes, 1, 60),
    onlineGraceMinutes: read("default_online_start_grace_minutes", d.onlineGraceMinutes, 0, 30),
  };
}

/** The offered choices plus the school's own value, so a handbook value such as 7 minutes can be picked. */
export function withMinuteChoice(choices: readonly number[], value: number): number[] {
  return [...new Set([...choices, value])].sort((a, b) => a - b);
}
