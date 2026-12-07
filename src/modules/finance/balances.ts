import type { Db, Tx } from "@/lib/db";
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
  openingPaid: Kyat; // paid before go-live, migrated as an opening balance (never cash income)
  netPaid: Kyat; // paidAllocated + creditApplied + openingPaid − feeRefunds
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
  const opening = await tx.openingBalance.findUnique({ where: { assessmentId }, select: { paidBefore: true } });
  const baseFee = sum(lines.filter((l) => BASE_FEE_CATEGORIES.has(l.feeCategory.code)).map((l) => l.amount));
  const extraFees = sum(lines.filter((l) => !BASE_FEE_CATEGORIES.has(l.feeCategory.code)).map((l) => l.amount));
  const discounts = -sum(adjustments.filter((a) => a.amount < ZERO).map((a) => a.amount));
  const increases = sum(adjustments.filter((a) => a.amount > ZERO).map((a) => a.amount));
  const netFee = baseFee + extraFees - discounts + increases;
  const paidAllocated = sum(allocations.map((a) => a.amount));
  const creditApplied = sum(credits.map((c) => c.amount));
  const feeRefunds = sum(refunds.map((r) => r.amount));
  const openingPaid = opening?.paidBefore ?? ZERO;
  const netPaid = paidAllocated + creditApplied + openingPaid - feeRefunds;
  return { assessmentId, baseFee, extraFees, discounts, increases, netFee, paidAllocated, creditApplied, feeRefunds, openingPaid, netPaid, outstanding: netFee - netPaid };
}

/** Unapplied student credit = advance allocations + opening (pre-go-live) credit − applications − credit refunds. */
export async function getStudentCredit(tx: Tx, studentId: string): Promise<Kyat> {
  const adv = await tx.paymentAllocation.findMany({
    where: { studentId, assessmentId: null, payment: { status: { in: [...LIVE_PAYMENT_STATUSES] } } },
    select: { amount: true },
  });
  const applied = await tx.creditApplication.findMany({ where: { studentId }, select: { amount: true } });
  const refunded = await tx.refund.findMany({ where: { studentId, source: "STUDENT_CREDIT", status: "PAID" }, select: { amount: true } });
  const opening = await tx.openingBalance.findMany({ where: { studentId }, select: { creditBefore: true } });
  return sum(adv.map((a) => a.amount)) + sum(opening.map((o) => o.creditBefore)) - sum(applied.map((a) => a.amount)) - sum(refunded.map((r) => r.amount));
}

/** Lock an assessment row for the rest of the transaction (serialises concurrent allocations). */
export async function lockAssessment(tx: Tx, assessmentId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM student_fee_assessments WHERE id = ${assessmentId} FOR UPDATE`;
}

/** Lock a student row (serialises credit usage). */
export async function lockStudent(tx: Tx, studentId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM students WHERE id = ${studentId} FOR UPDATE`;
}

export interface BulkBalanceRow {
  assessmentId: string;
  netFee: Kyat;
  netPaid: Kyat;
  outstanding: Kyat;
  discounts: Kyat;
}

/**
 * SQL twin of getAssessmentBalance for lists, dashboards and reports (one query instead of five per student).
 * Same definitions; tests/integration/balances-bulk.test.ts asserts both agree on every assessment.
 * Pass `null` to compute for all POSTED assessments.
 */
export async function getAssessmentBalancesBulk(tx: Tx | Db, assessmentIds: string[] | null): Promise<Map<string, BulkBalanceRow>> {
  const rows = await tx.$queryRaw<{ id: string; fee: bigint; disc: bigint; inc: bigint; alloc: bigint; credit: bigint; refund: bigint; opening: bigint }[]>`
    SELECT a.id,
      COALESCE((SELECT SUM(l.amount) FROM fee_assessment_lines l WHERE l."assessmentId" = a.id), 0)::bigint AS fee,
      COALESCE((SELECT -SUM(x.amount) FROM fee_adjustments x WHERE x."assessmentId" = a.id AND x.status = 'APPROVED' AND x.amount < 0), 0)::bigint AS disc,
      COALESCE((SELECT SUM(x.amount) FROM fee_adjustments x WHERE x."assessmentId" = a.id AND x.status = 'APPROVED' AND x.amount > 0), 0)::bigint AS inc,
      COALESCE((SELECT SUM(pa.amount) FROM payment_allocations pa JOIN payments p ON p.id = pa."paymentId"
                WHERE pa."assessmentId" = a.id AND p.status IN ('CONFIRMED','PARTIALLY_REFUNDED','REFUNDED')), 0)::bigint AS alloc,
      COALESCE((SELECT SUM(c.amount) FROM credit_applications c WHERE c."assessmentId" = a.id), 0)::bigint AS credit,
      COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r."assessmentId" = a.id AND r.source = 'ALLOCATED_FEE' AND r.status = 'PAID'), 0)::bigint AS refund,
      COALESCE((SELECT o."paidBefore" FROM opening_balances o WHERE o."assessmentId" = a.id), 0)::bigint AS opening
    FROM student_fee_assessments a
    WHERE a.status = 'POSTED' AND (${assessmentIds === null} OR a.id = ANY(${assessmentIds ?? []}::text[]))`;
  const out = new Map<string, BulkBalanceRow>();
  for (const r of rows) {
    const netFee = r.fee - r.disc + r.inc;
    const netPaid = r.alloc + r.credit + r.opening - r.refund;
    out.set(r.id, { assessmentId: r.id, netFee, netPaid, outstanding: netFee - netPaid, discounts: r.disc });
  }
  return out;
}
