/**
 * Two-step sign-in (multi-factor authentication) for staff accounts.
 *
 * A super administrator must use it; a professor may, and the institution can require it for professors
 * (setting `mfa_required_professors`). Students never use it: one device per student already protects them.
 *
 * Sign-in is two requests. The first sends email + password; when the account uses two-step sign-in the server
 * answers 401 `mfa_required` (with `mfaToken` and the methods available). The second repeats email + password
 * with `mfaCode`. No password or secret is kept on the server between the two.
 */

/** How the second step can be answered. */
export type MfaMethod = 'totp' | 'backup_code' | 'email'

export const MFA_ERROR_CODES = {
  /** Password accepted; a code is needed. Carries `mfaToken`, `mfaMethods`, optional `emailHint`. */
  REQUIRED: 'mfa_required',
  /** The code was wrong or already used. */
  INVALID: 'mfa_invalid',
  /** Too many wrong codes; wait `remainingMinutes`. */
  LOCKED: 'mfa_locked',
  /** The account must set up two-step sign-in before doing anything else. */
  SETUP_REQUIRED: 'mfa_setup_required',
  /** Cannot turn it off: the account's role requires it. */
  REQUIRED_FOR_ROLE: 'mfa_required_for_role',
  /** The email code cannot be sent (mail not configured, no email on the account, or sent too recently). */
  EMAIL_UNAVAILABLE: 'mfa_email_unavailable',
  /** The sign-in step expired; sign in again with the password. */
  CHALLENGE_EXPIRED: 'mfa_challenge_expired',
} as const

export type MfaErrorCode = (typeof MFA_ERROR_CODES)[keyof typeof MFA_ERROR_CODES]

/** Body of the 401 `mfa_required` answer (beside `statusCode`, `message`). */
export interface MfaChallenge {
  code: typeof MFA_ERROR_CODES.REQUIRED
  /** Short-lived (10 min) handle for asking an email code. Not needed to submit an app or backup code. */
  mfaToken: string
  mfaMethods: MfaMethod[]
  /** Masked address the email code would go to, e.g. `j***@example.edu.ph`. */
  emailHint?: string
}

/** `GET /auth/mfa`: the signed-in account's two-step sign-in state. */
export interface MfaStatus {
  enabled: boolean
  /** The account's role requires it (it cannot be turned off). */
  required: boolean
  enabledAt?: string | null
  backupCodesRemaining: number
  /** Codes can also be emailed to the account's email (mail is configured and the account has an email). */
  emailFallbackAvailable: boolean
}

/** `POST /auth/mfa/setup`: a new authenticator secret, valid for 30 minutes until confirmed. */
export interface MfaSetupStart {
  /** Base32 secret, grouped in fours for typing by hand. */
  secret: string
  /** `otpauth://` link; shown as a QR code for the authenticator app to scan. */
  otpauthUrl: string
  /** Label the authenticator app will show (e.g. the email). */
  accountLabel: string
}

/** Returned when two-step sign-in is turned on or backup codes are replaced. Shown once, never again. */
export interface MfaBackupCodes {
  backupCodes: string[]
}

/** `POST /auth/mfa/email-code`: where the code went. */
export interface MfaEmailCodeResult {
  ok: true
  sentTo: string
}

/** Number of one-time backup codes issued. */
export const MFA_BACKUP_CODE_COUNT = 10

/** Strips spaces and dashes so `123 456` and `ABCD-EFGH` are accepted as typed. */
export function normalizeMfaCode(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase()
}

/** True when the text looks like a 6-digit app or email code. */
export function isSixDigitCode(raw: string): boolean {
  return /^\d{6}$/.test(normalizeMfaCode(raw))
}
