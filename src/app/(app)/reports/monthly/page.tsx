import Link from "next/link";
import { requireActor } from "@/modules/auth/session";
import { getDict } from "@/i18n/server";
import { db } from "@/lib/db";
import { yangonDateString } from "@/lib/dates";
import { getMonthlyReport } from "@/modules/reports/monthly";
import { Card, Money, Stat, Table } from "@/components/ui";

function shift(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Monthly collections report (spec §21) for Owner, Principal, Super Admin, Finance. */
export default async function MonthlyReportPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const actor = await requireActor("report.finance");
  const { t, lang } = await getDict();
  const r0 = t.report;
  const thisMonth = yangonDateString(new Date()).slice(0, 7);
  const { m } = await searchParams;
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : thisMonth;
  const r = await getMonthlyReport(db, actor, month);
  const max = r.byDay.reduce((a, d) => (d.total > a ? d.total : a), BigInt(1));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">{r0.title}</h1>
        <div className="ml-auto flex items-center gap-2 text-sm print:hidden">
          <Link href={`/reports/monthly?m=${shift(month, -1)}`} className="rounded border border-slate-300 px-2 py-1">←</Link>
          <form className="flex gap-1">
            <input type="month" name="m" defaultValue={month} max={thisMonth} className="rounded border border-slate-300 px-2 py-1" />
            <button className="rounded border border-slate-300 px-2 py-1">{t.common.view}</button>
          </form>
          {month < thisMonth && <Link href={`/reports/monthly?m=${shift(month, 1)}`} className="rounded border border-slate-300 px-2 py-1">→</Link>}
        </div>
      </div>
      <p className="text-xs text-slate-500">{r0.note}</p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`${r0.total} (${month})`} value={<span data-testid="month-total"><Money value={r.total} /></span>} />
        <Stat label={r0.count} value={r.count} />
        <Stat label={r0.toFees} value={<Money value={r.toFees} />} />
        <Stat label={r0.toCredit} value={<Money value={r.toCredit} />} />
        <Stat label={`${r0.pending} (${r.pending.count})`} value={<Money value={r.pending.total} />} href="/payments" />
        <Stat label={`${r0.reversed} (${r.reversed.count})`} value={<Money value={r.reversed.total} />} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={r0.byMethod}>
          <Table head={[t.finance.method, r0.count, t.finance.amount]}>
            {r.byMethod.map((x) => (
              <tr key={x.code}><td className="px-3 py-2">{lang === "en" ? x.nameEn : x.nameMy}</td><td className="num px-3 py-2">{x.count}</td><td className="px-3 py-2 text-right"><Money value={x.total} /></td></tr>
            ))}
          </Table>
        </Card>
        <Card title={r0.byReceiver}>
          <Table head={[t.pay.receivedBy, r0.count, t.finance.amount]}>
            {r.byReceiver.map((x) => (
              <tr key={x.userId}><td className="px-3 py-2">{x.name}</td><td className="num px-3 py-2">{x.count}</td><td className="px-3 py-2 text-right"><Money value={x.total} /></td></tr>
            ))}
          </Table>
        </Card>
        <Card title={r0.byAccount}>
          <Table head={[t.pay.account, t.finance.amount]}>
            {r.byAccount.map((x) => (
              <tr key={x.name}><td className="px-3 py-2">{x.name}</td><td className="px-3 py-2 text-right"><Money value={x.total} /></td></tr>
            ))}
          </Table>
        </Card>
        <Card title={r0.byDay}>
          <div className="space-y-1">
            {r.byDay.length === 0 && <p className="text-sm text-slate-500">{t.common.noResults}</p>}
            {r.byDay.map((d) => (
              <div key={d.date} className="flex items-center gap-2 text-xs">
                <span className="num w-20 shrink-0">{d.date.slice(5)}</span>
                <div className="h-4 rounded bg-brand" style={{ width: `${Math.max(2, Number((d.total * BigInt(100)) / max))}%` }} />
                <span className="num shrink-0"><Money value={d.total} /> ({d.count})</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card title={r0.list}>
        <Table head={[t.finance.date, t.pay.paymentNo, t.pay.student, t.finance.method, t.finance.amount, t.pay.receivedBy, t.pay.confirmedBy, t.pay.receiptNo]}>
          {r.payments.map((p) => (
            <tr key={p.id}>
              <td className="num px-3 py-2">{p.date}</td>
              <td className="px-3 py-2 font-mono text-xs">{p.paymentNo}</td>
              <td className="px-3 py-2">{p.students.map((s) => <Link key={s.id} href={`/students/${s.id}`} className="mr-2 text-brand underline">{s.nameMy}</Link>)}</td>
              <td className="px-3 py-2 text-xs">{p.method}</td>
              <td className="px-3 py-2 text-right"><Money value={p.total} /></td>
              <td className="px-3 py-2">{p.receivedBy}</td>
              <td className="px-3 py-2">{p.confirmedBy ?? "—"}</td>
              <td className="px-3 py-2 font-mono text-xs">{p.receiptId ? <Link href={`/receipts/${p.receiptId}`} className="text-brand underline">{p.receiptNo}</Link> : "—"}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
