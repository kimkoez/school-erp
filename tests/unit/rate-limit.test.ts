import { it, expect } from "vitest";
import { hit } from "@/lib/rate-limit";

it("blocks after the limit and resets after the window", () => {
  const t0 = 1_000_000;
  for (let i = 0; i < 3; i++) expect(hit("k", 3, 1000, t0)).toBe(true);
  expect(hit("k", 3, 1000, t0 + 10)).toBe(false);
  expect(hit("k", 3, 1000, t0 + 1001)).toBe(true);
});
