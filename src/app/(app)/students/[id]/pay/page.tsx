import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { yangonDateString } from "@/lib/dates";
import { formatKyat } from "@/lib/money";
import { getCounterContext } from "@/modules/finance/receive";
import { maySelfConfirm } from "@/modules/finance/payments";
import { Card, Money, Stat } from "@/components/ui";
import { PayForm } from "./form";

/** Counter screen (spec §16 steps 1–3, 9–14): balance first, then two buttons — cash or KBZPay. */
export default async function PayPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("payment.create");
  const { t } = await getDict();
  const { id } = await params;
  const s = await db.student.findUnique({ where: { id } });
  if (!s) notFound();
  const data = await db.$transaction(async (tx) => ({
    ctx: await getCounterContext(tx, id),
    cashOk: can(actor, "payment.confirm") && (await maySelfConfirm(tx, ["CASH"])),
    onlineOk: can(actor, "payment.confirm") && (await maySelfConfirm(tx, ["WALLET"])),
  }));
  const accounts = await db.financialAccount.findMany({ where: { isActive: true }, orderBy: [{ type: "asc" }, { name: "asc" }], include: { defaultMethod: true } });
  const { ctx } = data;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={`/students/${s.id}`} className="text-sm text-brand underline">← {s.nameMy}</Link>
      <h1 className="text-lg font-semibold">
        {t.pay.title} · {s.nameMy} <span className="font-mono text-sm text-slate-500">{s.studentNo}</span>
        {ctx.enrollment && <span className="ml-2 text-sm font-normal text-slate-500">{ctx.enrollment.grade.code} · {t.student[ctx.enrollment.studentType]}</span>}
      </h1>
      {ctx.balance ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label={t.finance.netFee} value={<Money value={ctx.balance.netFee} />} />
          <Stat label={t.finance.paid} value={<Money value={ctx.balance.netPaid} />} />
          <Stat label={t.pay.pendingNote} value={<Money value={ctx.pending} />} />
          <Stat label={t.pay.dueNow} value={<span data-testid="due-now"><Money value={ctx.dueNow} /></span>} />
        </div>
      ) : (
        <Card><p className="text-sm text-amber-800">{t.pay.notAssessed}</p></Card>
      )}
      <PayForm
        t={t}
        studentId={s.id}
        idempotencyKey={randomUUID()}
        today={yangonDateString(new Date())}
        dueNow={formatKyat(ctx.dueNow)}
        canConfirmCash={data.cashOk}
        canConfirmOnline={data.onlineOk}
        accounts={accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, masked: a.identifierMasked, requiresRef: a.defaultMethod?.requiresReference ?? a.type !== "CASH" }))}
      />
    </div>
  );
}
