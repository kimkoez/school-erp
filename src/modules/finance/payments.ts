import { z } from "zod";
import type { Tx } from "@/lib/db";
import { type Kyat, ZERO, sum } from "@/lib/money";
import { yangonDate } from "@/lib/dates";
import { DomainError } from "@/modules/common/errors";
import { nextNumber } from "@/modules/common/sequence";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { postJournal, reverseJournal } from "@/modules/accounting/posting";
import { SYS } from "@/modules/accounting/accounts";
import { getSetting } from "@/modules/setup/settings";
import { getAssessmentBalance, getStudentCredit, lockAssessment, LIVE_PAYMENT_STATUSES } from "./balances";

const amount = z.union([z.bigint(), z.number().int(), z.string().regex(/^\d+$/)]).transform((v) => BigInt(v)).refine((v) => v > ZERO, "must be positive");

export const PaymentInput = z.object({
  idempotencyKey: z.string().min(8).max(100),
  guardianId: z.string().optional(),
  transactionDate: z.coerce.date(),
  note: z.string().max(1000).optional(),
  submit: z.boolean().default(true),
  tenders: z
    .array(
      z.object({
        paymentMethodId: z.string(),
        financialAccountId: z.string(),
        amount,
        transactionRef: z.string().trim().max(100).optional(),
        slipNo: z.string().trim().max(100).optional(),
      }),
    )
    .min(1),
  allocations: z
    .array(
      z.object({
        studentId: z.string(),
        assessmentId: z.string().nullable(), // null = student credit / advance
        amount,
      }),
    )
    .min(1),
});
export type PaymentInput = z.input<typeof PaymentInput>;

/** Normalise a provider transaction id: keep leading zeros, drop spaces, upper-case. Stored as text. */
export function normalizeRef(ref: string | undefined | null): string | null {
  if (!ref) return null;
  const n = ref.replace(/[၀-၉]/g, (d) => String("၀၁၂၃၄၅၆၇၈၉".indexOf(d))).replace(/\s+/g, "").toUpperCase();
  return n.length ? n : null;
}

export interface DuplicateCheck {
  exact: { paymentId: string; paymentNo: string; transactionRef: string }[];
  similar: { paymentId: string; paymentNo: string; amount: string; transactionDate: Date }[];
}

/**
 * School-wide duplicate check (spec §17). `exact` = same reference already on a live payment → blocked.
 * `similar` = same account, same amount, same day → warning only, never treated as fraud on its own.
 */
export async function checkDuplicates(
  tx: Tx,
  tenders: { paymentMethodId: string; financialAccountId: string; amount: Kyat; transactionRef?: string | null }[],
  transactionDate: Date,
  excludePaymentId?: string,
): Promise<DuplicateCheck> {
  const result: DuplicateCheck = { exact: [], similar: [] };
  for (const t of tenders) {
    const ref = normalizeRef(t.transactionRef);
    if (ref) {
      const hits = await tx.paymentTender.findMany({
        where: {
          transactionRef: ref,
          refActive: true,
          OR: [{ financialAccountId: t.financialAccountId }, { paymentMethodId: t.paymentMethodId }],
          ...(excludePaymentId ? { paymentId: { not: excludePaymentId } } : {}),
        },
        include: { payment: { select: { id: true, paymentNo: true } } },
      });
      for (const h of hits) result.exact.push({ paymentId: h.payment.id, paymentNo: h.payment.paymentNo, transactionRef: ref });
    }
    const day = yangonDate(transactionDate);
    const next = new Date(day.getTime() + 86400000);
    const similar = await tx.paymentTender.findMany({
      where: {
        financialAccountId: t.financialAccountId,
        amount: t.amount,
        refActive: true,
        payment: {
          transactionDate: { gte: new Date(day.getTime() - 6.5 * 3600000), lt: new Date(next.getTime() - 6.5 * 3600000) },
          ...(excludePaymentId ? { id: { not: excludePaymentId } } : {}),
        },
      },
      include: { payment: { select: { id: true, paymentNo: true, transactionDate: true } } },
    });
    for (const s of similar)
      result.similar.push({ paymentId: s.payment.id, paymentNo: s.payment.paymentNo, amount: s.amount.toString(), transactionDate: s.payment.transactionDate });
  }
  return result;
}

/**
 * Record a payment (not yet money in the books). Idempotent on idempotencyKey: a double-click or retry returns the
 * same payment instead of creating a second one.
 */
export async function createPayment(tx: Tx, actor: Actor, raw: PaymentInput) {
  requirePermission(actor, "payment.create");
  const input = PaymentInput.parse(raw);

  const existing = await tx.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return { payment: existing, duplicates: { exact: [], similar: [] } as DuplicateCheck, replayed: true };

  const total = sum(input.tenders.map((t) => t.amount));
  if (sum(input.allocations.map((a) => a.amount)) !== total)
    throw new DomainError("ALLOCATION_MISMATCH", "Allocations must add up exactly to the amount received");

  const methods = await tx.paymentMethod.findMany({ where: { id: { in: input.tenders.map((t) => t.paymentMethodId) } } });
  for (const t of input.tenders) {
    const m = methods.find((x) => x.id === t.paymentMethodId);
    if (!m || !m.isActive) throw new DomainError("BAD_METHOD", "Unknown or inactive payment method");
    if (m.requiresReference && !normalizeRef(t.transactionRef))
      throw new DomainError("REFERENCE_REQUIRED", `${m.nameEn} payments need a transaction reference`);
  }
  for (const a of input.allocations) {
    if (!a.assessmentId) continue;
    const asmt = await tx.studentFeeAssessment.findUnique({ where: { id: a.assessmentId }, include: { enrollment: true } });
    if (!asmt || asmt.enrollment.studentId !== a.studentId) throw new DomainError("BAD_ALLOCATION", "Assessment does not belong to student");
    if (asmt.status !== "POSTED") throw new DomainError("BAD_ALLOCATION", "Assessment is not posted");
  }

  const dup = await checkDuplicates(tx, input.tenders, input.transactionDate);
  if (dup.exact.length) throw new DomainError("DUPLICATE_REFERENCE", "This transaction reference is already recorded", dup);

  const year = yangonDate(input.transactionDate).getUTCFullYear();
  const school = await tx.school.findFirst();
  const paymentNo = await nextNumber(tx, `payment:${year}`, `${school?.paymentPrefix ?? "PM"}${year}-`);
  const payment = await tx.payment.create({
    data: {
      paymentNo,
      idempotencyKey: input.idempotencyKey,
      guardianId: input.guardianId,
      status: input.submit ? "PENDING_VERIFICATION" : "DRAFT",
      totalAmount: total,
      transactionDate: input.transactionDate,
      enteredBy: actor.userId,
      submittedAt: input.submit ? new Date() : null,
      note: input.note,
      tenders: {
        create: input.tenders.map((t) => ({
          paymentMethodId: t.paymentMethodId,
          financialAccountId: t.financialAccountId,
          amount: t.amount,
          transactionRef: normalizeRef(t.transactionRef),
          slipNo: t.slipNo,
        })),
      },
      allocations: { create: input.allocations.map((a) => ({ studentId: a.studentId, assessmentId: a.assessmentId, amount: a.amount })) },
    },
  });
  await audit(tx, actor, "payment.create", "Payment", payment.id, { after: { paymentNo, total, status: payment.status } });
  return { payment, duplicates: dup, replayed: false };
}

async function lockPayment(tx: Tx, paymentId: string) {
  await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId} FOR UPDATE`;
  return tx.payment.findUniqueOrThrow({
    where: { id: paymentId },
    include: { tenders: { include: { financialAccount: true, paymentMethod: true } }, allocations: true },
  });
}

/** Maker-checker rule for payments: may this actor confirm a payment they entered themselves? */
export async function maySelfConfirm(tx: Tx, tenderMethodKinds: string[]): Promise<boolean> {
  if (!(await getSetting(tx, "payments.requireSeparateConfirmer"))) return true;
  const mode = await getSetting(tx, "payments.selfConfirm");
  if (mode === "ALL") return true;
  return mode === "CASH_ONLY" && tenderMethodKinds.length > 0 && tenderMethodKinds.every((k) => k === "CASH");
}

/**
 * Verify + confirm: allocation, student ledger, GL journal and receipt happen in ONE database transaction
 * (the caller's tx). If any step fails nothing is written (spec §12).
 */
export async function confirmPayment(tx: Tx, actor: Actor, paymentId: string, opts: { verificationNote?: string } = {}) {
  requirePermission(actor, "payment.confirm");
  const p = await lockPayment(tx, paymentId);
  if (p.status !== "PENDING_VERIFICATION") throw new DomainError("NOT_PENDING", `Payment is ${p.status}, not pending verification`);
  if (p.enteredBy === actor.userId && !(await maySelfConfirm(tx, p.tenders.map((t) => t.paymentMethod.kind))))
    throw new DomainError("MAKER_CHECKER", "The person who entered a payment cannot confirm it");

  const dup = await checkDuplicates(tx, p.tenders, p.transactionDate, p.id);
  if (dup.exact.length) throw new DomainError("DUPLICATE_REFERENCE", "This transaction reference is already recorded", dup);

  // Re-validate allocations against current balances under row locks (concurrency-safe).
  const assessmentIds = [...new Set(p.allocations.map((a) => a.assessmentId).filter((x): x is string => !!x))].sort();
  for (const id of assessmentIds) await lockAssessment(tx, id);
  for (const id of assessmentIds) {
    const bal = await getAssessmentBalance(tx, id);
    const incoming = sum(p.allocations.filter((a) => a.assessmentId === id).map((a) => a.amount));
    if (incoming > bal.outstanding)
      throw new DomainError("OVER_ALLOCATION", `Allocation exceeds outstanding fee (${bal.outstanding}); put the excess on student credit`, {
        assessmentId: id,
        outstanding: bal.outstanding.toString(),
      });
  }

  const postingDate = yangonDate(p.transactionDate);
  const journal = await postJournal(tx, actor, {
    entryDate: postingDate,
    description: `Payment ${p.paymentNo}`,
    sourceType: "payment",
    sourceId: p.id,
    lines: [
      ...p.tenders.map((t) => ({ accountId: t.financialAccount.glAccountId, debit: t.amount, memo: t.transactionRef ?? undefined })),
      ...p.allocations.map((a) => ({
        systemKey: a.assessmentId ? SYS.AR_STUDENTS : SYS.STUDENT_ADVANCES,
        credit: a.amount,
        studentId: a.studentId,
      })),
    ],
  });

  const confirmed = await tx.payment.update({
    where: { id: p.id },
    data: { status: "CONFIRMED", confirmedBy: actor.userId, confirmedAt: new Date(), postingDate, journalEntryId: journal.id },
  });
  const receipt = await createReceipt(tx, actor, p.id);
  await audit(tx, actor, "payment.confirm", "Payment", p.id, {
    before: { status: p.status },
    after: { status: "CONFIRMED", journal: journal.entryNo, receipt: receipt.receiptNo },
    reason: opts.verificationNote,
  });
  return { payment: confirmed, journal, receipt };
}

export async function rejectPayment(tx: Tx, actor: Actor, paymentId: string, reason: string) {
  requirePermission(actor, "payment.reject");
  if (!reason?.trim()) throw new DomainError("REASON_REQUIRED", "Rejection needs a reason");
  const p = await lockPayment(tx, paymentId);
  if (!["PENDING_VERIFICATION", "DRAFT"].includes(p.status)) throw new DomainError("NOT_PENDING", "Only pending payments can be rejected");
  await tx.paymentTender.updateMany({ where: { paymentId }, data: { refActive: false } });
  const r = await tx.payment.update({ where: { id: paymentId }, data: { status: "REJECTED", rejectReason: reason } });
  await audit(tx, actor, "payment.reject", "Payment", paymentId, { before: { status: p.status }, after: { status: "REJECTED" }, reason });
  return r;
}

/**
 * Reverse a wrongly-recorded confirmed payment. The original payment, journal and receipt stay on record;
 * a mirror journal is posted and the slip reference is released so the correct entry can be made.
 */
export async function reversePayment(tx: Tx, actor: Actor, paymentId: string, reason: string) {
  requirePermission(actor, "payment.reverse");
  if (!reason?.trim()) throw new DomainError("REASON_REQUIRED", "Reversal needs a reason");
  const p = await lockPayment(tx, paymentId);
  if (p.status !== "CONFIRMED") throw new DomainError("NOT_REVERSIBLE", `Only confirmed payments without refunds can be reversed (status ${p.status})`);
  if (!p.journalEntryId) throw new DomainError("NOT_REVERSIBLE", "Payment has no journal");
  // Money already moved on to credit applications cannot silently disappear.
  for (const a of p.allocations.filter((x) => !x.assessmentId)) {
    const credit = await getStudentCredit(tx, a.studentId);
    if (credit < a.amount) throw new DomainError("CREDIT_ALREADY_USED", "Student credit from this payment was already applied or refunded");
  }
  const rev = await reverseJournal(tx, actor, p.journalEntryId, yangonDate(new Date()), `Reversal of ${p.paymentNo}: ${reason}`, "payment_reversal", p.id);
  await tx.paymentTender.updateMany({ where: { paymentId }, data: { refActive: false } });
  const r = await tx.payment.update({
    where: { id: paymentId },
    data: { status: "REVERSED", reversalJournalId: rev.id, reversedBy: actor.userId, reversedAt: new Date() },
  });
  await audit(tx, actor, "payment.reverse", "Payment", paymentId, { before: { status: p.status }, after: { status: "REVERSED", journal: rev.entryNo }, reason });
  return r;
}

/** Called inside confirmPayment: freezes balances at confirmation time into the receipt snapshot. */
async function createReceipt(tx: Tx, actor: Actor, paymentId: string) {
  const p = await tx.payment.findUniqueOrThrow({
    where: { id: paymentId },
    include: {
      tenders: { include: { paymentMethod: true } },
      allocations: { include: { student: true, assessment: { include: { enrollment: { include: { grade: true, academicYear: true } } } } } },
    },
  });
  const lines = [];
  for (const a of p.allocations) {
    if (a.assessment) {
      const bal = await getAssessmentBalance(tx, a.assessment.id);
      lines.push({
        studentId: a.studentId,
        studentNo: a.student.studentNo,
        studentName: a.student.nameMy,
        studentNameEn: a.student.nameEn,
        grade: a.assessment.enrollment.grade.code,
        academicYear: a.assessment.enrollment.academicYear.code,
        studentType: a.assessment.enrollment.studentType,
        netAnnualFee: bal.netFee.toString(),
        previouslyPaid: (bal.netPaid - a.amount).toString(),
        thisPayment: a.amount.toString(),
        balanceAfter: bal.outstanding.toString(),
      });
    } else {
      lines.push({
        studentId: a.studentId,
        studentNo: a.student.studentNo,
        studentName: a.student.nameMy,
        studentNameEn: a.student.nameEn,
        kind: "ADVANCE",
        thisPayment: a.amount.toString(),
        creditAfter: (await getStudentCredit(tx, a.studentId)).toString(),
      });
    }
  }
  const year = yangonDate(p.transactionDate).getUTCFullYear();
  const school = await tx.school.findFirst();
  const receiptNo = await nextNumber(tx, `receipt:${year}`, `${school?.receiptPrefix ?? "RC"}${year}-`);
  return tx.receipt.create({
    data: {
      receiptNo,
      paymentId,
      issuedBy: actor.userId,
      snapshot: {
        paymentNo: p.paymentNo,
        receivedAt: p.transactionDate.toISOString(),
        total: p.totalAmount.toString(),
        tenders: p.tenders.map((t) => ({ method: t.paymentMethod.code, amount: t.amount.toString(), ref: t.transactionRef })),
        lines,
        receivedBy: p.enteredBy,
        confirmedBy: actor.userId,
      },
    },
  });
}

/** Reprint: returns the frozen snapshot and bumps printCount. Never creates a payment (spec §19). */
export async function reprintReceipt(tx: Tx, actor: Actor, receiptId: string) {
  requirePermission(actor, "receipt.issue");
  const r = await tx.receipt.update({ where: { id: receiptId }, data: { printCount: { increment: 1 } } });
  await audit(tx, actor, "receipt.reprint", "Receipt", receiptId, { after: { printCount: r.printCount } });
  return r;
}

export { LIVE_PAYMENT_STATUSES };
