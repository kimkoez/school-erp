import { describe, it, expect, beforeEach } from "vitest";
import { db, buildWorld, enrollStudent, manager, manager2, cashier, k, actor, type World } from "../helpers";
import { assessEnrollment } from "@/modules/finance/fees";
import { confirmPayment } from "@/modules/finance/payments";
import { receivePayment, getCounterContext } from "@/modules/finance/receive";
import { getAssessmentBalance, getStudentCredit } from "@/modules/finance/balances";
import { addFinancialAccount } from "@/modules/setup/school";
import { setSetting } from "@/modules/setup/settings";

let w: World;
let key = 0;
const owner = actor("u-owner-settings", "SCHOOL_OWNER");
const admin = actor("u-admin", "SUPER_ADMIN");

async function mkStudent(grade = "G10", type: "DAY" | "BOARDING" = "DAY") {
  const { student, enrollment } = await enrollStudent(w, grade, type);
  const a = await db.$transaction((tx) => assessEnrollment(tx, manager, enrollment.id, { postingDate: new Date("2026-06-01") }));
  return { student, assessment: a };
}
const today = () => new Date(Date.now() + 6.5 * 3600_000).toISOString().slice(0, 10);
const receive = (who: typeof manager, studentId: string, amount: string, accountId: string, ref?: string) =>
  receivePayment(db, who, { idempotencyKey: `rcv-${Date.now()}-${++key}`, studentId, amount, financialAccountId: accountId, transactionDate: today(), transactionRef: ref });

beforeEach(async () => {
  w = await buildWorld();
});

describe("counter: receive money for one student (spec §16)", () => {
  it("cash with self-confirm for cash: receipt at once, receiver logged, balance updated", async () => {
    await setSetting(db, admin, "payments.selfConfirm", "CASH_ONLY");
    const { student, assessment } = await mkStudent();
    const r = await receive(manager, student.id, "300,000", w.cash.id);
    expect(r.confirmed).toBe(true);
    expect(r.receipt?.receiptNo).toMatch(/^RC\d{4}-/);
    expect(r.payment.enteredBy).toBe(manager.userId);
    expect(r.payment.confirmedBy).toBe(manager.userId);
    const snap = r.receipt!.snapshot as { lines: { balanceAfter: string; previouslyPaid: string }[]; receivedBy: string };
    expect(snap.receivedBy).toBe(manager.userId);
    expect(snap.lines[0]).toMatchObject({ previouslyPaid: "0", balanceAfter: "700000" });
    const bal = await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id));
    expect(bal.outstanding).toBe(k(700_000));
  });

  it("online transfer waits for a second person even when cash may be self-confirmed", async () => {
    await setSetting(db, admin, "payments.selfConfirm", "CASH_ONLY");
    const { student } = await mkStudent();
    const r = await receive(manager, student.id, "500000", w.kbzPay.id, "0123 4567 89");
    expect([r.confirmed, r.payment.status, r.receipt]).toEqual([false, "PENDING_VERIFICATION", null]);
    await expect(db.$transaction((tx) => confirmPayment(tx, manager, r.payment.id))).rejects.toThrow(/cannot confirm/);
    const done = await db.$transaction((tx) => confirmPayment(tx, manager2, r.payment.id));
    expect(done.receipt.receiptNo).toBeTruthy();
    // online needs a transaction id
    await expect(receive(manager, student.id, "1000", w.kbzPay.id)).rejects.toThrow(/reference/);
  });

  it("with the default rule (NONE) even cash waits; a cashier never confirms", async () => {
    const { student } = await mkStudent();
    const a = await receive(manager, student.id, "100000", w.cash.id);
    expect(a.confirmed).toBe(false);
    await setSetting(db, admin, "payments.selfConfirm", "ALL");
    const b = await receive(cashier, student.id, "100000", w.cash.id);
    expect(b.confirmed).toBe(false); // cashier has no payment.confirm
  });

  it("money above what is owed (after pending payments) becomes student credit", async () => {
    await setSetting(db, admin, "payments.selfConfirm", "CASH_ONLY");
    const { student, assessment } = await mkStudent("KG"); // 500,000
    await receive(cashier, student.id, "200000", w.cash.id); // pending
    const ctx = await db.$transaction((tx) => getCounterContext(tx, student.id));
    expect([ctx.balance!.outstanding, ctx.pending, ctx.dueNow]).toEqual([k(500_000), k(200_000), k(300_000)]);
    const r = await receive(manager, student.id, "450000", w.cash.id);
    expect([r.toFee, r.toCredit]).toEqual([k(300_000), k(150_000)]);
    expect(await db.$transaction((tx) => getStudentCredit(tx, student.id))).toBe(k(150_000));
    expect((await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id))).outstanding).toBe(k(200_000));
  });

  it("rejects a wrong account type, future dates, and replays a double click", async () => {
    await setSetting(db, admin, "payments.selfConfirm", "CASH_ONLY");
    const { student } = await mkStudent();
    const cashMethod = await db.paymentMethod.findUniqueOrThrow({ where: { code: "CASH" } });
    await expect(
      receivePayment(db, manager, { idempotencyKey: "x-wrong-acct", studentId: student.id, amount: "1000", paymentMethodId: cashMethod.id, financialAccountId: w.kbzBank.id, transactionDate: today() }),
    ).rejects.toThrow(/လက်ခံ၍ မရပါ/);
    await expect(
      receivePayment(db, manager, { idempotencyKey: "x-future-1", studentId: student.id, amount: "1000", financialAccountId: w.cash.id, transactionDate: "2099-01-01" }),
    ).rejects.toThrow(/အနာဂတ်/);
    const input = { idempotencyKey: "same-click-1", studentId: student.id, amount: "1000", financialAccountId: w.cash.id, transactionDate: today() };
    const a = await receivePayment(db, manager, input);
    const b = await receivePayment(db, manager, input);
    expect(b.payment.id).toBe(a.payment.id);
    expect(await db.payment.count()).toBe(1);
  });

  it("finance can add receiving accounts; each gets its own ledger account", async () => {
    const acct = await addFinancialAccount(db, manager, { name: "Wave ဆိုင်", methodCode: "WAVEPAY", identifierMasked: "4321" });
    const again = await addFinancialAccount(db, manager, { name: "CB ဘဏ်", methodCode: "BANK_TRANSFER" });
    const gl = await db.chartOfAccount.findMany({ where: { id: { in: [acct.glAccountId, again.glAccountId] } } });
    expect(gl.map((g) => g.code).sort()).toEqual(["1202", "1302"]);
    expect(acct.identifierMasked).toBe("****4321");
    await expect(addFinancialAccount(db, cashier, { name: "x", methodCode: "CASH" })).rejects.toThrow();
    await expect(setSetting(db, manager, "payments.selfConfirm", "ALL")).rejects.toThrow(); // finance manager cannot loosen maker-checker
    void owner;
  });
});
