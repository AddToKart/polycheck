import { describe, expect, it } from "vitest";
import { normalizeShortClassCode, shortClassCode, shortClassCodeRaw } from "./short-class-code";

describe("short class code", () => {
  it("is 8 unambiguous characters shown as XXXX-XXXX and stable for the same QR", () => {
    const code = shortClassCode("eyJzZXNzaW9uSWQiOiJhIn0.c2lnbmF0dXJl");
    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    expect(shortClassCode("eyJzZXNzaW9uSWQiOiJhIn0.c2lnbmF0dXJl")).toBe(code);
    expect(shortClassCode("another.token")).not.toBe(code);
  });

  it("matches the fixture the app checks too", () => {
    expect(shortClassCodeRaw("polycheck-parity-fixture")).toBe(PARITY);
  });

  it("reads what a student types", () => {
    expect(normalizeShortClassCode(" k7mq-2xpa ")).toBe("K7MQ2XPA");
    expect(normalizeShortClassCode("K7MQ 2XPA")).toBe("K7MQ2XPA");
    expect(normalizeShortClassCode("K7MQ2XP")).toBeNull();
    expect(normalizeShortClassCode("K0MQ2XPA")).toBeNull();
    expect(normalizeShortClassCode("eyJzZXNzaW9uSWQiOiJhIn0.c2lnbmF0dXJl")).toBeNull();
  });
});

const PARITY = "QRDKAPJT";
