import { describe, expect, it } from "vitest";
import {
  TAMPER_BROKEN_GUIDANCE,
  TAMPER_CHECK_HOW,
  tamperBreakReason,
  tamperCheckReport,
  tamperResultTitle,
} from "./tamper-check";

describe("tamper check wording", () => {
  it("never uses engineering words", () => {
    const all = [...TAMPER_CHECK_HOW, TAMPER_BROKEN_GUIDANCE, tamperBreakReason("hash_mismatch"), tamperBreakReason("link_mismatch"), tamperBreakReason("anchor_mismatch")].join(" ");
    expect(all).not.toMatch(/\b(hash|ledger|anchor|chain head)\b/i);
  });

  it("names each verdict plainly", () => {
    expect(tamperResultTitle({ status: "verified", verified: true, recordsChecked: 3, sessionsChecked: 1 })).toBe("All attendance records are intact");
    expect(tamperResultTitle({ status: "insufficient_data", verified: false, recordsChecked: 0, sessionsChecked: 0, unhashedRecords: 0 })).toBe("Nothing to check yet");
    expect(tamperResultTitle({ status: "insufficient_data", verified: false, recordsChecked: 0, sessionsChecked: 0, unhashedRecords: 5 })).toBe("No records are protected yet");
    expect(tamperResultTitle({ verified: false, recordsChecked: 2, sessionsChecked: 1 })).toBe("A changed or deleted attendance record was found");
  });

  it("puts the class and student before the ids in the report", () => {
    const report = tamperCheckReport(
      {
        status: "broken",
        verified: false,
        recordsChecked: 300,
        sessionsChecked: 9,
        checkedAt: "2026-12-04T02:00:00.000Z",
        brokenAt: {
          sessionId: "sess-9",
          recordId: "rec-77",
          reason: "hash_mismatch",
          details: { subjectCode: "IT 101", subjectName: "Programming", sectionName: "Section 3-1 · BSIT", sessionDate: "2026-12-02", startTime: "08:00", studentName: "Juan Dela Cruz", studentNumber: "2024-00001-MN-0" },
        },
      },
      "Ana Cruz",
    );
    expect(report).toContain("Checked by: Ana Cruz");
    expect(report).toContain("What was found: This attendance record was changed after it was saved.");
    expect(report).toContain("Student: Juan Dela Cruz (2024-00001-MN-0)");
    expect(report).toContain("Record ID: rec-77");
    expect(report.indexOf("Student:")).toBeLessThan(report.indexOf("Record ID:"));
  });
});
