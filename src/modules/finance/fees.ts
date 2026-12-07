import type { Tx } from "@/lib/db";
import { type Kyat, ZERO, percentOf, sum } from "@/lib/money";
import { yangonDate } from "@/lib/dates";
import { DomainError } from "@/modules/common/errors";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { postJournal } from "@/modules/accounting/posting";
import { SYS } from "@/modules/accounting/accounts";
import { getAssessmentBalance, lockAssessment } from "./balances";

async function costCenterFor(tx: Tx, studentType: "DAY" | "BOARDING"): Promise<string | null> {
  const cc = await tx.costCenter.findUnique({ where: { code: studentType === "BOARDING" ? "DORMITORY" : "DAY_SCHOOL" } });
  return cc?.id ?? null;
}

/** Activate a DRAFT fee schedule version. Old versions become SUPERSEDED; existing assessments are untouched. */
export async function activateFeeVersion(tx: Tx, actor: Actor, versionId: string) {
  requirePermission(actor, "fee.schedule.approve");
  const v = await tx.feeScheduleVersion.findUniqueOrThrow({ where: { id: versionId } });
  if (v.status !== "DRAFT") throw new DomainError("FEE_VERSION_NOT_DRAFT", "Only a draft version can be activated");
  if (v.createdBy === actor.userId) throw new DomainError("MAKER_CHECKER", "The creator cannot activate their own fee version");
  await tx.feeScheduleVersion.updateMany({ where: { feeScheduleId: v.feeScheduleId, status: "ACTIVE" }, data: { status: "SUPERSEDED" } });
  await tx.feeScheduleVersion.update({ where: { id: versionId }, data: { status: "ACTIVE", approvedBy: actor.userId, approvedAt: new Date() } });
  await audit(tx, actor, "fee.version.activate", "FeeScheduleVersion", versionId);
}

export interface ExtraFeeLine {
  feeCategoryId: string;
  amount: Kyat;
  description?: string;
}

/**
 * Create and post the annual fee assessment for an enrollment.
 * Dr Accounts Receivable (student) / Cr Deferred revenue per fee category.
 * The unique(enrollmentId) constraint guarantees one annual assessment per student per year.
 */
export async function assessEnrollment(
  tx: Tx,
  actor: Actor,
  enrollmentId: string,
  opts: { extraLines?: ExtraFeeLine[]; overrideBaseAmount?: Kyat; overrideReason?: string; postingDate?: Date } = {},
) {
  requirePermission(actor, "fee.assess");
  const enr = await tx.enrollment.findUniqueOrThrow({ where: { id: enrollmentId }, include: { assessment: true } });
  if (enr.assessment) throw new DomainError("ALREADY_ASSESSED", "This enrollment already has an annual fee assessment");

  const version = await tx.feeScheduleVersion.findFirst({
    where: { status: "ACTIVE", feeSchedule: { academicYearId: enr.academicYearId } },
    orderBy: { versionNo: "desc" },
    include: { rates: { where: { gradeId: enr.gradeId, studentType: enr.studentType }, include: { feeCategory: true } } },
  });
  if (!version) throw new DomainError("NO_ACTIVE_FEE_SCHEDULE", "No active fee schedule for this academic year");
  if (version.rates.length === 0) throw new DomainError("NO_RATE", "No fee rate for this grade and student type");

  if (opts.overrideBaseAmount !== undefined && !opts.overrideReason)
    throw new DomainError("REASON_REQUIRED", "A special fee needs a reason");

  const lines = version.rates.map((r) => ({
    feeCategoryId: r.feeCategoryId,
    amount: opts.overrideBaseAmount !== undefined && version.rates.length === 1 ? opts.overrideBaseAmount : r.amount,
    description: opts.overrideBaseAmount !== undefined ? `Special fee: ${opts.overrideReason}` : undefined,
    source: opts.overrideBaseAmount !== undefined ? "CUSTOM" : "SCHEDULE",
  }));
  for (const x of opts.extraLines ?? []) {
    if (x.amount <= ZERO) throw new DomainError("BAD_AMOUNT", "Extra fee must be positive");
    lines.push({ feeCategoryId: x.feeCategoryId, amount: x.amount, description: x.description, source: "CUSTOM" });
  }

  const assessment = await tx.studentFeeAssessment.create({
    data: {
      enrollmentId,
      feeScheduleVersionId: version.id,
      status: "POSTED",
      postedAt: new Date(),
      postedBy: actor.userId,
      lines: { create: lines },
    },
    include: { lines: { include: { feeCategory: true } } },
  });

  const total = sum(assessment.lines.map((l) => l.amount));
  const cc = await costCenterFor(tx, enr.studentType);
  const journal = await postJournal(tx, actor, {
    entryDate: opts.postingDate ?? yangonDate(new Date()),
    description: `Annual fee assessment`,
    sourceType: "assessment",
    sourceId: assessment.id,
    lines: [
      { systemKey: SYS.AR_STUDENTS, debit: total, studentId: enr.studentId, costCenterId: cc },
      ...assessment.lines.map((l) => ({ accountId: l.feeCategory.assessmentAccountId, credit: l.amount, costCenterId: cc })),
    ],
  });
  await tx.studentFeeAssessment.update({ where: { id: assessment.id }, data: { journalEntryId: journal.id } });
  await audit(tx, actor, "fee.assess", "StudentFeeAssessment", assessment.id, { after: { total, enrollmentId } });
  return { ...assessment, journalEntryId: journal.id, total };
}

export interface AdjustmentRequest {
  assessmentId: string;
  type: "DISCOUNT_FIXED" | "DISCOUNT_PERCENT" | "SCHOLARSHIP" | "SIBLING_DISCOUNT" | "SPECIAL_DISCOUNT" | "FEE_INCREASE" | "FEE_DECREASE" | "STUDENT_TYPE_CHANGE";
  /** For fixed amounts: positive number. Sign is derived from type (STUDENT_TYPE_CHANGE uses signedAmount). */
  amount?: Kyat;
  percentBp?: number;
  signedAmount?: Kyat;
  scholarshipId?: string;
  reason: string;
  effectiveDate: Date;
}

/** Cashiers and accountants can request; only approvers can approve (spec §9). */
export async function requestAdjustment(tx: Tx, actor: Actor, req: AdjustmentRequest) {
  requirePermission(actor, "fee.adjustment.request");
  if (!req.reason?.trim()) throw new DomainError("REASON_REQUIRED", "Adjustment needs a reason");
  const bal = await getAssessmentBalance(tx, req.assessmentId);
  let signed: Kyat;
  switch (req.type) {
    case "DISCOUNT_PERCENT":
    case "SCHOLARSHIP":
    case "SIBLING_DISCOUNT":
      if (req.percentBp !== undefined) {
        signed = -percentOf(bal.baseFee, req.percentBp);
        break;
      }
    // fallthrough to fixed amount
    case "DISCOUNT_FIXED":
    case "SPECIAL_DISCOUNT":
    case "FEE_DECREASE":
      if (!req.amount || req.amount <= ZERO) throw new DomainError("BAD_AMOUNT", "Amount must be positive");
      signed = -req.amount;
      break;
    case "FEE_INCREASE":
      if (!req.amount || req.amount <= ZERO) throw new DomainError("BAD_AMOUNT", "Amount must be positive");
      signed = req.amount;
      break;
    case "STUDENT_TYPE_CHANGE":
      if (req.signedAmount === undefined || req.signedAmount === ZERO) throw new DomainError("BAD_AMOUNT", "Amount required");
      signed = req.signedAmount;
      break;
  }
  if (bal.netFee + signed < ZERO) throw new DomainError("ADJUSTMENT_TOO_LARGE", "Adjustment would make the net fee negative");
  const adj = await tx.feeAdjustment.create({
    data: {
      assessmentId: req.assessmentId,
      type: req.type,
      amount: signed,
      percentBp: req.percentBp,
      scholarshipId: req.scholarshipId,
      reason: req.reason,
      effectiveDate: req.effectiveDate,
      requestedBy: actor.userId,
    },
  });
  await audit(tx, actor, "fee.adjustment.request", "FeeAdjustment", adj.id, { after: adj });
  return adj;
}

/**
 * Approve an adjustment and post it. Reduction: Dr Deferred revenue / Cr AR. Increase: the reverse.
 * Maker-checker: requester cannot approve their own request.
 */
export async function approveAdjustment(tx: Tx, actor: Actor, adjustmentId: string) {
  requirePermission(actor, "fee.adjustment.approve");
  const adj = await tx.feeAdjustment.findUniqueOrThrow({
    where: { id: adjustmentId },
    include: { assessment: { include: { enrollment: true, lines: { include: { feeCategory: true } } } } },
  });
  if (adj.status !== "PENDING") throw new DomainError("NOT_PENDING", "Adjustment is not pending");
  if (adj.requestedBy === actor.userId) throw new DomainError("MAKER_CHECKER", "You cannot approve your own request");
  await lockAssessment(tx, adj.assessmentId);
  const bal = await getAssessmentBalance(tx, adj.assessmentId);
  if (bal.netFee + adj.amount < ZERO) throw new DomainError("ADJUSTMENT_TOO_LARGE", "Adjustment would make the net fee negative");

  // Discounts reduce the base (tuition / boarding package) deferred account.
  const baseLine = adj.assessment.lines.find((l) => ["TUITION", "BOARDING_PACKAGE"].includes(l.feeCategory.code)) ?? adj.assessment.lines[0];
  const deferredAccountId = baseLine.feeCategory.assessmentAccountId;
  const studentId = adj.assessment.enrollment.studentId;
  const cc = await costCenterFor(tx, adj.assessment.enrollment.studentType);
  const amt = adj.amount < ZERO ? -adj.amount : adj.amount;
  const journal = await postJournal(tx, actor, {
    entryDate: yangonDate(new Date()),
    description: `Fee adjustment (${adj.type}): ${adj.reason}`,
    sourceType: "adjustment",
    sourceId: adj.id,
    lines:
      adj.amount < ZERO
        ? [
            { accountId: deferredAccountId, debit: amt, costCenterId: cc },
            { systemKey: SYS.AR_STUDENTS, credit: amt, studentId, costCenterId: cc },
          ]
        : [
            { systemKey: SYS.AR_STUDENTS, debit: amt, studentId, costCenterId: cc },
            { accountId: deferredAccountId, credit: amt, costCenterId: cc },
          ],
  });
  const updated = await tx.feeAdjustment.update({
    where: { id: adj.id },
    data: { status: "APPROVED", approvedBy: actor.userId, approvedAt: new Date(), journalEntryId: journal.id },
  });
  await audit(tx, actor, "fee.adjustment.approve", "FeeAdjustment", adj.id, { before: { status: adj.status }, after: { status: "APPROVED" } });
  return updated;
}

export async function rejectAdjustment(tx: Tx, actor: Actor, adjustmentId: string, note: string) {
  requirePermission(actor, "fee.adjustment.approve");
  const adj = await tx.feeAdjustment.findUniqueOrThrow({ where: { id: adjustmentId } });
  if (adj.status !== "PENDING") throw new DomainError("NOT_PENDING", "Adjustment is not pending");
  await tx.feeAdjustment.update({ where: { id: adjustmentId }, data: { status: "REJECTED", approvedBy: actor.userId, approvedAt: new Date() } });
  await audit(tx, actor, "fee.adjustment.reject", "FeeAdjustment", adjustmentId, { reason: note });
}
