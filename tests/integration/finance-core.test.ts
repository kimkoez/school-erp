import { describe, it, expect, beforeEach } from "vitest";
import { db, buildWorld, enrollStudent, cashier, cashier2, manager, manager2, owner, auditor, k, type World } from "../helpers";
import { assessEnrollment, requestAdjustment, approveAdjustment } from "@/modules/finance/fees";
import { createPayment, confirmPayment, rejectPayment, reversePayment, reprintReceipt, type PaymentInput } from "@/modules/finance/payments";
import { getAssessmentBalance, getStudentCredit } from "@/modules/finance/balances";
import { applyCredit, requestRefund, approveRefund } from "@/modules/finance/credits";
import { GRADES, SPEC_ANNUAL_FEES, createSpecFeeSchedule } from "@/modules/setup/base-data";
import { activateFeeVersion } from "@/modules/finance/fees";
import { SYS } from "@/modules/accounting/accounts";

let w: World;
let key = 0;
const idem = () => `idem-${Date.now()}-${++key}`;

async function assess(grade: string, type: "DAY" | "BOARDING") {
  const { student, enrollment } = await enrollStudent(w, grade, type);
  const a = await db.$transaction((tx) => assessEnrollment(tx, manager, enrollment.id, { postingDate: new Date("2026-06-01") }));
  return { student, enrollment, assessment: a };
}

function pay(studentId: string, assessmentId: string | null, amount: number, over: Partial<PaymentInput> = {}): PaymentInput {
  return {
    idempotencyKey: idem(),
    transactionDate: new Date("2026-07-10T10:00:00+06:30"),
    tenders: [{ paymentMethodId: w.methods.get("CASH")!, financialAccountId: w.cash.id, amount }],
    allocations: [{ studentId, assessmentId, amount }],
    ...over,
  };
}

async function payAndConfirm(input: PaymentInput) {
  const { payment } = await db.$transaction((tx) => createPayment(tx, cashier, input));
  return db.$transaction((tx) => confirmPayment(tx, manager, payment.id));
}

/** GL account balance (debit − credit), optionally for one student dimension. */
async function glBalance(where: { systemKey?: string; accountId?: string; studentId?: string }) {
  const acct = where.accountId ?? (await db.chartOfAccount.findUniqueOrThrow({ where: { systemKey: where.systemKey! } })).id;
  const r = await db.journalLine.aggregate({
    where: { accountId: acct, ...(where.studentId ? { studentId: where.studentId } : {}) },
    _sum: { debit: true, credit: true },
  });
  return (r._sum.debit ?? 0n) - (r._sum.credit ?? 0n);
}

beforeEach(async () => {
  w = await buildWorld();
});

describe("fee schedule (spec §8, tests 1, 2, 17)", () => {
  it("assesses every grade KG–G12, day and boarding, at the spec rate", async () => {
    for (const g of GRADES) {
      for (const t of ["DAY", "BOARDING"] as const) {
        const { assessment } = await assess(g, t);
        const bal = await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id));
        expect(bal.netFee).toBe(BigInt(t === "DAY" ? SPEC_ANNUAL_FEES[g].day : SPEC_ANNUAL_FEES[g].boarding));
      }
    }
  });

  it("G10 boarding is 5,000,000 — day tuition is NOT added on top", async () => {
    const { assessment } = await assess("G10", "BOARDING");
    expect(assessment.total).toBe(k(5_000_000));
    expect(assessment.lines).toHaveLength(1);
  });

  it("refuses a second annual assessment for the same enrollment", async () => {
    const { enrollment } = await assess("G1", "DAY");
    await expect(db.$transaction((tx) => assessEnrollment(tx, manager, enrollment.id))).rejects.toThrow(/already/);
  });

  it("a new fee version does not change existing assessments", async () => {
    const { assessment } = await assess("G5", "DAY");
    const v2 = await createSpecFeeSchedule(db, w.yearId, "u-manager", new Date("2026-09-01"));
    await db.feeScheduleRate.updateMany({ where: { versionId: v2.id }, data: { amount: 9_999_999n } });
    await db.$transaction((tx) => activateFeeVersion(tx, owner, v2.id));
    const bal = await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id));
    expect(bal.netFee).toBe(k(600_000));
    const { assessment: newer } = await assess("G5", "DAY");
    expect(newer.total).toBe(9_999_999n);
  });
});

describe("installments (spec §11, tests 3, 4, 5)", () => {
  it("G10 boarding: 1.5M + 0.5M + 0.8M + 0.2M leaves 2,000,000 outstanding", async () => {
    const { student, assessment } = await assess("G10", "BOARDING");
    for (const amt of [1_500_000, 500_000, 800_000, 200_000]) await payAndConfirm(pay(student.id, assessment.id, amt));
    const bal = await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id));
    expect(bal.netPaid).toBe(k(3_000_000));
    expect(bal.outstanding).toBe(k(2_000_000));
  });

  it("a pending payment does not change the balance or the ledger", async () => {
    const { student, assessment } = await assess("G3", "DAY");
    await db.$transaction((tx) => createPayment(tx, cashier, pay(student.id, assessment.id, 100_000)));
    const bal = await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id));
    expect(bal.outstanding).toBe(k(500_000));
    expect(await glBalance({ accountId: w.cash.glAccountId })).toBe(0n);
  });

  it("rejects allocating more than outstanding; excess must go to credit", async () => {
    const { student, assessment } = await assess("KG", "DAY");
    await expect(payAndConfirm(pay(student.id, assessment.id, 600_000))).rejects.toThrow(/exceeds outstanding/);
    // correct way: 500k to fees, 100k to credit
    await payAndConfirm({
      ...pay(student.id, assessment.id, 600_000),
      allocations: [
        { studentId: student.id, assessmentId: assessment.id, amount: 500_000 },
        { studentId: student.id, assessmentId: null, amount: 100_000 },
      ],
    });
    expect(await db.$transaction((tx) => getStudentCredit(tx, student.id))).toBe(k(100_000));
    expect(await glBalance({ systemKey: SYS.STUDENT_ADVANCES, studentId: student.id })).toBe(k(-100_000));
  });
});

describe("controls (tests 11, 12, 18)", () => {
  it("cashier cannot confirm; enterer cannot confirm own payment", async () => {
    const { student, assessment } = await assess("G1", "DAY");
    const { payment } = await db.$transaction((tx) => createPayment(tx, cashier, pay(student.id, assessment.id, 100_000)));
    await expect(db.$transaction((tx) => confirmPayment(tx, cashier2, payment.id))).rejects.toThrow(/permission/i);
    const { payment: p2 } = await db.$transaction((tx) => createPayment(tx, manager, pay(student.id, assessment.id, 100_000)));
    await expect(db.$transaction((tx) => confirmPayment(tx, manager, p2.id))).rejects.toThrow(/cannot confirm/);
    await db.$transaction((tx) => confirmPayment(tx, manager2, p2.id));
  });

  it("the same slip reference cannot be used twice, school-wide, even for another student", async () => {
    const a = await assess("G2", "DAY");
    const b = await assess("G4", "DAY");
    const tender = (amount: number) => [{ paymentMethodId: w.methods.get("KBZPAY")!, financialAccountId: w.kbzPay.id, amount, transactionRef: "0012345678" }];
    await payAndConfirm({ ...pay(a.student.id, a.assessment.id, 100_000), tenders: tender(100_000) });
    await expect(
      db.$transaction((tx) => createPayment(tx, cashier, { ...pay(b.student.id, b.assessment.id, 100_000), tenders: tender(100_000) })),
    ).rejects.toThrow(/already recorded/);
    // leading zeros preserved
    const t = await db.paymentTender.findFirstOrThrow({ where: { transactionRef: { not: null } } });
    expect(t.transactionRef).toBe("0012345678");
  });

  it("idempotency: a double-submit returns the same payment", async () => {
    const { student, assessment } = await assess("G6", "DAY");
    const input = pay(student.id, assessment.id, 50_000);
    const r1 = await db.$transaction((tx) => createPayment(tx, cashier, input));
    const r2 = await db.$transaction((tx) => createPayment(tx, cashier, input));
    expect(r2.payment.id).toBe(r1.payment.id);
    expect(r2.replayed).toBe(true);
    expect(await db.payment.count()).toBe(1);
  });

  it("concurrent confirmations cannot over-allocate one assessment", async () => {
    const { student, assessment } = await assess("KG", "DAY"); // 500,000
    const p1 = (await db.$transaction((tx) => createPayment(tx, cashier, pay(student.id, assessment.id, 400_000)))).payment;
    const p2 = (await db.$transaction((tx) => createPayment(tx, cashier, pay(student.id, assessment.id, 400_000)))).payment;
    const results = await Promise.allSettled([
      db.$transaction((tx) => confirmPayment(tx, manager, p1.id)),
      db.$transaction((tx) => confirmPayment(tx, manager2, p2.id)),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const bal = await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id));
    expect(bal.netPaid).toBe(k(400_000));
  });

  it("concurrent receipts never share a number", async () => {
    const students = await Promise.all([1, 2, 3, 4, 5].map(() => assess("G1", "DAY")));
    const pays = [];
    for (const s of students) pays.push((await db.$transaction((tx) => createPayment(tx, cashier, pay(s.student.id, s.assessment.id, 10_000)))).payment);
    await Promise.all(pays.map((p, i) => db.$transaction((tx) => confirmPayment(tx, i % 2 ? manager : manager2, p.id))));
    const nos = (await db.receipt.findMany()).map((r) => r.receiptNo);
    expect(new Set(nos).size).toBe(5);
  });

  it("auditor is read-only", async () => {
    const { student, assessment } = await assess("G1", "DAY");
    await expect(db.$transaction((tx) => createPayment(tx, auditor, pay(student.id, assessment.id, 1_000)))).rejects.toThrow(/permission/i);
  });
});

describe("siblings, split tenders, monthly cash (tests 13, 15, 16)", () => {
  it("one 1,000,000 transfer split 600k/400k across siblings counts once as cash", async () => {
    const a = await assess("G7", "DAY");
    const b = await assess("G3", "DAY");
    await payAndConfirm({
      idempotencyKey: idem(),
      transactionDate: new Date("2026-11-30T20:00:00+06:30"),
      tenders: [{ paymentMethodId: w.methods.get("BANK_TRANSFER")!, financialAccountId: w.kbzBank.id, amount: 1_000_000, transactionRef: "TRX-1" }],
      allocations: [
        { studentId: a.student.id, assessmentId: a.assessment.id, amount: 600_000 },
        { studentId: b.student.id, assessmentId: b.assessment.id, amount: 400_000 },
      ],
    });
    expect(await glBalance({ accountId: w.kbzBank.glAccountId })).toBe(k(1_000_000));
    // Nov 30 20:00 Yangon is Nov 30 13:30 UTC → posted in November even though confirmed later.
    const p = await db.payment.findFirstOrThrow({ include: { receipt: true } });
    expect(p.postingDate!.toISOString().slice(0, 10)).toBe("2026-11-30");
    const snap = p.receipt!.snapshot as { lines: { thisPayment: string; balanceAfter: string }[] };
    expect(snap.lines.map((l) => l.thisPayment)).toEqual(["600000", "400000"]);
    expect(snap.lines.map((l) => l.balanceAfter)).toEqual(["100000", "100000"]);
  });

  it("Yangon timezone: 00:15 on Dec 1 local is December, not November", async () => {
    const { student, assessment } = await assess("G1", "DAY");
    await payAndConfirm(pay(student.id, assessment.id, 10_000, { transactionDate: new Date("2026-12-01T00:15:00+06:30") }));
    const p = await db.payment.findFirstOrThrow();
    expect(p.postingDate!.toISOString().slice(0, 10)).toBe("2026-12-01");
  });

  it("cash + bank split tenders on one payment", async () => {
    const { student, assessment } = await assess("G9", "DAY");
    await payAndConfirm({
      ...pay(student.id, assessment.id, 300_000),
      tenders: [
        { paymentMethodId: w.methods.get("CASH")!, financialAccountId: w.cash.id, amount: 100_000 },
        { paymentMethodId: w.methods.get("BANK_TRANSFER")!, financialAccountId: w.kbzBank.id, amount: 200_000, transactionRef: "B-77" },
      ],
    });
    expect(await glBalance({ accountId: w.cash.glAccountId })).toBe(k(100_000));
    expect(await glBalance({ accountId: w.kbzBank.glAccountId })).toBe(k(200_000));
  });
});

describe("discounts, credit, refunds, reversals (tests 6–10, 25, 29)", () => {
  it("10% scholarship needs a different approver and reduces the fee", async () => {
    const { assessment } = await assess("G12", "BOARDING"); // 6,500,000
    const adj = await db.$transaction((tx) =>
      requestAdjustment(tx, cashier, { assessmentId: assessment.id, type: "SCHOLARSHIP", percentBp: 1000, reason: "Merit", effectiveDate: new Date("2026-06-01") }),
    );
    // cashier has no approve permission
    await expect(db.$transaction((tx) => approveAdjustment(tx, cashier, adj.id))).rejects.toThrow(/permission/i);
    await db.$transaction((tx) => approveAdjustment(tx, manager, adj.id));
    const bal = await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id));
    expect(bal.discounts).toBe(k(650_000));
    expect(bal.netFee).toBe(k(5_850_000));
  });

  it("pending discount does not change the balance", async () => {
    const { assessment } = await assess("G1", "DAY");
    await db.$transaction((tx) =>
      requestAdjustment(tx, cashier, { assessmentId: assessment.id, type: "DISCOUNT_FIXED", amount: 50_000n, reason: "x", effectiveDate: new Date() }),
    );
    expect((await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id))).netFee).toBe(k(500_000));
  });

  it("advance paid early is later applied to fees", async () => {
    const { student, assessment } = await assess("G8", "DAY");
    await payAndConfirm(pay(student.id, null, 200_000));
    await db.$transaction((tx) => applyCredit(tx, manager, student.id, assessment.id, 150_000n));
    expect(await db.$transaction((tx) => getStudentCredit(tx, student.id))).toBe(k(50_000));
    expect((await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id))).outstanding).toBe(k(550_000));
    await expect(db.$transaction((tx) => applyCredit(tx, manager, student.id, assessment.id, 60_000n))).rejects.toThrow(/credit is only/);
  });

  it("credit refund reduces credit and cash, not fees", async () => {
    const { student, assessment } = await assess("G1", "DAY");
    await payAndConfirm(pay(student.id, null, 80_000));
    const r = await db.$transaction((tx) =>
      requestRefund(tx, cashier, { studentId: student.id, source: "STUDENT_CREDIT", amount: 30_000n, financialAccountId: w.cash.id, reason: "parent asked" }),
    );
    await expect(db.$transaction((tx) => approveRefund(tx, manager, r.id))).resolves.toBeTruthy();
    expect(await db.$transaction((tx) => getStudentCredit(tx, student.id))).toBe(k(50_000));
    expect((await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id))).outstanding).toBe(k(500_000));
    expect(await glBalance({ accountId: w.cash.glAccountId })).toBe(k(50_000));
  });

  it("allocated-fee refund only after an approved fee reduction, and never double-counts", async () => {
    const { student, assessment } = await assess("G1", "DAY"); // 500k
    await payAndConfirm(pay(student.id, assessment.id, 500_000));
    await expect(
      db.$transaction((tx) =>
        requestRefund(tx, cashier, { studentId: student.id, source: "ALLOCATED_FEE", assessmentId: assessment.id, amount: 100_000n, financialAccountId: w.cash.id, reason: "left" }),
      ),
    ).rejects.toThrow(/fee adjustment first/);
    const adj = await db.$transaction((tx) =>
      requestAdjustment(tx, cashier, { assessmentId: assessment.id, type: "FEE_DECREASE", amount: 100_000n, reason: "left school in March", effectiveDate: new Date() }),
    );
    await db.$transaction((tx) => approveAdjustment(tx, manager, adj.id));
    expect((await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id))).outstanding).toBe(k(-100_000));
    const r = await db.$transaction((tx) =>
      requestRefund(tx, cashier, { studentId: student.id, source: "ALLOCATED_FEE", assessmentId: assessment.id, amount: 100_000n, financialAccountId: w.cash.id, reason: "left" }),
    );
    await db.$transaction((tx) => approveRefund(tx, manager, r.id));
    const bal = await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id));
    expect(bal.outstanding).toBe(0n);
    expect(bal.netPaid).toBe(k(400_000));
    expect(await glBalance({ accountId: w.cash.glAccountId })).toBe(k(400_000));
    // a second identical refund is refused (no double deduction)
    await expect(
      db.$transaction((tx) =>
        requestRefund(tx, cashier, { studentId: student.id, source: "ALLOCATED_FEE", assessmentId: assessment.id, amount: 100_000n, financialAccountId: w.cash.id, reason: "again" }),
      ),
    ).rejects.toThrow();
  });

  it("reversal keeps the original records and restores the balance; slip can be re-entered", async () => {
    const { student, assessment } = await assess("G11", "DAY");
    const tenders = [{ paymentMethodId: w.methods.get("WAVEPAY")!, financialAccountId: w.kbzPay.id, amount: 300_000, transactionRef: "W1" }];
    const { payment } = await payAndConfirm({ ...pay(student.id, assessment.id, 300_000), tenders });
    await db.$transaction((tx) => reversePayment(tx, manager, payment.id, "entered for wrong student"));
    const bal = await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id));
    expect(bal.outstanding).toBe(k(1_000_000));
    expect(await db.journalEntry.count({ where: { sourceId: payment.id } })).toBe(2);
    expect(await db.receipt.count()).toBe(1);
    expect(await glBalance({ accountId: w.kbzPay.glAccountId })).toBe(0n);
    await payAndConfirm({ ...pay(student.id, assessment.id, 300_000), tenders });
    await expect(db.$transaction((tx) => reversePayment(tx, manager, payment.id, "again"))).rejects.toThrow(/Only confirmed/);
  });

  it("rejected payment releases the slip and never touches the ledger", async () => {
    const { student, assessment } = await assess("G1", "DAY");
    const tenders = [{ paymentMethodId: w.methods.get("KBZPAY")!, financialAccountId: w.kbzPay.id, amount: 10_000, transactionRef: "R9" }];
    const { payment } = await db.$transaction((tx) => createPayment(tx, cashier, { ...pay(student.id, assessment.id, 10_000), tenders }));
    await db.$transaction((tx) => rejectPayment(tx, manager, payment.id, "amount not in bank"));
    expect(await db.journalEntry.count({ where: { sourceType: "payment" } })).toBe(0);
    await db.$transaction((tx) => createPayment(tx, cashier, { ...pay(student.id, assessment.id, 10_000), tenders }));
  });

  it("reprinting a receipt does not create a payment or change its snapshot", async () => {
    const { student, assessment } = await assess("G1", "DAY");
    const { receipt } = await payAndConfirm(pay(student.id, assessment.id, 100_000));
    await payAndConfirm(pay(student.id, assessment.id, 100_000));
    const again = await db.$transaction((tx) => reprintReceipt(tx, cashier, receipt.id));
    expect(again.printCount).toBe(1);
    expect((again.snapshot as { lines: { balanceAfter: string }[] }).lines[0].balanceAfter).toBe("400000");
    expect(await db.payment.count()).toBe(2);
  });
});

describe("ledger integrity (tests 20, 21, 22, 26)", () => {
  it("every journal balances; AR subledger = GL; cash GL = confirmed tenders", async () => {
    const studs = [await assess("G1", "DAY"), await assess("G10", "BOARDING"), await assess("G12", "DAY")];
    await payAndConfirm(pay(studs[0].student.id, studs[0].assessment.id, 250_000));
    await payAndConfirm(pay(studs[1].student.id, studs[1].assessment.id, 1_500_000));
    await payAndConfirm(pay(studs[2].student.id, null, 70_000));

    const unbalanced = await db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM (SELECT "entryId" FROM journal_lines GROUP BY "entryId" HAVING sum(debit) <> sum(credit)) x`;
    expect(Number(unbalanced[0].n)).toBe(0);

    let subledger = 0n;
    for (const s of studs) {
      const bal = await db.$transaction((tx) => getAssessmentBalance(tx, s.assessment.id));
      subledger += bal.outstanding;
      expect(await glBalance({ systemKey: SYS.AR_STUDENTS, studentId: s.student.id })).toBe(bal.outstanding);
    }
    expect(await glBalance({ systemKey: SYS.AR_STUDENTS })).toBe(subledger);
    expect(await glBalance({ accountId: w.cash.glAccountId })).toBe(k(1_820_000));
  });

  it("database rejects an unbalanced entry, edits and deletes of posted journals", async () => {
    const { student, assessment } = await assess("G1", "DAY");
    await payAndConfirm(pay(student.id, assessment.id, 1_000));
    const line = await db.journalLine.findFirstOrThrow();
    await expect(db.journalLine.update({ where: { id: line.id }, data: { debit: 5n } })).rejects.toThrow(/append-only/);
    await expect(db.journalEntry.deleteMany()).rejects.toThrow(/append-only/);
    await expect(db.auditLog.deleteMany()).rejects.toThrow(/append-only/);
    const period = await db.financialPeriod.findFirstOrThrow({ where: { code: "2026-07" } });
    await expect(
      db.$transaction(async (tx) => {
        const e = await tx.journalEntry.create({
          data: { entryNo: "X1", entryDate: new Date("2026-07-01"), periodId: period.id, description: "bad", sourceType: "manual", createdBy: "x" },
        });
        await tx.journalLine.create({ data: { entryId: e.id, accountId: line.accountId, debit: 10n } });
        await tx.journalLine.create({ data: { entryId: e.id, accountId: line.accountId, credit: 9n } });
      }),
    ).rejects.toThrow(/unbalanced/);
  });

  it("closed period refuses postings (incl. back-dated payments)", async () => {
    const { student, assessment } = await assess("G1", "DAY");
    await db.financialPeriod.update({ where: { code: "2026-07" }, data: { status: "CLOSED" } });
    await expect(payAndConfirm(pay(student.id, assessment.id, 1_000))).rejects.toThrow(/closed/);
    expect((await db.$transaction((tx) => getAssessmentBalance(tx, assessment.id))).netPaid).toBe(0n);
  });
});
