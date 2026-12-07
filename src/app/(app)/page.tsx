import Link from "next/link";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { db } from "@/lib/db";
import { yangonDateString } from "@/lib/dates";
import { formatKyat, ZERO } from "@/lib/money";
import { getFeeDashboard } from "@/modules/finance/fee-dashboard";
import { getCollectionSummary } from "@/modules/reports/dashboard";
import { listTasks } from "@/modules/tasks/tasks";
import { Badge, Card, Money, Stat, Table } from "@/components/ui";
import { TaskBadges } from "./tasks/badges";

/** Percentage with one decimal from two bigints (no float on money; only the ratio is a number). */
function pct(part: bigint, whole: bigint): number {
  if (whole <= ZERO) return 0;
  return Number((part * BigInt(1000)) / whole) / 10;
}

function Bar({ value, className = "bg-brand" }: { value: number; className?: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded bg-slate-100">
      <div className={`h-2 rounded ${className}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

export default async function Home() {
  const actor = await requireActor("dashboard.home");
  const { t, lang } = await getDict();
  const h = t.home;
  const today = yangonDateString(new Date());
  const year = await db.academicYear.findFirst({ where: { status: "ACTIVE" }, orderBy: { startDate: "desc" } });
  const showFinance = can(actor, "report.finance");
  const canPay = can(actor, "payment.create");
  const canConfirm = can(actor, "payment.confirm");
  const canAssign = can(actor, "task.assign");

  const [fees, money, myTasks] = await Promise.all([
    year ? getFeeDashboard(db, year.id) : null,
    showFinance ? getCollectionSummary(db, actor) : null,
    listTasks(db, actor, { scope: "mine" }),
  ]);
  const tot = fees?.totals;
  const rate = tot ? pct(tot.collected, tot.netFees) : 0;
  const maxMonth = money ? money.months.reduce((m, x) => (x.total > m ? x.total : m), ZERO) : ZERO;
  const methodTotal = money ? money.byMethod.reduce((s, x) => s + x.total, ZERO) : ZERO;
  const methodColor: Record<string, string> = { CASH: "bg-emerald-600", KBZPAY: "bg-sky-600" };

  const head = [h.grade, h.dayFee, h.boardingFee, h.dormPortion, h.students, ...(showFinance ? [h.expected, h.collected, h.outstanding, h.rate] : [])];
  const td = "px-3 py-2";
  const tdNum = "px-3 py-2 text-right";
  const qa = "rounded-md border border-slate-200 bg-white px-3 py-2 text-sm hover:border-brand hover:text-brand";

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">
        {h.title} {year && <span className="text-sm font-normal text-slate-500">· {t.student.academicYear} {year.code} · {today}</span>}
      </h1>

      {/* Quick actions */}
      <div className="flex flex-wrap gap-2" data-testid="quick-actions">
        <Link className={qa} href="/students">{canPay ? h.findStudent : t.nav.students}</Link>
        {can(actor, "student.write") && <Link className={qa} href="/students/new">{h.newStudent}</Link>}
        {canConfirm && (
          <Link className={qa} href="/payments">
            {h.confirmQueue} {money && money.pending.count > 0 && <Badge tone="amber">{money.pending.count}</Badge>}
          </Link>
        )}
        {showFinance && <Link className={qa} href="/reports/monthly">{h.monthlyReport}</Link>}
        {canAssign && <Link className={qa} href="/tasks#new">{h.assignTask}</Link>}
      </div>

      {/* Money today / this month */}
      {money && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="money-stats">
          <Stat label={h.today} value={<><Money value={money.today.total} /> <span className="text-xs font-normal text-slate-500">· {money.today.count} {h.times}</span></>} href="/reports/monthly" />
          <Stat label={h.thisMonth} value={<><Money value={money.month.total} /> <span className="text-xs font-normal text-slate-500">· {money.month.count} {h.times}</span></>} href={`/reports/monthly?m=${money.month.code}`} />
          <Stat label={h.pendingPayments} value={<><span>{money.pending.count}</span> <span className="text-xs font-normal text-slate-500">· {formatKyat(money.pending.total)}</span></>} href="/payments" />
          <Stat label={h.outstanding} value={<Money value={tot?.outstanding ?? ZERO} className={tot && tot.outstanding > ZERO ? "text-amber-800" : ""} />} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={h.activeStudents} value={(tot?.dayStudents ?? 0) + (tot?.boardingStudents ?? 0)} href="/students?status=ACTIVE" />
        <Stat label={h.day} value={tot?.dayStudents ?? 0} href="/students?type=DAY" />
        <Stat label={h.boarding} value={tot?.boardingStudents ?? 0} href="/students?type=BOARDING" />
        {showFinance && <Stat label={h.netFees} value={<Money value={tot?.netFees ?? ZERO} />} />}
      </div>

      {showFinance && money && (
        <div className="grid gap-3 lg:grid-cols-3">
          <Card title={h.collectionRate}>
            <div className="num text-3xl font-semibold" data-testid="collection-rate">{rate.toFixed(1)}%</div>
            <div className="mt-2"><Bar value={rate} className="bg-green-600" /></div>
            <div className="mt-2 flex justify-between text-xs text-slate-500">
              <span>{h.collected}: {formatKyat(tot?.collected ?? ZERO)}</span>
              <span>{h.expected}: {formatKyat(tot?.netFees ?? ZERO)}</span>
            </div>
          </Card>

          <Card title={h.last6}>
            <div className="flex h-32 items-end gap-2" data-testid="month-bars">
              {money.months.map((m) => {
                const height = maxMonth > ZERO ? Math.max(2, pct(m.total, maxMonth)) : 2;
                return (
                  <Link key={m.code} href={`/reports/monthly?m=${m.code}`} className="group flex h-full flex-1 flex-col items-center justify-end gap-1" title={formatKyat(m.total)}>
                    <div className={`w-full rounded-t ${m.code === money.month.code ? "bg-brand" : "bg-slate-300 group-hover:bg-slate-400"}`} style={{ height: `${height}%` }} />
                    <span className="num text-[10px] text-slate-500">{m.code.slice(5)}</span>
                  </Link>
                );
              })}
            </div>
          </Card>

          <Card title={h.methodSplit}>
            {money.byMethod.length === 0 ? (
              <p className="text-sm text-slate-500">{h.noPayments}</p>
            ) : (
              <div className="space-y-3">
                {money.byMethod.map((m) => (
                  <div key={m.code}>
                    <div className="flex justify-between text-sm">
                      <span>{lang === "en" ? m.nameEn : m.nameMy}</span>
                      <span><Money value={m.total} /> <span className="text-xs text-slate-500">({pct(m.total, methodTotal).toFixed(0)}%)</span></span>
                    </div>
                    <Bar value={pct(m.total, methodTotal)} className={methodColor[m.code] ?? "bg-slate-500"} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title={<span className="flex items-center justify-between">{h.myTasks}<Link href="/tasks" className="text-xs font-normal text-brand">{h.viewAll}</Link></span>}>
          {myTasks.length === 0 ? (
            <p className="text-sm text-slate-500">{h.noTasks}</p>
          ) : (
            <ul className="divide-y divide-slate-100" data-testid="home-tasks">
              {myTasks.slice(0, 6).map((task) => (
                <li key={task.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <Link href="/tasks" className="font-medium hover:text-brand">{task.title}</Link>
                  <span className="flex items-center gap-2">
                    {task.dueDate && <span className="num text-xs text-slate-500">{task.dueDate.toISOString().slice(0, 10)}</span>}
                    <TaskBadges t={t} task={task} today={today} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {money && (
          <Card title={<span className="flex items-center justify-between">{h.recent}<Link href="/reports/monthly" className="text-xs font-normal text-brand">{h.viewAll}</Link></span>}>
            {money.recent.length === 0 ? (
              <p className="text-sm text-slate-500">{h.noPayments}</p>
            ) : (
              <ul className="divide-y divide-slate-100" data-testid="recent-payments">
                {money.recent.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="min-w-0">
                      {p.studentId ? <Link href={`/students/${p.studentId}`} className="font-medium hover:text-brand">{p.student}</Link> : p.student}
                      <span className="ml-2 text-xs text-slate-500">{p.date} · {p.method === "KBZPAY" ? "KBZPay" : p.method === "CASH" ? h.cash : p.method}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      {p.status === "PENDING_VERIFICATION" && <Badge tone="amber">{h.pendingShort}</Badge>}
                      {p.receiptId ? <Link href={`/receipts/${p.receiptId}`} className="hover:text-brand"><Money value={p.total} /></Link> : <Money value={p.total} />}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>

      <Card
        title={
          <span className="flex flex-wrap items-center gap-2">
            {h.feeTable}
            {fees?.versionNo != null && (
              <Badge tone="green">
                {h.feeVersion} {fees.versionNo} · {h.effectiveFrom} {yangonDateString(fees.effectiveFrom!)}
              </Badge>
            )}
          </span>
        }
      >
        {!year ? (
          <p className="text-sm text-slate-500">{h.noYear}</p>
        ) : fees!.versionNo == null ? (
          <p className="text-sm text-slate-500">{h.noFeeSchedule}</p>
        ) : (
          <>
            <Table head={head}>
              {fees!.rows.map((r) => {
                const rr = pct(r.collected, r.netFees);
                return (
                  <tr key={r.gradeId} data-testid={`fee-row-${r.gradeCode}`}>
                    <td className={td}>{lang === "en" ? r.nameEn : r.nameMy}</td>
                    <td className={tdNum}><Money value={r.dayFee} /></td>
                    <td className={tdNum}><Money value={r.boardingFee} /></td>
                    <td className={tdNum}><Money value={r.dormitoryPortion} className="text-slate-500" /></td>
                    <td className={tdNum}><span className="num">{r.dayStudents} / {r.boardingStudents}</span></td>
                    {showFinance && <td className={tdNum}><Money value={r.netFees} /></td>}
                    {showFinance && <td className={tdNum}><Money value={r.collected} className="text-green-800" /></td>}
                    {showFinance && <td className={tdNum}><Money value={r.outstanding} className={r.outstanding > ZERO ? "text-amber-800" : ""} /></td>}
                    {showFinance && (
                      <td className="w-28 px-3 py-2">
                        {r.netFees > ZERO ? (
                          <div className="flex items-center gap-2"><Bar value={rr} className="bg-green-600" /><span className="num w-10 text-right text-xs">{rr.toFixed(0)}%</span></div>
                        ) : <span className="text-slate-400">—</span>}
                      </td>
                    )}
                  </tr>
                );
              })}
              <tr className="bg-slate-50 font-semibold">
                <td className={td} colSpan={4}>{h.total}</td>
                <td className={tdNum}><span className="num">{tot!.dayStudents} / {tot!.boardingStudents}</span></td>
                {showFinance && <td className={tdNum}><Money value={tot!.netFees} /></td>}
                {showFinance && <td className={tdNum}><Money value={tot!.collected} /></td>}
                {showFinance && <td className={tdNum}><Money value={tot!.outstanding} /></td>}
                {showFinance && <td className={tdNum}><span className="num text-xs">{rate.toFixed(0)}%</span></td>}
              </tr>
            </Table>
            <p className="mt-2 text-xs text-slate-500">{h.dormNote}</p>
          </>
        )}
      </Card>
      <p className="text-xs text-slate-500">{h.note}</p>
    </div>
  );
}
