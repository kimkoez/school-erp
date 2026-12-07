import type { Db } from "@/lib/db";
import { PERMISSIONS, DEFAULT_ROLES } from "@/modules/auth/permissions";
import { SYS } from "@/modules/accounting/accounts";

/**
 * Reference data every installation needs (idempotent upserts). Safe for production: contains no students,
 * no money, no demo data. Demo data lives in prisma/seed-demo.ts and refuses to run when NODE_ENV=production.
 */

export const GRADES = ["KG", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8", "G9", "G10", "G11", "G12"] as const;

/** Spec §8 — annual fees in MMK. Boarding amount assumed to INCLUDE day tuition (setting fees.boardingIncludesTuition). */
export const SPEC_ANNUAL_FEES: Record<(typeof GRADES)[number], { day: number; boarding: number }> = {
  KG: { day: 500_000, boarding: 4_000_000 },
  G1: { day: 500_000, boarding: 4_000_000 },
  G2: { day: 500_000, boarding: 4_000_000 },
  G3: { day: 500_000, boarding: 4_000_000 },
  G4: { day: 500_000, boarding: 4_000_000 },
  G5: { day: 600_000, boarding: 4_500_000 },
  G6: { day: 700_000, boarding: 4_500_000 },
  G7: { day: 700_000, boarding: 4_500_000 },
  G8: { day: 700_000, boarding: 4_500_000 },
  G9: { day: 800_000, boarding: 5_000_000 },
  G10: { day: 1_000_000, boarding: 5_000_000 },
  G11: { day: 1_000_000, boarding: 5_000_000 },
  G12: { day: 1_200_000, boarding: 6_500_000 },
};

type Coa = { code: string; nameEn: string; nameMy: string; type: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE"; systemKey?: string };
export const CHART_OF_ACCOUNTS: Coa[] = [
  { code: "1100", nameEn: "Cash on hand", nameMy: "လက်ဝယ်ငွေသား", type: "ASSET" },
  { code: "1200", nameEn: "Bank accounts", nameMy: "ဘဏ်စာရင်းများ", type: "ASSET" },
  { code: "1300", nameEn: "Mobile wallets", nameMy: "မိုဘိုင်းပိုက်ဆံအိတ်များ", type: "ASSET" },
  { code: "1400", nameEn: "Accounts receivable – students", nameMy: "ကျောင်းသားများထံမှ ရရန်ငွေ", type: "ASSET", systemKey: SYS.AR_STUDENTS },
  { code: "1700", nameEn: "Fixed assets", nameMy: "ပုံသေပိုင်ဆိုင်မှု", type: "ASSET" },
  { code: "2100", nameEn: "Accounts payable", nameMy: "ပေးရန်ငွေ", type: "LIABILITY", systemKey: SYS.ACCOUNTS_PAYABLE },
  { code: "2200", nameEn: "Student advances & credits", nameMy: "ကျောင်းသားကြိုတင်ငွေ/ပိုငွေ", type: "LIABILITY", systemKey: SYS.STUDENT_ADVANCES },
  { code: "2300", nameEn: "Deferred tuition revenue", nameMy: "ကြိုတင်ရ ကျောင်းလခဝင်ငွေ", type: "LIABILITY", systemKey: SYS.DEFERRED_TUITION },
  { code: "2310", nameEn: "Deferred boarding package revenue", nameMy: "ကြိုတင်ရ အဆောင်လခဝင်ငွေ", type: "LIABILITY", systemKey: SYS.DEFERRED_BOARDING },
  { code: "2320", nameEn: "Deferred other fee revenue", nameMy: "ကြိုတင်ရ အခြားကြေးဝင်ငွေ", type: "LIABILITY", systemKey: SYS.DEFERRED_OTHER_FEES },
  { code: "3000", nameEn: "Owner's equity", nameMy: "ပိုင်ရှင်အရင်းအနှီး", type: "EQUITY" },
  { code: "3900", nameEn: "Opening balance equity", nameMy: "အဖွင့်လက်ကျန် အရင်းအနှီး", type: "EQUITY", systemKey: SYS.OPENING_BALANCE_EQUITY },
  { code: "4100", nameEn: "Tuition revenue", nameMy: "ကျောင်းလခဝင်ငွေ", type: "REVENUE", systemKey: SYS.TUITION_REVENUE },
  { code: "4200", nameEn: "Boarding revenue", nameMy: "အဆောင်ဝင်ငွေ", type: "REVENUE", systemKey: SYS.BOARDING_REVENUE },
  { code: "4300", nameEn: "Other fee revenue", nameMy: "အခြားကြေးဝင်ငွေ", type: "REVENUE", systemKey: SYS.OTHER_FEE_REVENUE },
  { code: "4900", nameEn: "Other income", nameMy: "အခြားဝင်ငွေ", type: "REVENUE", systemKey: SYS.OTHER_REVENUE },
  { code: "5100", nameEn: "Teacher salaries", nameMy: "ဆရာ/ဆရာမ လစာ", type: "EXPENSE" },
  { code: "5110", nameEn: "Office staff salaries", nameMy: "ရုံးဝန်ထမ်းလစာ", type: "EXPENSE" },
  { code: "5120", nameEn: "Other staff salaries", nameMy: "အခြားဝန်ထမ်းလစာ", type: "EXPENSE" },
  { code: "5200", nameEn: "Dormitory food", nameMy: "အဆောင်စားသောက်စရိတ်", type: "EXPENSE" },
  { code: "5300", nameEn: "Utilities", nameMy: "မီတာ/ရေ/အင်တာနက်", type: "EXPENSE" },
  { code: "5400", nameEn: "Rent", nameMy: "ငှားရမ်းခ", type: "EXPENSE" },
  { code: "5500", nameEn: "Transport & fuel", nameMy: "ကျောင်းကားနှင့် ဆီဖိုး", type: "EXPENSE" },
  { code: "5600", nameEn: "Teaching & office supplies", nameMy: "စာသင်/ရုံးသုံးပစ္စည်း", type: "EXPENSE" },
  { code: "5700", nameEn: "Repairs, cleaning & security", nameMy: "ပြုပြင်/သန့်ရှင်းရေး/လုံခြုံရေး", type: "EXPENSE" },
  { code: "5800", nameEn: "Marketing", nameMy: "Marketing စရိတ်", type: "EXPENSE" },
  { code: "5850", nameEn: "Taxes & fees", nameMy: "အခွန်နှင့် အခကြေးငွေ", type: "EXPENSE" },
  { code: "5900", nameEn: "Bank charges", nameMy: "ဘဏ်ဝန်ဆောင်ခ", type: "EXPENSE", systemKey: SYS.BANK_CHARGES },
  { code: "5950", nameEn: "Cash over / short", nameMy: "ငွေသားပို/လို", type: "EXPENSE", systemKey: SYS.CASH_OVER_SHORT },
  { code: "5990", nameEn: "Other expenses", nameMy: "အခြားအသုံးစရိတ်", type: "EXPENSE" },
];

const FEE_CATEGORIES = [
  { code: "TUITION", nameMy: "ကျောင်းလခ", nameEn: "Tuition", assess: SYS.DEFERRED_TUITION, revenue: SYS.TUITION_REVENUE },
  { code: "BOARDING_PACKAGE", nameMy: "အဆောင်လခ (ကျောင်းလခပါ)", nameEn: "Boarding package (incl. tuition)", assess: SYS.DEFERRED_BOARDING, revenue: SYS.BOARDING_REVENUE },
  { code: "ADMISSION", nameMy: "ကျောင်းအပ်နှံခ", nameEn: "Admission fee", assess: SYS.DEFERRED_OTHER_FEES, revenue: SYS.OTHER_FEE_REVENUE },
  { code: "BOOKS", nameMy: "စာအုပ်ဖိုး", nameEn: "Books", assess: SYS.DEFERRED_OTHER_FEES, revenue: SYS.OTHER_FEE_REVENUE },
  { code: "UNIFORM", nameMy: "ကျောင်းဝတ်စုံဖိုး", nameEn: "Uniform", assess: SYS.DEFERRED_OTHER_FEES, revenue: SYS.OTHER_FEE_REVENUE },
  { code: "BUS", nameMy: "ကျောင်းကားခ", nameEn: "School bus", assess: SYS.DEFERRED_OTHER_FEES, revenue: SYS.OTHER_FEE_REVENUE },
  { code: "EXAM", nameMy: "စာမေးပွဲကြေး", nameEn: "Exam fee", assess: SYS.DEFERRED_OTHER_FEES, revenue: SYS.OTHER_FEE_REVENUE },
  { code: "EXTRA_CLASS", nameMy: "အပိုဆောင်းသင်တန်းကြေး", nameEn: "Extra classes", assess: SYS.DEFERRED_OTHER_FEES, revenue: SYS.OTHER_FEE_REVENUE },
  { code: "OTHER", nameMy: "အခြားဝန်ဆောင်ခ", nameEn: "Other service fee", assess: SYS.DEFERRED_OTHER_FEES, revenue: SYS.OTHER_FEE_REVENUE },
];

export const PAYMENT_METHODS = [
  { code: "CASH", nameMy: "ငွေသား", nameEn: "Cash", kind: "CASH", requiresReference: false },
  { code: "KBZPAY", nameMy: "KBZPay", nameEn: "KBZPay", kind: "WALLET", requiresReference: true },
  { code: "WAVEPAY", nameMy: "WavePay", nameEn: "WavePay", kind: "WALLET", requiresReference: true },
  { code: "AYAPAY", nameMy: "AYA Pay", nameEn: "AYA Pay", kind: "WALLET", requiresReference: true },
  { code: "CBPAY", nameMy: "CB Pay", nameEn: "CB Pay", kind: "WALLET", requiresReference: true },
  { code: "KBZ_MBANKING", nameMy: "KBZ Mobile Banking", nameEn: "KBZ Mobile Banking", kind: "BANK", requiresReference: true },
  { code: "AYA_MBANKING", nameMy: "AYA Mobile Banking", nameEn: "AYA Mobile Banking", kind: "BANK", requiresReference: true },
  { code: "CB_MBANKING", nameMy: "CB Mobile Banking", nameEn: "CB Mobile Banking", kind: "BANK", requiresReference: true },
  { code: "BANK_TRANSFER", nameMy: "ဘဏ်လွှဲ", nameEn: "Bank transfer", kind: "BANK", requiresReference: true },
  { code: "CHEQUE", nameMy: "ချက်လက်မှတ်", nameEn: "Cheque", kind: "CHEQUE", requiresReference: true },
  { code: "OTHER", nameMy: "အခြား", nameEn: "Other", kind: "OTHER", requiresReference: false },
] as const;

const COST_CENTERS = [
  { code: "DAY_SCHOOL", nameMy: "နေ့ကျောင်း", nameEn: "Day School" },
  { code: "DORMITORY", nameMy: "အဆောင်", nameEn: "Dormitory" },
  { code: "GENERAL_ADMIN", nameMy: "အထွေထွေစီမံ", nameEn: "General Administration" },
  { code: "SHARED", nameMy: "ပူးတွဲလုပ်ငန်း", nameEn: "Shared Operations" },
];

const EXPENSE_CATEGORIES: { code: string; nameMy: string; nameEn: string; gl: string; payroll?: boolean; cc?: string }[] = [
  { code: "SALARY_TEACHER", nameMy: "ဆရာ၊ ဆရာမများ၏ လစာ", nameEn: "Teacher salaries", gl: "5100", payroll: true },
  { code: "SALARY_OFFICE", nameMy: "ရုံးဝန်ထမ်းများ၏ လစာ", nameEn: "Office staff salaries", gl: "5110", payroll: true },
  { code: "SALARY_OTHER", nameMy: "အခြားဝန်ထမ်းများ၏ လစာ", nameEn: "Other staff salaries", gl: "5120", payroll: true },
  { code: "DORM_FOOD", nameMy: "အဆောင်အစားအသောက်စရိတ်", nameEn: "Dormitory meals", gl: "5200", cc: "DORMITORY" },
  { code: "GROCERIES", nameMy: "ဆန်၊ ဆီနှင့် စားသောက်ကုန်", nameEn: "Rice, oil & groceries", gl: "5200", cc: "DORMITORY" },
  { code: "ELECTRICITY", nameMy: "လျှပ်စစ်မီတာခ", nameEn: "Electricity", gl: "5300", cc: "SHARED" },
  { code: "WATER", nameMy: "ရေဖိုး", nameEn: "Water", gl: "5300", cc: "SHARED" },
  { code: "INTERNET", nameMy: "Internet ဖိုး", nameEn: "Internet", gl: "5300", cc: "SHARED" },
  { code: "RENT", nameMy: "အဆောက်အအုံငှားရမ်းခ", nameEn: "Building rent", gl: "5400", cc: "SHARED" },
  { code: "BUS_EXPENSE", nameMy: "ကျောင်းကားအသုံးစရိတ်", nameEn: "School bus", gl: "5500" },
  { code: "FUEL", nameMy: "လောင်စာဆီဖိုး", nameEn: "Fuel", gl: "5500" },
  { code: "TEACHING_MATERIALS", nameMy: "စာသင်ထောက်ကူပစ္စည်း", nameEn: "Teaching materials", gl: "5600", cc: "DAY_SCHOOL" },
  { code: "OFFICE_SUPPLIES", nameMy: "ရုံးသုံးပစ္စည်း", nameEn: "Office supplies", gl: "5600", cc: "GENERAL_ADMIN" },
  { code: "CLEANING", nameMy: "သန့်ရှင်းရေးစရိတ်", nameEn: "Cleaning", gl: "5700", cc: "SHARED" },
  { code: "SECURITY", nameMy: "လုံခြုံရေးစရိတ်", nameEn: "Security", gl: "5700", cc: "SHARED" },
  { code: "MAINTENANCE", nameMy: "ပြုပြင်ထိန်းသိမ်းစရိတ်", nameEn: "Repairs & maintenance", gl: "5700", cc: "SHARED" },
  { code: "MARKETING", nameMy: "Marketing စရိတ်", nameEn: "Marketing", gl: "5800", cc: "GENERAL_ADMIN" },
  { code: "FURNITURE_EQUIPMENT", nameMy: "Furniture နှင့် Equipment", nameEn: "Furniture & equipment", gl: "1700" },
  { code: "TAXES_FEES", nameMy: "အခွန်နှင့် အခြားအခကြေးငွေ", nameEn: "Taxes & fees", gl: "5850", cc: "GENERAL_ADMIN" },
  { code: "OTHER", nameMy: "အခြားအသုံးစရိတ်", nameEn: "Other", gl: "5990" },
];

export async function seedBaseData(db: Db) {
  for (const [code, description] of Object.entries(PERMISSIONS))
    await db.permission.upsert({ where: { code }, create: { code, description }, update: { description } });
  for (const [code, r] of Object.entries(DEFAULT_ROLES)) {
    const role = await db.role.upsert({
      where: { code },
      create: { code, nameMy: r.nameMy, nameEn: r.nameEn, isSystem: true },
      update: { nameMy: r.nameMy, nameEn: r.nameEn },
    });
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    await db.rolePermission.createMany({ data: [...new Set(r.permissions)].map((p) => ({ roleId: role.id, permissionCode: p })) });
  }
  for (const a of CHART_OF_ACCOUNTS)
    await db.chartOfAccount.upsert({ where: { code: a.code }, create: a, update: { nameEn: a.nameEn, nameMy: a.nameMy } });
  const coa = new Map((await db.chartOfAccount.findMany()).map((a) => [a.systemKey ?? a.code, a.id]));
  for (const f of FEE_CATEGORIES)
    await db.feeCategory.upsert({
      where: { code: f.code },
      create: { code: f.code, nameMy: f.nameMy, nameEn: f.nameEn, assessmentAccountId: coa.get(f.assess)!, revenueAccountId: coa.get(f.revenue)! },
      update: {},
    });
  for (const m of PAYMENT_METHODS) await db.paymentMethod.upsert({ where: { code: m.code }, create: m, update: {} });
  for (const c of COST_CENTERS) await db.costCenter.upsert({ where: { code: c.code }, create: c, update: {} });
  const cc = new Map((await db.costCenter.findMany()).map((c) => [c.code, c.id]));
  for (const e of EXPENSE_CATEGORIES)
    await db.expenseCategory.upsert({
      where: { code: e.code },
      create: { code: e.code, nameMy: e.nameMy, nameEn: e.nameEn, glAccountId: coa.get(e.gl)!, isPayroll: !!e.payroll, defaultCostCenterId: e.cc ? cc.get(e.cc) : null },
      update: {},
    });
  for (const [i, code] of GRADES.entries())
    await db.grade.upsert({
      where: { code },
      create: { code, sortOrder: i, nameEn: code === "KG" ? "Kindergarten" : `Grade ${code.slice(1)}`, nameMy: code === "KG" ? "သူငယ်တန်း" : `Grade ${code.slice(1)}` },
      update: {},
    });
  if (!(await db.school.findFirst())) await db.school.create({ data: { nameMy: "ကျောင်းအမည် (Settings တွင် ပြင်ပါ)", nameEn: "School name (set in Settings)" } });
}

/** Create a cash/bank/wallet account together with its own GL sub-account. */
export async function createFinancialAccount(
  db: Db,
  input: { name: string; type: "CASH" | "BANK" | "WALLET"; code: string; identifierMasked?: string; methodCode?: string },
) {
  const parent = await db.chartOfAccount.findUniqueOrThrow({ where: { code: input.type === "CASH" ? "1100" : input.type === "BANK" ? "1200" : "1300" } });
  const gl = await db.chartOfAccount.create({
    data: { code: input.code, nameEn: input.name, nameMy: input.name, type: "ASSET", parentId: parent.id },
  });
  const method = await db.paymentMethod.findUnique({ where: { code: input.methodCode ?? (input.type === "CASH" ? "CASH" : input.type === "BANK" ? "BANK_TRANSFER" : "KBZPAY") } });
  return db.financialAccount.create({
    data: { name: input.name, type: input.type, glAccountId: gl.id, identifierMasked: input.identifierMasked, defaultMethodId: method?.id },
  });
}

/** Monthly periods for a financial year (default Apr–Mar until the school confirms; see setting finance.fiscalYear). */
export async function ensureFinancialYear(db: Db, code: string, start: string, end: string) {
  const fy = await db.financialYear.upsert({
    where: { code },
    create: { code, startDate: new Date(`${start}T00:00:00Z`), endDate: new Date(`${end}T00:00:00Z`) },
    update: {},
  });
  let d = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (d <= last) {
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const pcode = `${y}-${String(m + 1).padStart(2, "0")}`;
    const pend = new Date(Date.UTC(y, m + 1, 0));
    await db.financialPeriod.upsert({ where: { code: pcode }, create: { code: pcode, financialYearId: fy.id, startDate: d, endDate: pend }, update: {} });
    d = new Date(Date.UTC(y, m + 1, 1));
  }
  return fy;
}

/** Fee schedule for an academic year using the spec §8 table. Returns a DRAFT version (needs activation by a checker). */
export async function createSpecFeeSchedule(db: Db, academicYearId: string, createdBy: string, effectiveFrom: Date) {
  const sched = await db.feeSchedule.upsert({
    where: { academicYearId_name: { academicYearId, name: "Annual fees" } },
    create: { academicYearId, name: "Annual fees" },
    update: {},
  });
  const count = await db.feeScheduleVersion.count({ where: { feeScheduleId: sched.id } });
  const grades = new Map((await db.grade.findMany()).map((g) => [g.code, g.id]));
  const tuition = await db.feeCategory.findUniqueOrThrow({ where: { code: "TUITION" } });
  const boarding = await db.feeCategory.findUniqueOrThrow({ where: { code: "BOARDING_PACKAGE" } });
  return db.feeScheduleVersion.create({
    data: {
      feeScheduleId: sched.id,
      versionNo: count + 1,
      effectiveFrom,
      createdBy,
      rates: {
        create: GRADES.flatMap((g) => [
          { gradeId: grades.get(g)!, studentType: "DAY" as const, feeCategoryId: tuition.id, amount: BigInt(SPEC_ANNUAL_FEES[g].day) },
          { gradeId: grades.get(g)!, studentType: "BOARDING" as const, feeCategoryId: boarding.id, amount: BigInt(SPEC_ANNUAL_FEES[g].boarding) },
        ]),
      },
    },
  });
}
