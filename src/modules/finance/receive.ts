import { z } from "zod";
import type { Db, Tx } from "@/lib/db";
import { type Kyat, ZERO, sum } from "@/lib/money";
import { yangonDateString } from "@/lib/dates";
import { type Actor, can, requirePermission } from "@/modules/auth/permissions";
import { DomainError } from "@/modules/common/errors";
import { audit } from "@/modules/audit/audit";
import { createPayment, confirmPayment, maySelfConfirm } from "./payments";
import { getAssessmentBalance, lockAssessment } from "./balances";
import { findSlipDuplicates } from "@/modules/evidence/slip";

/**
 * Counter flow (spec §16): finance staff receive money for ONE student from the student's page.
 * The amount goes to this year's fee up to what is still owed (after other payments waiting for
 * verification); anything above that becomes student credit. The person receiving is recorded as
 * `enteredBy`. If the maker-checker setting allows it (e.g. cash at the counter), the same person
 * confirms at once and the receipt is issued in the same transaction; otherwise it waits for a checker.
 */
export const ReceiveInput = z.object({
  idempotencyKey: z.string().min(8).max(100),
  studentId: z.string().min(1),
  amount: z.string().transform((v, ctx) => {
    const d = v.replace(/[၀-၉]/g, (c) => String("၀၁၂၃၄၅၆၇၈၉".indexOf(c))).replace(/[,\s]/g, "");
    if (!/^\d+$/.test(d) || BigInt(d) <= ZERO) {
      ctx.addIssue({ code: "custom", message: "ပမာဏ မမှန်ပါ" });
      return z.NEVER;
    }
    return BigInt(d);
  }),
  /** optional: defaults to the account's usual method (cash drawer → CASH) */
  paymentMethodId: z.string().optional(),
  financialAccountId: z.string().min(1),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  transactionRef: z.string().trim().max(100).optional(),
  slipNo: z.string().trim().max(100).optional(),
  note: z.string().trim().max(500).optional(),
  /** slip image uploaded first via uploadSlip (KBZPay) */
  evidenceFileId: z.string().optional(),
});
export type ReceiveInput = z.input<typeof ReceiveInput>;

/** What the counter screen shows before money is taken. */
export async function getCounterContext(tx: Tx, studentId: string) {
  const year = await tx.academicYear.findFirst({ where: { status: "ACTIVE" }, orderBy: { startDate: "desc" } });
  const enrollment = year
    ? await tx.enrollment.findUnique({ where: { studentId_academicYearId: { studentId, academicYearId: year.id } }, include: { assessment: true, grade: true } })
    : null;
  const assessment = enrollment?.assessment?.status === "POSTED" ? enrollment.assessment : null;
  const balance = assessment ? await getAssessmentBalance(tx, assessment.id) : null;
  const pending = assessment
    ? sum(
        (
          await tx.paymentAllocation.findMany({
            where: { assessmentId: assessment.id, payment: { status: "PENDING_VERIFICATION" } },
            select: { amount: true },
          })
        ).map((a) => a.amount),
      )
    : ZERO;
  const dueNow = balance ? (balance.outstanding - pending > ZERO ? balance.outstanding - pending : ZERO) : ZERO;
  return { year, enrollment, assessment, balance, pending, dueNow };
}

export async function receivePayment(db: Db, actor: Actor, raw: ReceiveInput) {
  requirePermission(actor, "payment.create");
  const input = ReceiveInput.parse(raw);
  if (input.transactionDate > yangonDateString(new Date())) throw new DomainError("FUTURE_DATE", "ငွေလက်ခံရက်သည် အနာဂတ် မဖြစ်ရပါ");
  return db.$transaction(async (tx) => {
    const account = await tx.financialAccount.findUnique({ where: { id: input.financialAccountId } });
    if (!account || !account.isActive) throw new DomainError("BAD_ACCOUNT", "ငွေလက်ခံ account မမှန်ပါ");
    const method = input.paymentMethodId
      ? await tx.paymentMethod.findUnique({ where: { id: input.paymentMethodId } })
      : account.defaultMethodId
        ? await tx.paymentMethod.findUnique({ where: { id: account.defaultMethodId } })
        : await tx.paymentMethod.findUnique({ where: { code: account.type === "CASH" ? "CASH" : account.type === "BANK" ? "BANK_TRANSFER" : "OTHER" } });
    if (!method) throw new DomainError("BAD_METHOD", "ငွေပေးချေပုံ မမှန်ပါ");
    if (method.kind !== account.type && !(method.kind === "CHEQUE" && account.type === "BANK") && method.kind !== "OTHER")
      throw new DomainError("ACCOUNT_METHOD_MISMATCH", `${method.nameMy} ငွေကို ${account.name} သို့ လက်ခံ၍ မရပါ`);

    let evidence: { id: string } | null = null;
    if (input.evidenceFileId) {
      evidence = await tx.storedFile.findUnique({ where: { id: input.evidenceFileId } });
      if (!evidence) throw new DomainError("BAD_FILE", "Slip ပုံ မတွေ့ပါ၊ ပြန်တင်ပါ");
      const f = await tx.storedFile.findUniqueOrThrow({ where: { id: evidence.id } });
      if (f.purpose !== "payment_evidence") throw new DomainError("BAD_FILE", "Slip ပုံ မမှန်ပါ");
      if (await tx.paymentEvidence.findUnique({ where: { fileId: f.id } })) throw new DomainError("DUPLICATE_SLIP", "ဤ slip ပုံကို အသုံးပြုပြီးသားပါ");
      const same = (await findSlipDuplicates(tx, { sha256: f.sha256Original, excludeFileId: f.id })).filter((d) => d.kind === "same_image");
      if (same.length) throw new DomainError("DUPLICATE_SLIP", `ဤ slip ပုံကို ${same[0].paymentNo} တွင် သုံးပြီးသားပါ`, same);
    }

    const ctx = await getCounterContext(tx, input.studentId);
    if (ctx.assessment) await lockAssessment(tx, ctx.assessment.id);
    const toFee: Kyat = ctx.assessment ? (input.amount < ctx.dueNow ? input.amount : ctx.dueNow) : ZERO;
    const toCredit = input.amount - toFee;
    const allocations = [
      ...(toFee > ZERO ? [{ studentId: input.studentId, assessmentId: ctx.assessment!.id, amount: toFee }] : []),
      ...(toCredit > ZERO ? [{ studentId: input.studentId, assessmentId: null, amount: toCredit }] : []),
    ];
    // Received "now" on the chosen business day (Asia/Yangon); time of day is kept for today's entries.
    const today = yangonDateString(new Date());
    const transactionDate = input.transactionDate === today ? new Date() : new Date(`${input.transactionDate}T12:00:00+06:30`);

    const { payment, duplicates, replayed } = await createPayment(tx, actor, {
      idempotencyKey: input.idempotencyKey,
      transactionDate,
      note: input.note,
      tenders: [
        {
          paymentMethodId: method.id,
          financialAccountId: account.id,
          amount: input.amount,
          transactionRef: input.transactionRef || undefined,
          slipNo: input.slipNo || undefined,
        },
      ],
      allocations,
    });
    if (evidence && !replayed) await tx.paymentEvidence.create({ data: { paymentId: payment.id, fileId: evidence.id } });
    if (replayed) {
      const r = await tx.receipt.findUnique({ where: { paymentId: payment.id } });
      return { payment, receipt: r, confirmed: payment.status === "CONFIRMED", duplicates, toFee, toCredit };
    }
    if (can(actor, "payment.confirm") && (await maySelfConfirm(tx, [method.kind]))) {
      const { payment: p, receipt } = await confirmPayment(tx, actor, payment.id, { verificationNote: "Received and confirmed at the counter" });
      return { payment: p, receipt, confirmed: true, duplicates, toFee, toCredit };
    }
    await audit(tx, actor, "payment.awaiting_verification", "Payment", payment.id);
    return { payment, receipt: null, confirmed: false, duplicates, toFee, toCredit };
  });
}
