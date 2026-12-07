import type { Db, Tx } from "@/lib/db";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";

/**
 * Business-rule settings. `confirmed=false` means "demo default, school has not confirmed" and shows on the
 * production Setup Checklist (spec §49). Code always reads the value; it never assumes confirmation.
 */
export const SETTING_DEFAULTS = {
  // Confirmed by the owner (Kim) on 2026-12-07.
  "fees.boardingIncludesTuition": { value: true, label: "Boarding fee already includes day-school tuition" },
  // Owner direction 2026-12-07: tuition part = day fee of the same grade, dormitory part = the rest. Awaiting reconfirmation.
  "fees.boardingRevenueSplit": {
    value: { method: "grade_day_fee" } as null | { method: "grade_day_fee" },
    label: "How a boarding package splits into tuition vs dormitory revenue",
  },
  "payments.requireSeparateConfirmer": { value: true, label: "Payment must be confirmed by someone other than the person who entered it" },
  // Who may confirm a payment they entered themselves (only matters while requireSeparateConfirmer is true).
  // NONE = always a second person; CASH_ONLY = cash taken at the counter may be self-confirmed; ALL = any method.
  "payments.selfConfirm": { value: "NONE" as "NONE" | "CASH_ONLY" | "ALL", label: "Payments the receiver may confirm themselves" },
  "payments.approvalThreshold": { value: null as null | string, label: "Amount above which a Finance Manager must confirm" },
  "refunds.policy": { value: null as null | string, label: "Refund policy for leavers" },
  "fees.prorationPolicy": { value: null as null | string, label: "Mid-year join / day↔boarding change proration policy" },
  "accounting.revenueRecognition": { value: "monthly_over_academic_year", label: "Revenue recognition policy" },
  "expenses.sharedCostAllocation": { value: null as null | Record<string, number>, label: "Shared cost allocation rule (cost center → basis points)" },
  "evidence.retentionYears": { value: 7, label: "Years to keep original payment slips" },
  "academic.yearDates": { value: null as null | { start: string; end: string }, label: "Academic year start/end" },
  "finance.fiscalYear": { value: null as null | { startMonth: number }, label: "Financial year definition" },
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;

export async function getSetting<K extends SettingKey>(tx: Tx, key: K): Promise<(typeof SETTING_DEFAULTS)[K]["value"]> {
  const row = await tx.systemSetting.findUnique({ where: { key } });
  return (row ? row.value : SETTING_DEFAULTS[key].value) as (typeof SETTING_DEFAULTS)[K]["value"];
}

/** Change a business-rule setting (settings.manage). Marked confirmed: a person with authority chose it. */
export async function setSetting<K extends SettingKey>(db: Db, actor: Actor, key: K, value: (typeof SETTING_DEFAULTS)[K]["value"]) {
  requirePermission(actor, "settings.manage");
  await db.$transaction(async (tx) => {
    const before = await getSetting(tx, key);
    await tx.systemSetting.upsert({
      where: { key },
      create: { key, value: value as never, confirmed: true, confirmedBy: actor.userId, confirmedAt: new Date(), updatedBy: actor.userId },
      update: { value: value as never, confirmed: true, confirmedBy: actor.userId, confirmedAt: new Date(), updatedBy: actor.userId },
    });
    await audit(tx, actor, "setting.update", "SystemSetting", key, { before, after: value });
  });
}
