import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { db } from "@/lib/db";
import { yangonDateString } from "@/lib/dates";
import { getFeeDashboard } from "@/modules/finance/fee-dashboard";
import { Badge, Card, Money, Stat, Table } from "@/components/ui";

export default async function Home() {
  const actor = await requireActor("dashboard.home");
  const { t, lang } = await getDict();
  const year = await db.academicYear.findFirst({ where: { status: "ACTIVE" }, orderBy: { startDate: "desc" } });
  const showFinance = can(actor, "dashboard.finance") || can(actor, "report.finance");
  const fees = year ? await getFeeDashboard(db, year.id) : null;
  const pending = showFinance ? await db.payment.count({ where: { status: "PENDING_VERIFICATION" } }) : 0;
  const tot = fees?.totals;
  const h = t.home;

  const head = [h.grade, h.dayFee, h.boardingFee, h.dormPortion, h.students, ...(showFinance ? [h.expected, h.collected, h.outstanding] : [])];
  const td = "px-3 py-2";
  const tdNum = "px-3 py-2 text-right";

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">
        {h.title} {year && <span className="text-sm font-normal text-slate-500">· {t.student.academicYear} {year.code}</span>}
      </h1>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={h.activeStudents} value={(tot?.dayStudents ?? 0) + (tot?.boardingStudents ?? 0)} href="/students?status=ACTIVE" />
        <Stat label={h.day} value={tot?.dayStudents ?? 0} href="/students?type=DAY" />
        <Stat label={h.boarding} value={tot?.boardingStudents ?? 0} href="/students?type=BOARDING" />
        {showFinance && <Stat label={h.pendingPayments} value={pending} />}
        {showFinance && <Stat label={h.netFees} value={<Money value={tot?.netFees ?? BigInt(0)} />} />}
        {showFinance && <Stat label={h.collected} value={<Money value={tot?.collected ?? BigInt(0)} />} />}
        {showFinance && <Stat label={h.outstanding} value={<Money value={tot?.outstanding ?? BigInt(0)} />} />}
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
              {fees!.rows.map((r) => (
                <tr key={r.gradeId} data-testid={`fee-row-${r.gradeCode}`}>
                  <td className={td}>{lang === "en" ? r.nameEn : r.nameMy}</td>
                  <td className={tdNum}><Money value={r.dayFee} /></td>
                  <td className={tdNum}><Money value={r.boardingFee} /></td>
                  <td className={tdNum}><Money value={r.dormitoryPortion} className="text-slate-500" /></td>
                  <td className={tdNum}><span className="num">{r.dayStudents} / {r.boardingStudents}</span></td>
                  {showFinance && <td className={tdNum}><Money value={r.netFees} /></td>}
                  {showFinance && <td className={tdNum}><Money value={r.collected} className="text-green-800" /></td>}
                  {showFinance && <td className={tdNum}><Money value={r.outstanding} className={r.outstanding > BigInt(0) ? "text-amber-800" : ""} /></td>}
                </tr>
              ))}
              <tr className="bg-slate-50 font-semibold">
                <td className={td} colSpan={4}>{h.total}</td>
                <td className={tdNum}><span className="num">{tot!.dayStudents} / {tot!.boardingStudents}</span></td>
                {showFinance && <td className={tdNum}><Money value={tot!.netFees} /></td>}
                {showFinance && <td className={tdNum}><Money value={tot!.collected} /></td>}
                {showFinance && <td className={tdNum}><Money value={tot!.outstanding} /></td>}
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
