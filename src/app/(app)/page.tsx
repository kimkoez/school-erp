import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { db } from "@/lib/db";
import { getAssessmentBalancesBulk } from "@/modules/finance/balances";
import { Money, Stat } from "@/components/ui";

export default async function Home() {
  const actor = await requireActor("dashboard.home");
  const { t } = await getDict();
  const year = await db.academicYear.findFirst({ where: { status: "ACTIVE" }, orderBy: { startDate: "desc" } });
  const byType = year
    ? await db.enrollment.groupBy({ by: ["studentType"], where: { academicYearId: year.id, student: { status: "ACTIVE" } }, _count: true })
    : [];
  const count = (k: "DAY" | "BOARDING") => byType.find((x) => x.studentType === k)?._count ?? 0;
  const showFinance = can(actor, "dashboard.finance") || can(actor, "report.finance");
  let net = BigInt(0), paid = BigInt(0), outstanding = BigInt(0), pending = 0;
  if (showFinance && year) {
    const ids = (await db.studentFeeAssessment.findMany({ where: { enrollment: { academicYearId: year.id } }, select: { id: true } })).map((a) => a.id);
    for (const b of (await getAssessmentBalancesBulk(db, ids)).values()) {
      net += b.netFee;
      paid += b.netPaid;
      outstanding += b.outstanding;
    }
    pending = await db.payment.count({ where: { status: "PENDING_VERIFICATION" } });
  }
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">
        {t.home.title} {year && <span className="text-sm font-normal text-slate-500">· {t.student.academicYear} {year.code}</span>}
      </h1>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t.home.activeStudents} value={count("DAY") + count("BOARDING")} href="/students?status=ACTIVE" />
        <Stat label={t.home.day} value={count("DAY")} href="/students?type=DAY" />
        <Stat label={t.home.boarding} value={count("BOARDING")} href="/students?type=BOARDING" />
        {showFinance && <Stat label={t.home.pendingPayments} value={pending} />}
        {showFinance && <Stat label={t.home.netFees} value={<Money value={net} />} />}
        {showFinance && <Stat label={t.home.collected} value={<Money value={paid} />} />}
        {showFinance && <Stat label={t.home.outstanding} value={<Money value={outstanding} />} />}
      </div>
      <p className="text-xs text-slate-500">{t.home.note}</p>
    </div>
  );
}
