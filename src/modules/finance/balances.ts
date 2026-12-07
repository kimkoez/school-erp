import type { Tx } from "@/lib/db";
import { type Kyat, ZERO, sum } from "@/lib/money";

/** Payment statuses whose allocations count as money received. */
export const LIVE_PAYMENT_STATUSES = ["CONFIRMED", "PARTIALLY_REFUNDED", "REFUNDED"] as const;
const BASE_FEE_CATEGORIES = new Set(["TUITION", "BOARDING_PACKAGE"]);

export interface AssessmentBalance {
  assessmentId: string;
  baseFee: Kyat; // annual tuition / boarding package
  extraFees: Kyat; // books, uniform, bus …
  discounts: Kyat; // approved reductions, as a positive number
  increases: Kyat; // approved fee increases
  netFee: Kyat; // baseFee + extraFees − discounts + increases
  paidAllocated: Kyat; // confirmed payment allocations
  creditApplied: Kyat; // student credit moved onto this assessment
  feeRefunds: Kyat; // money already applied to fees that was refunded
  netPaid: Kyat; // paidAllocated + creditApplied − feeRefunds
  outstanding: Kyat; // netFee − netPaid (negative = fees overpaid)
}

/**
 * THE financial calculation engine for one assessment. Dashboard, profile, receipts and reports all
 * derive from this (or from the SQL twin in reports, which is tested to agree with it).
 */
export async function getAssessmentBalance(tx: Tx, assessmentId: string): Promise<AssessmentBalance> {
  // Sequential on purpose: one transaction = one connection; parallel queries on it are not supported by pg.
  const lines = await tx.feeAssessmentLine.findMany({ where: { assessmentId }, include: { feeCategory: { select: { code: true } } } });
  const adjustments = await tx.feeAdjustment.findMany({ where: { assessmentId, status: "APPROVED" }, select: { amount: true } });
  const allocations = await tx.paymentAllocation.findMany({
    where: { assessmentId, payment: { status: { in: [...LIVE_PAYMENT_STATUSES] } } },
    select: { amount: true },
  });
  const credits = await tx.creditApplication.findMany({ where: { assessmentId }, select: { amount: true } });
  const refunds = await tx.refund.findMany({ where: { assessmentId, source: "ALLOCATED_FEE", status: "PAID" }, select: { amount: true } });
  const baseFee = sum(lines.filter((l) => BASE_FEE_CATEGORIES.has(l.feeCategory.code)).map((l) => l.amount));
  const extraFees = sum(lines.filter((l) => !BASE_FEE_CATEGORIES.has(l.feeCategory.code)).map((l) => l.amount));
  const discounts = -sum(adjustments.filter((a) => a.amount < ZERO).map((a) => a.amount));
  const increases = sum(adjustments.filter((a) => a.amount > ZERO).map((a) => a.amount));
  const netFee = baseFee + extraFees - discounts + increases;
  const paidAllocated = sum(allocations.map((a) => a.amount));
  const creditApplied = sum(credits.map((c) => c.amount));
  const feeRefunds = sum(refunds.map((r) => r.amount));
  const netPaid = paidAllocated + creditApplied - feeRefunds;
  return { assessmentId, baseFee, extraFees, discounts, increases, netFee, paidAllocated, creditApplied, feeRefunds, netPaid, outstanding: netFee - netPaid };
}

/** Unapplied student credit (advances + overpayments) = advance allocations − applications − credit refunds. */
export async function getStudentCredit(tx: Tx, studentId: string): Promise<Kyat> {
  const adv = await tx.paymentAllocation.findMany({
    where: { studentId, assessmentId: null, payment: { status: { in: [...LIVE_PAYMENT_STATUSES] } } },
    select: { amount: true },
  });
  const applied = await tx.creditApplication.findMany({ where: { studentId }, select: { amount: true } });
  const refunded = await tx.refund.findMany({ where: { studentId, source: "STUDENT_CREDIT", status: "PAID" }, select: { amount: true } });
  return sum(adv.map((a) => a.amount)) - sum(applied.map((a) => a.amount)) - sum(refunded.map((r) => r.amount));
}

/** Lock an assessment row for the rest of the transaction (serialises concurrent allocations). */
export async function lockAssessment(tx: Tx, assessmentId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM student_fee_assessments WHERE id = ${assessmentId} FOR UPDATE`;
}

/** Lock a student row (serialises credit usage). */
export async function lockStudent(tx: Tx, studentId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM students WHERE id = ${studentId} FOR UPDATE`;
}
