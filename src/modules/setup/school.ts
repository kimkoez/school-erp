import { z } from "zod";
import type { Db } from "@/lib/db";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { DomainError } from "@/modules/common/errors";

const text = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));

export const SchoolProfileInput = z.object({
  nameMy: z.string().trim().min(1).max(200),
  nameEn: z.string().trim().min(1).max(200),
  addressMy: text(500),
  addressEn: text(500),
  phone: text(100),
  email: text(200),
});

/** School name / address / phone shown on receipts (spec §19). */
export async function updateSchoolProfile(db: Db, actor: Actor, raw: z.input<typeof SchoolProfileInput>) {
  requirePermission(actor, "settings.manage");
  const input = SchoolProfileInput.parse(raw);
  return db.$transaction(async (tx) => {
    const before = await tx.school.findFirstOrThrow();
    const after = await tx.school.update({ where: { id: before.id }, data: input });
    await audit(tx, actor, "school.update", "School", before.id, { before, after: input });
    return after;
  });
}

export const NewAccountInput = z.object({
  name: z.string().trim().min(1).max(100),
  /** payment method code that normally arrives here: CASH, KBZPAY, WAVEPAY, BANK_TRANSFER … */
  methodCode: z.string().min(1),
  identifierMasked: z
    .string()
    .trim()
    .max(4)
    .optional()
    .transform((v) => (v ? `****${v}` : null))
    .refine((v) => !v || /^\*{4}\d{1,4}$/.test(v), "Last 4 digits only"),
});

const PARENT = { CASH: "1100", BANK: "1200", WALLET: "1300" } as const;

/** Add a cash drawer / bank account / wallet that can receive money, with its own GL sub-account (spec §22). */
export async function addFinancialAccount(db: Db, actor: Actor, raw: z.input<typeof NewAccountInput>) {
  requirePermission(actor, "account.manage");
  const input = NewAccountInput.parse(raw);
  return db.$transaction(async (tx) => {
    const method = await tx.paymentMethod.findUnique({ where: { code: input.methodCode } });
    if (!method || !["CASH", "BANK", "WALLET"].includes(method.kind)) throw new DomainError("BAD_METHOD", "ငွေလက်ခံပုံ မမှန်ပါ");
    const type = method.kind as "CASH" | "BANK" | "WALLET";
    if (await tx.financialAccount.findFirst({ where: { name: input.name } })) throw new DomainError("DUPLICATE_ACCOUNT", "ဤအမည်ဖြင့် account ရှိပြီးသားပါ");
    const parent = await tx.chartOfAccount.findUniqueOrThrow({ where: { code: PARENT[type] } });
    const siblings = await tx.chartOfAccount.findMany({ where: { parentId: parent.id }, select: { code: true } });
    const next = Math.max(Number(parent.code), ...siblings.map((s) => Number(s.code)).filter((n) => Number.isFinite(n))) + 1;
    if (next >= Number(parent.code) + 100) throw new DomainError("TOO_MANY_ACCOUNTS", "Account အရေအတွက် ကန့်သတ်ချက် ပြည့်ပါပြီ");
    const gl = await tx.chartOfAccount.create({
      data: { code: String(next), nameEn: input.name, nameMy: input.name, type: "ASSET", parentId: parent.id },
    });
    const acct = await tx.financialAccount.create({ data: { name: input.name, type, glAccountId: gl.id, identifierMasked: input.identifierMasked, defaultMethodId: method.id } });
    await audit(tx, actor, "account.create", "FinancialAccount", acct.id, { after: { name: acct.name, type: acct.type, gl: gl.code } });
    return acct;
  });
}

export async function setFinancialAccountActive(db: Db, actor: Actor, id: string, isActive: boolean) {
  requirePermission(actor, "account.manage");
  await db.$transaction(async (tx) => {
    await tx.financialAccount.update({ where: { id }, data: { isActive } });
    await audit(tx, actor, isActive ? "account.activate" : "account.deactivate", "FinancialAccount", id);
  });
}
