import { sha256 } from "@noble/hashes/sha256.js";

/**
 * The short class code a professor copies or shares instead of the long signed QR text, such as `K7MQ-2XPA`.
 *
 * It is the first 40 bits of SHA-256 of the QR text, written with 32 characters that cannot be mistaken for one
 * another (no 0, 1, I or O). It is derived, never stored: the professor's device computes it from its QR, and the
 * server finds it again by hashing the QR codes of the student's running classes (`POST /attendance/code`). A new QR
 * (regenerated, or the online end-of-class QR) has a new code. Typing it needs internet; the long QR text still works
 * offline. Mirrored in `polycheck_mobile/lib/src/core/utils/short_class_code.dart` (parity test).
 */
export const SHORT_CLASS_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const SHORT_CLASS_CODE_LENGTH = 8;

/** The raw 8 characters, without the dash. */
export function shortClassCodeRaw(token: string): string {
  const digest = sha256(new TextEncoder().encode(token));
  let bits = 0n;
  for (let index = 0; index < 5; index += 1) bits = (bits << 8n) | BigInt(digest[index]);
  let code = "";
  for (let index = SHORT_CLASS_CODE_LENGTH - 1; index >= 0; index -= 1) {
    code += SHORT_CLASS_CODE_ALPHABET[Number((bits >> BigInt(index * 5)) & 31n)];
  }
  return code;
}

/** `K7MQ-2XPA`: the form shown, copied and shared. */
export function shortClassCode(token: string): string {
  return formatShortClassCode(shortClassCodeRaw(token));
}

export function formatShortClassCode(raw: string): string {
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/**
 * The 8 characters a student typed, or null when it is not a short code (for example the long QR text). Spaces and
 * dashes are ignored and small letters accepted.
 */
export function normalizeShortClassCode(input: string): string | null {
  const cleaned = input.trim().toUpperCase().replace(/[\s-]+/g, "");
  if (cleaned.length !== SHORT_CLASS_CODE_LENGTH) return null;
  for (const character of cleaned) if (!SHORT_CLASS_CODE_ALPHABET.includes(character)) return null;
  return cleaned;
}
