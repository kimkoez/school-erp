import type { Db } from "@/lib/db";
import { type Kyat, ZERO } from "@/lib/money";
import { yangonDateString, yangonMonthRange } from "@/lib/dates";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { LIVE_PAYMENT_STATUSES } from "@/modules/finance/balances";

/**
 * Home-dashboard money summary. Same rules as the monthly report: confirmed money by ACTUAL transaction
 * date in Asia/Yangon; pre-go-live opening balances and historical imports never count as income.
 */
export interface CollectionSummary {
  today: { total: Kyat; count: number };
  month: { code: string; total: Kyat; count: number };
  pending: { total: Kyat; count: number };
  months: { code: string; total: Kyat }[]; // last 6 Yangon months, oldest first
  byMethod: { code: string; nameMy: string; nameEn: string; total: Kyat }[]; // this month
  recent: { id: string; paymentNo: string; date: string; total: Kyat; status: string; method: string; student: string; studentId: string | null; receiptId: string | null }[];
}

function shiftMonth(code: string, delta: number): string {
  const [y, m] = code.split("-").map(Number);
  const i = y * 12 + (m - 1) + delta;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

export async function getCollectionSummary(db: Db, actor: Actor, now = new Date()): Promise<CollectionSummary> {
  requirePermission(actor, "report.finance");
  const todayStr = yangonDateString(now);
  const monthCode = todayStr.slice(0, 7);
  const first = shiftMonth(monthCode, -5);
  const range = (code: string) => yangonMonthRange(Number(code.slice(0, 4)), Number(code.slice(5, 7)));
  const from = range(first).start;
  const { start: mStart, end: mEnd } = range(monthCode);
  const dayStart = new Date(`${todayStr}T00:00:00+06:30`);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const live = { status: { in: [...LIVE_PAYMENT_STATUSES] }, isHistorical: false };

  const [today, month, pending, rows, tenders, recent] = await Promise.all([
    db.payment.aggregate({ where: { ...live, transactionDate: { gte: dayStart, lt: dayEnd } }, _sum: { totalAmount: true }, _count: true }),
    db.payment.aggregate({ where: { ...live, transactionDate: { gte: mStart, lt: mEnd } }, _sum: { totalAmount: true }, _count: true }),
    db.payment.aggregate({ where: { status: "PENDING_VERIFICATION" }, _sum: { totalAmount: true }, _count: true }),
    db.$queryRaw<{ code: string; total: bigint }[]>`
      SELECT to_char(("transactionDate" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Yangon', 'YYYY-MM') AS code,
             SUM("totalAmount")::bigint AS total
      FROM payments
      WHERE status::text = ANY(${[...LIVE_PAYMENT_STATUSES]}) AND "isHistorical" = false
        AND "transactionDate" >= ${from} AND "transactionDate" < ${mEnd}
      GROUP BY 1`,
    db.paymentTender.groupBy({
      by: ["paymentMethodId"],
      where: { payment: { ...live, transactionDate: { gte: mStart, lt: mEnd } } },
      _sum: { amount: true },
    }),
    db.payment.findMany({
      where: { status: { in: [...LIVE_PAYMENT_STATUSES, "PENDING_VERIFICATION"] } },
      orderBy: { enteredAt: "desc" },
      take: 8,
      include: {
        tenders: { include: { paymentMethod: { select: { code: true } } } },
        allocations: { take: 1, include: { student: { select: { id: true, nameMy: true } } } },
        receipt: { select: { id: true } },
      },
    }),
  ]);

  const methods = new Map((await db.paymentMethod.findMany()).map((m) => [m.id, m]));
  const byMonth = new Map(rows.map((r) => [r.code, BigInt(r.total)]));
  return {
    today: { total: today._sum.totalAmount ?? ZERO, count: today._count },
    month: { code: monthCode, total: month._sum.totalAmount ?? ZERO, count: month._count },
    pending: { total: pending._sum.totalAmount ?? ZERO, count: pending._count },
    months: Array.from({ length: 6 }, (_, i) => shiftMonth(first, i)).map((code) => ({ code, total: byMonth.get(code) ?? ZERO })),
    byMethod: tenders
      .map((t) => {
        const m = methods.get(t.paymentMethodId)!;
        return { code: m.code, nameMy: m.nameMy, nameEn: m.nameEn, total: t._sum.amount ?? ZERO };
      })
      .sort((a, b) => (b.total > a.total ? 1 : -1)),
    recent: recent.map((p) => ({
      id: p.id,
      paymentNo: p.paymentNo,
      date: yangonDateString(p.transactionDate),
      total: p.totalAmount,
      status: p.status,
      method: p.tenders.map((t) => t.paymentMethod.code).join("+"),
      student: p.allocations[0]?.student.nameMy ?? "—",
      studentId: p.allocations[0]?.student.id ?? null,
      receiptId: p.receipt?.id ?? null,
    })),
  };
}
