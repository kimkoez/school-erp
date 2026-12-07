import type { Tx } from "@/lib/db";
import { type Kyat, ZERO } from "@/lib/money";
import { DomainError } from "@/modules/common/errors";
import { getSetting } from "@/modules/setup/settings";
import { getAssessmentBalance } from "./balances";

export interface BoardingSplit {
  tuition: Kyat;
  dormitory: Kyat;
  method: "grade_day_fee";
  /** false until the school confirms the rule in Settings; reports must label the split as provisional */
  confirmed: boolean;
}

/**
 * Split a boarding package (which includes tuition) into tuition vs dormitory revenue.
 * Rule "grade_day_fee": tuition = day-student fee of the same grade; dormitory = package − tuition.
 * e.g. G10 boarding 5,000,000 → tuition 1,000,000 + dormitory 4,000,000.
 * If the package was discounted, both parts shrink proportionally (tuition rounded half-up, dormitory takes the
 * remainder so the parts always add up exactly). This discount treatment is a provisional assumption.
 */
export function splitBoardingAmount(netPackage: Kyat, grossPackage: Kyat, dayFee: Kyat): { tuition: Kyat; dormitory: Kyat } {
  if (grossPackage <= ZERO || netPackage < ZERO || dayFee < ZERO) throw new DomainError("BAD_AMOUNT", "Invalid amounts for boarding split");
  if (dayFee > grossPackage) throw new DomainError("BAD_SPLIT", "Day fee is larger than the boarding package");
  const num = dayFee * netPackage;
  let tuition = num / grossPackage;
  if ((num % grossPackage) * BigInt(2) >= grossPackage) tuition += BigInt(1);
  return { tuition, dormitory: netPackage - tuition };
}

/** Split for one boarding student's assessment, using the day rate from the same fee schedule version. */
export async function getBoardingSplit(tx: Tx, assessmentId: string): Promise<BoardingSplit | null> {
  const rule = await getSetting(tx, "fees.boardingRevenueSplit");
  if (!rule) return null;
  const a = await tx.studentFeeAssessment.findUniqueOrThrow({
    where: { id: assessmentId },
    include: { enrollment: true, lines: { include: { feeCategory: true } } },
  });
  if (a.enrollment.studentType !== "BOARDING" || !a.feeScheduleVersionId) return null;
  const pkg = a.lines.filter((l) => l.feeCategory.code === "BOARDING_PACKAGE").reduce((s, l) => s + l.amount, ZERO);
  if (pkg === ZERO) return null;
  const dayRate = await tx.feeScheduleRate.findFirst({
    where: { versionId: a.feeScheduleVersionId, gradeId: a.enrollment.gradeId, studentType: "DAY", feeCategory: { code: "TUITION" } },
  });
  if (!dayRate) throw new DomainError("NO_RATE", "No day-student rate for this grade to split the boarding package");
  const bal = await getAssessmentBalance(tx, assessmentId);
  const netPackage = pkg - bal.discounts + bal.increases;
  const setting = await tx.systemSetting.findUnique({ where: { key: "fees.boardingRevenueSplit" } });
  return { ...splitBoardingAmount(netPackage, pkg, dayRate.amount), method: rule.method, confirmed: setting?.confirmed ?? false };
}
