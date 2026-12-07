import type { Db, Tx } from "@/lib/db";
import type { Kyat } from "@/lib/money";
import { getAssessmentBalancesBulk } from "./balances";
import { splitBoardingAmount } from "./boarding-split";

export interface GradeFeeRow {
  gradeId: string;
  gradeCode: string;
  nameMy: string;
  nameEn: string;
  /** annual rate from the ACTIVE fee version (null = no rate set) */
  dayFee: Kyat | null;
  boardingFee: Kyat | null;
  /** boarding package minus the same-grade day fee (owner rule, provisional) */
  dormitoryPortion: Kyat | null;
  dayStudents: number;
  boardingStudents: number;
  /** sums over posted assessments of this grade (derived by the single balance engine) */
  netFees: Kyat;
  collected: Kyat;
  outstanding: Kyat;
}

export interface FeeDashboard {
  versionNo: number | null;
  effectiveFrom: Date | null;
  rows: GradeFeeRow[];
  totals: { dayStudents: number; boardingStudents: number; netFees: Kyat; collected: Kyat; outstanding: Kyat };
}

const zero = BigInt(0);

/**
 * Per-grade fee table for the Home dashboard: current annual rates (day / boarding)
 * plus expected, collected and outstanding amounts for the academic year.
 * Read-only; amounts come from the active fee version and getAssessmentBalancesBulk.
 */
export async function getFeeDashboard(db: Db | Tx, academicYearId: string): Promise<FeeDashboard> {
  const grades = await db.grade.findMany({ orderBy: { sortOrder: "asc" } });
  const version = await db.feeScheduleVersion.findFirst({
    where: { status: "ACTIVE", feeSchedule: { academicYearId } },
    orderBy: { effectiveFrom: "desc" },
    include: { rates: { include: { feeCategory: { select: { code: true } } } } },
  });

  const rate = (gradeId: string, type: "DAY" | "BOARDING") => {
    const code = type === "DAY" ? "TUITION" : "BOARDING_PACKAGE";
    const r = version?.rates.find((x) => x.gradeId === gradeId && x.studentType === type && x.feeCategory.code === code);
    return r ? r.amount : null;
  };

  const counts = await db.enrollment.groupBy({
    by: ["gradeId", "studentType"],
    where: { academicYearId, student: { status: "ACTIVE" } },
    _count: true,
  });
  const count = (gradeId: string, type: "DAY" | "BOARDING") =>
    counts.find((c) => c.gradeId === gradeId && c.studentType === type)?._count ?? 0;

  const assessments = await db.studentFeeAssessment.findMany({
    where: { enrollment: { academicYearId } },
    select: { id: true, enrollment: { select: { gradeId: true } } },
  });
  const balances = assessments.length ? await getAssessmentBalancesBulk(db, assessments.map((a) => a.id)) : new Map();
  const agg = new Map<string, { net: Kyat; paid: Kyat; out: Kyat }>();
  for (const a of assessments) {
    const b = balances.get(a.id);
    if (!b) continue;
    const g = agg.get(a.enrollment.gradeId) ?? { net: zero, paid: zero, out: zero };
    g.net += b.netFee;
    g.paid += b.netPaid;
    g.out += b.outstanding;
    agg.set(a.enrollment.gradeId, g);
  }

  const rows: GradeFeeRow[] = grades.map((g) => {
    const day = rate(g.id, "DAY");
    const boarding = rate(g.id, "BOARDING");
    const a = agg.get(g.id);
    return {
      gradeId: g.id,
      gradeCode: g.code,
      nameMy: g.nameMy,
      nameEn: g.nameEn,
      dayFee: day,
      boardingFee: boarding,
      dormitoryPortion: day !== null && boarding !== null && boarding > zero && day <= boarding ? splitBoardingAmount(boarding, boarding, day).dormitory : null,
      dayStudents: count(g.id, "DAY"),
      boardingStudents: count(g.id, "BOARDING"),
      netFees: a?.net ?? zero,
      collected: a?.paid ?? zero,
      outstanding: a?.out ?? zero,
    };
  });

  return {
    versionNo: version?.versionNo ?? null,
    effectiveFrom: version?.effectiveFrom ?? null,
    rows,
    totals: rows.reduce(
      (t, r) => ({
        dayStudents: t.dayStudents + r.dayStudents,
        boardingStudents: t.boardingStudents + r.boardingStudents,
        netFees: t.netFees + r.netFees,
        collected: t.collected + r.collected,
        outstanding: t.outstanding + r.outstanding,
      }),
      { dayStudents: 0, boardingStudents: 0, netFees: zero, collected: zero, outstanding: zero },
    ),
  };
}
