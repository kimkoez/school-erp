import type { Db } from "@/lib/db";
import { type Kyat, ZERO } from "@/lib/money";
import { yangonDateString, yangonMonthRange } from "@/lib/dates";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { LIVE_PAYMENT_STATUSES } from "@/modules/finance/balances";

/**
 * Monthly collections (spec §21): money that actually arrived in the month, by the ACTUAL transaction date
 * in Asia/Yangon — not the entry date. Opening balances (pre-go-live) are never payments, so never counted.
 * Reversed / rejected payments are excluded and listed separately.
 */
export interface MonthlyReport {
  month: string;
  total: Kyat;
  count: number;
  toFees: Kyat;
  toCredit: Kyat;
  byDay: { date: string; total: Kyat; count: number }[];
  byMethod: { code: string; nameMy: string; nameEn: string; total: Kyat; count: number }[];
  byAccount: { name: string; total: Kyat }[];
  byReceiver: { userId: string; name: string; total: Kyat; count: number }[];
  pending: { total: Kyat; count: number };
  reversed: { total: Kyat; count: number };
  payments: {
    id: string; paymentNo: string; date: string; total: Kyat; method: string; receivedBy: string; confirmedBy: string | null;
    students: { id: string; nameMy: string; studentNo: string }[]; receiptId: string | null; receiptNo: string | null;
  }[];
}

export async function getMonthlyReport(db: Db, actor: Actor, month: string): Promise<MonthlyReport> {
  requirePermission(actor, "report.finance");
  const m = month.match(/^(\d{4})-(\d{2})$/);
  if (!m) throw new Error("month must be YYYY-MM");
  const { start, end } = yangonMonthRange(Number(m[1]), Number(m[2]));
  const inMonth = { transactionDate: { gte: start, lt: end } };
  const include = {
    tenders: { include: { paymentMethod: true, financialAccount: true } },
    allocations: { include: { student: { select: { id: true, nameMy: true, studentNo: true } } } },
    receipt: { select: { id: true, receiptNo: true } },
  } as const;
  const live = await db.payment.findMany({ where: { ...inMonth, status: { in: [...LIVE_PAYMENT_STATUSES] } }, orderBy: { transactionDate: "asc" }, include });
  const pending = await db.payment.aggregate({ where: { ...inMonth, status: "PENDING_VERIFICATION" }, _sum: { totalAmount: true }, _count: true });
  const reversed = await db.payment.aggregate({ where: { ...inMonth, status: "REVERSED" }, _sum: { totalAmount: true }, _count: true });
  const users = new Map(
    (await db.user.findMany({ where: { id: { in: [...new Set(live.flatMap((p) => [p.enteredBy, p.confirmedBy ?? ""]))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
  );

  const day = new Map<string, { total: Kyat; count: number }>();
  const method = new Map<string, MonthlyReport["byMethod"][number]>();
  const account = new Map<string, Kyat>();
  const receiver = new Map<string, { total: Kyat; count: number }>();
  let total = ZERO, toFees = ZERO, toCredit = ZERO;
  for (const p of live) {
    const d = yangonDateString(p.transactionDate);
    const dd = day.get(d) ?? { total: ZERO, count: 0 };
    day.set(d, { total: dd.total + p.totalAmount, count: dd.count + 1 });
    for (const t of p.tenders) {
      const mm = method.get(t.paymentMethod.code) ?? { code: t.paymentMethod.code, nameMy: t.paymentMethod.nameMy, nameEn: t.paymentMethod.nameEn, total: ZERO, count: 0 };
      method.set(t.paymentMethod.code, { ...mm, total: mm.total + t.amount, count: mm.count + 1 });
      account.set(t.financialAccount.name, (account.get(t.financialAccount.name) ?? ZERO) + t.amount);
    }
    const r = receiver.get(p.enteredBy) ?? { total: ZERO, count: 0 };
    receiver.set(p.enteredBy, { total: r.total + p.totalAmount, count: r.count + 1 });
    total += p.totalAmount;
    for (const a of p.allocations) a.assessmentId ? (toFees += a.amount) : (toCredit += a.amount);
  }
  return {
    month,
    total,
    count: live.length,
    toFees,
    toCredit,
    byDay: [...day.entries()].map(([date, v]) => ({ date, ...v })),
    byMethod: [...method.values()].sort((a, b) => (b.total > a.total ? 1 : -1)),
    byAccount: [...account.entries()].map(([name, total]) => ({ name, total })),
    byReceiver: [...receiver.entries()].map(([userId, v]) => ({ userId, name: users.get(userId) ?? userId, ...v })),
    pending: { total: pending._sum.totalAmount ?? ZERO, count: pending._count },
    reversed: { total: reversed._sum.totalAmount ?? ZERO, count: reversed._count },
    payments: live.map((p) => ({
      id: p.id,
      paymentNo: p.paymentNo,
      date: yangonDateString(p.transactionDate),
      total: p.totalAmount,
      method: p.tenders.map((t) => t.paymentMethod.code).join("+"),
      receivedBy: users.get(p.enteredBy) ?? "—",
      confirmedBy: p.confirmedBy ? users.get(p.confirmedBy) ?? "—" : null,
      students: [...new Map(p.allocations.map((a) => [a.student.id, a.student])).values()],
      receiptId: p.receipt?.id ?? null,
      receiptNo: p.receipt?.receiptNo ?? null,
    })),
  };
}
