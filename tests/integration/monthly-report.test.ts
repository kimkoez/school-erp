import { describe, it, expect, beforeEach } from "vitest";
import { db, buildWorld, enrollStudent, manager, manager2, cashier, k, actor, type World } from "../helpers";
import { assessEnrollment } from "@/modules/finance/fees";
import { createPayment, confirmPayment, reversePayment } from "@/modules/finance/payments";
import { getMonthlyReport } from "@/modules/reports/monthly";

let w: World;
let n = 0;
beforeEach(async () => {
  w = await buildWorld();
});

async function pay(studentId: string, assessmentId: string, amount: number, when: string, account: "cash" | "kbzPay", confirm = true) {
  const method = account === "cash" ? "CASH" : "KBZPAY";
  const { payment } = await db.$transaction((tx) =>
    createPayment(tx, cashier, {
      idempotencyKey: `mr-${++n}-${Date.now()}`,
      transactionDate: new Date(when),
      tenders: [{ paymentMethodId: w.methods.get(method)!, financialAccountId: w[account].id, amount, transactionRef: account === "kbzPay" ? `REF${n}${Date.now()}` : undefined }],
      allocations: [{ studentId, assessmentId, amount }],
    }),
  );
  if (confirm) await db.$transaction((tx) => confirmPayment(tx, manager, payment.id));
  return payment;
}

describe("monthly collections report (spec §21)", () => {
  it("counts by actual Yangon transaction date, by method and receiver; excludes pending and reversed", async () => {
    const { student, enrollment } = await enrollStudent(w, "G10", "DAY");
    const a = await db.$transaction((tx) => assessEnrollment(tx, manager, enrollment.id, { postingDate: new Date("2026-06-01") }));
    await pay(student.id, a.id, 100_000, "2026-11-30T23:45:00+06:30", "cash"); // still November in Yangon
    await pay(student.id, a.id, 200_000, "2026-12-01T00:10:00+06:30", "cash");
    await pay(student.id, a.id, 300_000, "2026-12-05T10:00:00+06:30", "kbzPay");
    await pay(student.id, a.id, 50_000, "2026-12-06T10:00:00+06:30", "cash", false); // pending
    const wrong = await pay(student.id, a.id, 70_000, "2026-12-06T11:00:00+06:30", "cash");
    await db.$transaction((tx) => reversePayment(tx, manager2, wrong.id, "typo"));

    const principal = actor("u-principal", "PRINCIPAL");
    const dec = await getMonthlyReport(db, principal, "2026-12");
    expect([dec.total, dec.count, dec.toFees]).toEqual([k(500_000), 2, k(500_000)]);
    expect(dec.byMethod.map((x) => [x.code, x.total])).toEqual([["KBZPAY", k(300_000)], ["CASH", k(200_000)]]);
    expect(dec.byReceiver).toEqual([{ userId: cashier.userId, name: cashier.userId, total: k(500_000), count: 2 }]);
    expect(dec.pending).toEqual({ total: k(50_000), count: 1 });
    expect(dec.reversed).toEqual({ total: k(70_000), count: 1 });
    expect(dec.byDay.map((d) => d.date)).toEqual(["2026-12-01", "2026-12-05"]);
    expect((await getMonthlyReport(db, principal, "2026-11")).total).toBe(k(100_000));
    // Super Admin can view (owner decision); a cashier cannot.
    expect((await getMonthlyReport(db, actor("u-sa", "SUPER_ADMIN"), "2026-12")).total).toBe(k(500_000));
    await expect(getMonthlyReport(db, cashier, "2026-12")).rejects.toThrow();
  });
});

describe("home dashboard collection summary", () => {
  it("today / this month / 6-month bars / method split use Yangon transaction date and confirmed money only", async () => {
    const { getCollectionSummary } = await import("@/modules/reports/dashboard");
    const { student, enrollment } = await enrollStudent(w, "G10", "DAY");
    const a = await db.$transaction((tx) => assessEnrollment(tx, manager, enrollment.id, { postingDate: new Date("2026-06-01") }));
    await pay(student.id, a.id, 100_000, "2026-07-10T10:00:00+06:30", "cash");
    await pay(student.id, a.id, 200_000, "2026-12-01T00:10:00+06:30", "cash");
    await pay(student.id, a.id, 300_000, "2026-12-07T09:00:00+06:30", "kbzPay");
    await pay(student.id, a.id, 40_000, "2026-12-07T09:30:00+06:30", "cash", false);
    const s = await getCollectionSummary(db, actor("u-sa", "SUPER_ADMIN"), new Date("2026-12-07T12:00:00+06:30"));
    expect([s.today.total, s.today.count, s.month.total, s.month.code]).toEqual([k(300_000), 1, k(500_000), "2026-12"]);
    expect(s.pending).toEqual({ total: k(40_000), count: 1 });
    expect(s.months.map((m) => [m.code, m.total])).toEqual([
      ["2026-07", k(100_000)], ["2026-08", k(0)], ["2026-09", k(0)], ["2026-10", k(0)], ["2026-11", k(0)], ["2026-12", k(500_000)],
    ]);
    expect(s.byMethod.map((m) => [m.code, m.total])).toEqual([["KBZPAY", k(300_000)], ["CASH", k(200_000)]]);
    expect(s.recent).toHaveLength(4);
    await expect(getCollectionSummary(db, cashier)).rejects.toThrow();
  });
});
