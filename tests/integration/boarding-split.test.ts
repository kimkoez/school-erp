import { describe, it, expect, beforeEach } from "vitest";
import { db, buildWorld, enrollStudent, manager, cashier, k, type World } from "../helpers";
import { assessEnrollment, requestAdjustment, approveAdjustment } from "@/modules/finance/fees";
import { getBoardingSplit, splitBoardingAmount } from "@/modules/finance/boarding-split";
import { GRADES, SPEC_ANNUAL_FEES } from "@/modules/setup/base-data";

let w: World;
beforeEach(async () => {
  w = await buildWorld();
});

describe("boarding package split (owner rule: tuition = grade day fee)", () => {
  it("splits every grade into day fee + remainder", async () => {
    for (const g of GRADES) {
      const { enrollment } = await enrollStudent(w, g, "BOARDING");
      const a = await db.$transaction((tx) => assessEnrollment(tx, manager, enrollment.id));
      const s = await db.$transaction((tx) => getBoardingSplit(tx, a.id));
      expect(s!.tuition).toBe(BigInt(SPEC_ANNUAL_FEES[g].day));
      expect(s!.dormitory).toBe(BigInt(SPEC_ANNUAL_FEES[g].boarding - SPEC_ANNUAL_FEES[g].day));
      expect(s!.confirmed).toBe(false);
    }
  });

  it("G10: 5,000,000 → 1,000,000 tuition + 4,000,000 dormitory; day students are not split", async () => {
    const { enrollment } = await enrollStudent(w, "G10", "BOARDING");
    const a = await db.$transaction((tx) => assessEnrollment(tx, manager, enrollment.id));
    const s = await db.$transaction((tx) => getBoardingSplit(tx, a.id));
    expect([s!.tuition, s!.dormitory]).toEqual([k(1_000_000), k(4_000_000)]);
    const day = await enrollStudent(w, "G10", "DAY");
    const d = await db.$transaction((tx) => assessEnrollment(tx, manager, day.enrollment.id));
    expect(await db.$transaction((tx) => getBoardingSplit(tx, d.id))).toBeNull();
  });

  it("a 10% discount shrinks both parts proportionally and parts always sum to the net package", async () => {
    const { enrollment } = await enrollStudent(w, "G10", "BOARDING");
    const a = await db.$transaction((tx) => assessEnrollment(tx, manager, enrollment.id));
    const adj = await db.$transaction((tx) =>
      requestAdjustment(tx, cashier, { assessmentId: a.id, type: "DISCOUNT_PERCENT", percentBp: 1000, reason: "sibling", effectiveDate: new Date() }),
    );
    await db.$transaction((tx) => approveAdjustment(tx, manager, adj.id));
    const s = await db.$transaction((tx) => getBoardingSplit(tx, a.id));
    expect([s!.tuition, s!.dormitory]).toEqual([k(900_000), k(3_600_000)]);
    const odd = splitBoardingAmount(k(4_999_999), k(6_500_000), k(1_200_000));
    expect(odd.tuition + odd.dormitory).toBe(k(4_999_999));
  });
});
