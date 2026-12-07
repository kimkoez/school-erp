import { describe, it, expect, beforeEach } from "vitest";
import { db, buildWorld, enrollStudent, cashier, manager, k, type World } from "../helpers";
import { assessEnrollment } from "@/modules/finance/fees";
import { createPayment, confirmPayment } from "@/modules/finance/payments";
import { getAssessmentBalancesBulk } from "@/modules/finance/balances";
import { getFeeDashboard } from "@/modules/finance/fee-dashboard";
import { GRADES, SPEC_ANNUAL_FEES } from "@/modules/setup/base-data";

let w: World;
beforeEach(async () => {
  w = await buildWorld();
});

async function assess(grade: string, type: "DAY" | "BOARDING") {
  const { student, enrollment } = await enrollStudent(w, grade, type);
  const a = await db.$transaction((tx) => assessEnrollment(tx, manager, enrollment.id, { postingDate: new Date("2026-06-01") }));
  return { student, assessment: a };
}

async function payConfirmed(studentId: string, assessmentId: string, amount: number) {
  const { payment } = await db.$transaction((tx) =>
    createPayment(tx, cashier, {
      idempotencyKey: `dash-${studentId}-${amount}`,
      transactionDate: new Date("2026-07-10T10:00:00+06:30"),
      tenders: [{ paymentMethodId: w.methods.get("CASH")!, financialAccountId: w.cash.id, amount }],
      allocations: [{ studentId, assessmentId, amount }],
    }),
  );
  await db.$transaction((tx) => confirmPayment(tx, manager, payment.id));
}

describe("home dashboard fee table", () => {
  it("shows the active annual rates for every grade, with the dormitory portion", async () => {
    const d = await getFeeDashboard(db, w.yearId);
    expect(d.versionNo).toBe(1);
    expect(d.rows.map((r) => r.gradeCode)).toEqual([...GRADES]);
    for (const r of d.rows) {
      const spec = SPEC_ANNUAL_FEES[r.gradeCode as (typeof GRADES)[number]];
      expect(r.dayFee).toBe(BigInt(spec.day));
      expect(r.boardingFee).toBe(BigInt(spec.boarding));
      expect(r.dormitoryPortion).toBe(BigInt(spec.boarding - spec.day));
    }
    expect(d.totals).toEqual({ dayStudents: 0, boardingStudents: 0, netFees: k(0), collected: k(0), outstanding: k(0) });
  });

  it("totals expected, collected and outstanding per grade and agree with the balance engine", async () => {
    const a = await assess("G10", "BOARDING");
    const b = await assess("G10", "DAY");
    const c = await assess("KG", "DAY");
    await payConfirmed(a.student.id, a.assessment.id, 2_000_000);
    await payConfirmed(c.student.id, c.assessment.id, 500_000);

    const d = await getFeeDashboard(db, w.yearId);
    const g10 = d.rows.find((r) => r.gradeCode === "G10")!;
    expect([g10.dayStudents, g10.boardingStudents]).toEqual([1, 1]);
    expect(g10.netFees).toBe(k(6_000_000));
    expect(g10.collected).toBe(k(2_000_000));
    expect(g10.outstanding).toBe(k(4_000_000));
    const kg = d.rows.find((r) => r.gradeCode === "KG")!;
    expect([kg.netFees, kg.collected, kg.outstanding]).toEqual([k(500_000), k(500_000), k(0)]);

    const engine = await getAssessmentBalancesBulk(db, [a.assessment.id, b.assessment.id, c.assessment.id]);
    const sum = (f: "netFee" | "netPaid" | "outstanding") => [...engine.values()].reduce((s, x) => s + x[f], k(0));
    expect(d.totals).toEqual({ dayStudents: 2, boardingStudents: 1, netFees: sum("netFee"), collected: sum("netPaid"), outstanding: sum("outstanding") });
  });

  it("returns empty rates when the year has no active fee schedule", async () => {
    const y = await db.academicYear.create({ data: { code: "2027-2028", startDate: new Date("2027-06-01"), endDate: new Date("2028-03-31") } });
    const d = await getFeeDashboard(db, y.id);
    expect(d.versionNo).toBeNull();
    expect(d.rows.every((r) => r.dayFee === null && r.boardingFee === null && r.dormitoryPortion === null)).toBe(true);
  });
});
