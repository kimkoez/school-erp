import { describe, it, expect } from "vitest";
import { kyat, percentOf, formatKyat, normalizeDigits } from "@/lib/money";
import { yangonDateString, yangonMonthRange } from "@/lib/dates";
import { normalizeRef } from "@/modules/finance/payments";

describe("money", () => {
  it("parses Myanmar digits and separators", () => {
    expect(kyat("၁,၅၀၀,၀၀၀")).toBe(1_500_000n);
    expect(kyat("1,000,000 ကျပ်")).toBe(1_000_000n);
    expect(() => kyat("12.5")).toThrow();
    expect(() => kyat(0.1 + 0.2)).toThrow();
  });
  it("rounds percentages half-up to whole kyat", () => {
    expect(percentOf(6_500_000n, 1000)).toBe(650_000n);
    expect(percentOf(333n, 5000)).toBe(167n);
  });
  it("formats", () => {
    expect(formatKyat(1_000_000n)).toBe("1,000,000");
    expect(formatKyat(1_000_000n, { myanmarDigits: true, suffix: true })).toBe("၁,၀၀၀,၀၀၀ ကျပ်");
    expect(normalizeDigits("၀၉၁")).toBe("091");
  });
  it("keeps leading zeros in references", () => {
    expect(normalizeRef(" 00 12ab ")).toBe("0012AB");
  });
});

describe("Yangon dates", () => {
  it("uses UTC+06:30", () => {
    expect(yangonDateString(new Date("2026-11-30T18:00:00Z"))).toBe("2026-12-01");
    expect(yangonDateString(new Date("2026-11-30T17:29:00Z"))).toBe("2026-11-30");
    const r = yangonMonthRange(2026, 12);
    expect(r.start.toISOString()).toBe("2026-11-30T17:30:00.000Z");
    expect(r.end.toISOString()).toBe("2026-12-31T17:30:00.000Z");
  });
});
