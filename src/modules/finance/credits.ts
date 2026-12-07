import type { Tx } from "@/lib/db";
import { type Kyat, ZERO } from "@/lib/money";
import { yangonDate } from "@/lib/dates";
import { DomainError } from "@/modules/common/errors";
import { nextNumber } from "@/modules/common/sequence";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { postJournal } from "@/modules/accounting/posting";
import { SYS } from "@/modules/accounting/accounts";
import { getAssessmentBalance, getStudentCredit, lockAssessment, lockStudent } from "./balances";

/** Use a student's credit/advance against a fee assessment: Dr Student Advances / Cr AR. */
export async function applyCredit(tx: Tx, actor: Actor, studentId: string, assessmentId: string, amount: Kyat) {
  requirePermission(actor, "credit.apply");
  if (amount <= ZERO) throw new DomainError("BAD_AMOUNT", "Amount must be positive");
  await lockStudent(tx, studentId);
  await lockAssessment(tx, assessmentId);
  const asmt = await tx.studentFeeAssessment.findUniqueOrThrow({ where: { id: assessmentId }, include: { enrollment: true } });
  if (asmt.enrollment.studentId !== studentId) throw new DomainError("BAD_ALLOCATION", "Assessment does not belong to student");
  const credit = await getStudentCredit(tx, studentId);
  if (credit < amount) throw new DomainError("INSUFFICIENT_CREDIT", `Student credit is only ${credit}`);
  const bal = await getAssessmentBalance(tx, assessmentId);
  if (bal.outstanding < amount) throw new DomainError("OVER_ALLOCATION", `Outstanding fee is only ${bal.outstanding}`);
  const app = await tx.creditApplication.create({
    data: { studentId, assessmentId, amount, appliedBy: actor.userId, },
  });
  const j = await postJournal(tx, actor, {
    entryDate: yangonDate(new Date()),
    description: "Apply student credit to fees",
    sourceType: "credit_application",
    sourceId: app.id,
    lines: [
      { systemKey: SYS.STUDENT_ADVANCES, debit: amount, studentId },
      { systemKey: SYS.AR_STUDENTS, credit: amount, studentId },
    ],
  });
  await tx.creditApplication.update({ where: { id: app.id }, data: { journalEntryId: j.id } });
  await audit(tx, actor, "credit.apply", "CreditApplication", app.id, { after: { amount, assessmentId } });
  return app;
}

export interface RefundRequest {
  studentId: string;
  source: "STUDENT_CREDIT" | "ALLOCATED_FEE";
  amount: Kyat;
  financialAccountId: string;
  reason: string;
  assessmentId?: string;
  paymentId?: string;
}

/**
 * Refunds never guess policy (spec §29): the amount is decided by a person and previewed before approval.
 * STUDENT_CREDIT refunds unapplied money. ALLOCATED_FEE refunds fees already paid and is only allowed once an
 * approved fee reduction has made the assessment overpaid by at least the refund amount.
 */
export async function requestRefund(tx: Tx, actor: Actor, req: RefundRequest) {
  requirePermission(actor, "refund.request");
  if (req.amount <= ZERO) throw new DomainError("BAD_AMOUNT", "Amount must be positive");
  if (!req.reason?.trim()) throw new DomainError("REASON_REQUIRED", "Refund needs a reason");
  if (req.source === "ALLOCATED_FEE" && !req.assessmentId) throw new DomainError("ASSESSMENT_REQUIRED", "Fee refund needs the assessment");
  await previewRefund(tx, req);
  const refundNo = await nextNumber(tx, `refund:${new Date().getUTCFullYear()}`, `RF${new Date().getUTCFullYear()}-`);
  const r = await tx.refund.create({ data: { ...req, refundNo, requestedBy: actor.userId } });
  await audit(tx, actor, "refund.request", "Refund", r.id, { after: r });
  return r;
}

/** Shows the effect of a refund before anything is posted. Throws if the refund is not allowed. */
export async function previewRefund(tx: Tx, req: RefundRequest) {
  if (req.source === "STUDENT_CREDIT") {
    const credit = await getStudentCredit(tx, req.studentId);
    if (credit < req.amount) throw new DomainError("INSUFFICIENT_CREDIT", `Student credit is only ${credit}`);
    return { creditBefore: credit, creditAfter: credit - req.amount, journal: "Dr Student Advances / Cr Cash-Bank" };
  }
  const bal = await getAssessmentBalance(tx, req.assessmentId!);
  if (-bal.outstanding < req.amount)
    throw new DomainError("REFUND_EXCEEDS_OVERPAYMENT", "Approve a fee adjustment first; fee refunds cannot exceed the overpaid amount", {
      outstanding: bal.outstanding.toString(),
    });
  return { outstandingBefore: bal.outstanding, outstandingAfter: bal.outstanding + req.amount, journal: "Dr Accounts Receivable / Cr Cash-Bank" };
}

/** Approve and pay out in one step (maker-checker). */
export async function approveRefund(tx: Tx, actor: Actor, refundId: string) {
  requirePermission(actor, "refund.approve");
  const r = await tx.refund.findUniqueOrThrow({ where: { id: refundId } });
  if (r.status !== "PENDING") throw new DomainError("NOT_PENDING", "Refund is not pending");
  if (r.requestedBy === actor.userId) throw new DomainError("MAKER_CHECKER", "You cannot approve your own refund");
  await lockStudent(tx, r.studentId);
  if (r.assessmentId) await lockAssessment(tx, r.assessmentId);
  await previewRefund(tx, { ...r, source: r.source, assessmentId: r.assessmentId ?? undefined, paymentId: r.paymentId ?? undefined });
  const fa = await tx.financialAccount.findUniqueOrThrow({ where: { id: r.financialAccountId } });
  const j = await postJournal(tx, actor, {
    entryDate: yangonDate(new Date()),
    description: `Refund ${r.refundNo}: ${r.reason}`,
    sourceType: "refund",
    sourceId: r.id,
    lines: [
      { systemKey: r.source === "STUDENT_CREDIT" ? SYS.STUDENT_ADVANCES : SYS.AR_STUDENTS, debit: r.amount, studentId: r.studentId },
      { accountId: fa.glAccountId, credit: r.amount },
    ],
  });
  const now = new Date();
  const updated = await tx.refund.update({
    where: { id: r.id },
    data: { status: "PAID", approvedBy: actor.userId, approvedAt: now, paidAt: now, journalEntryId: j.id },
  });
  if (r.paymentId) {
    const p = await tx.payment.findUniqueOrThrow({ where: { id: r.paymentId }, include: { refunds: { where: { status: "PAID" } } } });
    const refunded = p.refunds.reduce((s, x) => s + x.amount, ZERO);
    await tx.payment.update({ where: { id: p.id }, data: { status: refunded >= p.totalAmount ? "REFUNDED" : "PARTIALLY_REFUNDED" } });
  }
  await audit(tx, actor, "refund.approve", "Refund", r.id, { after: { status: "PAID", journal: j.entryNo } });
  return updated;
}
