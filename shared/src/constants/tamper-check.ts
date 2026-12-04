/**
 * Wording for the attendance tamper check (the "ledger verify" in code).
 * Readers are administrators and IT coordinators, not engineers: never say
 * hash, chain, anchor or ledger here. Mirrored in
 * `polycheck_mobile/lib/src/core/utils/tamper_check.dart` (parity test).
 */
import { formatDateTime } from "../utils/display-format";
import type { LedgerVerifyResult } from "../utils/ledger";

export const TAMPER_CHECK_TITLE = "Tamper check";

export const TAMPER_CHECK_BUTTON = "Check attendance records";

export const TAMPER_CHECK_SUMMARY =
  "Makes sure no attendance record was changed or deleted after it was saved. It only reads; nothing is changed.";

/** "How does this work?" paragraphs. */
export const TAMPER_CHECK_HOW: readonly string[] = [
  "Every time attendance is saved, PolyCheck gives the record a seal made from the record itself and the record saved before it in the same class, like links in a chain.",
  "If someone later edits a record directly in the database, its seal no longer matches. If someone deletes one, the next record points at a link that is gone. Each night PolyCheck also writes down how many records each day had, so deleting the last records of a day is noticed too.",
  "This check reopens every record and tests every seal. Marks a professor changes through PolyCheck are not tampering: those go through the normal screens and are listed in this audit log.",
];

/** Hours after which the last check is shown as out of date. */
export const TAMPER_CHECK_STALE_HOURS = 24;

/** What went wrong, keyed by the server's break reason. */
export const TAMPER_BREAK_REASONS: Readonly<Record<string, string>> = {
  hash_mismatch: "This attendance record was changed after it was saved.",
  link_mismatch:
    "An attendance record saved before this one in the same class is missing: it was deleted after it was saved.",
  anchor_mismatch:
    "A day now has fewer attendance records than PolyCheck counted that night: records were deleted afterwards.",
};

export const TAMPER_BREAK_UNKNOWN =
  "An attendance record did not pass the check.";

export const TAMPER_BROKEN_GUIDANCE =
  "Do not edit or delete any attendance record. Download the report and give it to the system administrator; it is the evidence.";

export const TAMPER_NOTHING_YET =
  "No attendance has been recorded yet, so there is nothing to check.";

export const TAMPER_UNPROTECTED =
  "These records were saved before tamper protection was turned on, so they cannot be checked. Records saved from now on are protected.";

export function tamperBreakReason(reason: string | undefined): string {
  return (reason && TAMPER_BREAK_REASONS[reason]) || TAMPER_BREAK_UNKNOWN;
}

/** Headline for a result, also used by the downloadable report. */
export function tamperResultTitle(result: LedgerVerifyResult): string {
  const status = result.status ?? (result.verified ? "verified" : "broken");
  if (status === "verified") return "All attendance records are intact";
  if (status === "broken") return "A changed or deleted attendance record was found";
  return (result.unhashedRecords ?? 0) > 0
    ? "No records are protected yet"
    : "Nothing to check yet";
}

/**
 * Plain-text report of one check, for an administrator to keep or hand on as
 * evidence. Ids are included last, for whoever investigates in the database.
 */
export function tamperCheckReport(
  result: LedgerVerifyResult,
  checkedBy?: string | null,
): string {
  const lines: string[] = ["PolyCheck attendance tamper check", ""];
  if (result.checkedAt) {
    lines.push(
      `Checked: ${formatDateTime(result.checkedAt)} campus time (${result.checkedAt})`,
    );
  }
  if (checkedBy) lines.push(`Checked by: ${checkedBy}`);
  lines.push(`Result: ${tamperResultTitle(result)}`);
  lines.push(
    `Records checked: ${result.recordsChecked.toLocaleString("en-US")} in ${result.sessionsChecked.toLocaleString("en-US")} classes`,
  );
  if ((result.unhashedRecords ?? 0) > 0) {
    lines.push(
      `Older records saved before protection began (not checked): ${(result.unhashedRecords ?? 0).toLocaleString("en-US")}`,
    );
  }
  const broken = result.brokenAt;
  if (broken) {
    const details = broken.details ?? {};
    lines.push("", `What was found: ${tamperBreakReason(broken.reason)}`);
    const subject = [details.subjectCode, details.subjectName]
      .filter(Boolean)
      .join(" ");
    if (subject) lines.push(`Subject: ${subject}`);
    if (details.sectionName) lines.push(`Section: ${details.sectionName}`);
    if (details.sessionDate) {
      lines.push(
        `Class date: ${details.sessionDate}${details.startTime ? ` ${details.startTime}` : ""}`,
      );
    }
    if (details.studentName) {
      lines.push(
        `Student: ${details.studentName}${details.studentNumber ? ` (${details.studentNumber})` : ""}`,
      );
    }
    lines.push("", `What to do: ${TAMPER_BROKEN_GUIDANCE}`);
    lines.push(
      "",
      "For the investigator",
      `Record ID: ${broken.recordId || "unknown"}`,
      `Class ID: ${broken.sessionId || "unknown"}`,
      `Reason code: ${broken.reason}`,
    );
  }
  lines.push("", "How the check works", ...TAMPER_CHECK_HOW);
  return `${lines.join("\n")}\n`;
}
