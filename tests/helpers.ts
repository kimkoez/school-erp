import { createDb, type Db } from "@/lib/db";
import { DEFAULT_ROLES, type Actor } from "@/modules/auth/permissions";
import { seedBaseData, createFinancialAccount, ensureFinancialYear, createSpecFeeSchedule } from "@/modules/setup/base-data";
import { activateFeeVersion } from "@/modules/finance/fees";

export const db: Db = createDb(process.env.DATABASE_URL);

export function actor(userId: string, role: keyof typeof DEFAULT_ROLES): Actor {
  return { userId, permissions: new Set(DEFAULT_ROLES[role].permissions) };
}
export const cashier = actor("u-cashier", "CASHIER");
export const cashier2 = actor("u-cashier2", "CASHIER");
export const manager = actor("u-manager", "FINANCE_MANAGER");
export const manager2 = actor("u-manager2", "FINANCE_MANAGER");
export const owner = actor("u-owner", "SCHOOL_OWNER");
export const auditor = actor("u-auditor", "AUDITOR");

export async function resetDb() {
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

export interface World {
  yearId: string;
  grades: Map<string, string>;
  cash: { id: string; glAccountId: string };
  kbzBank: { id: string; glAccountId: string };
  kbzPay: { id: string; glAccountId: string };
  methods: Map<string, string>;
}

/** Clean books: base data, FY 2026-27 (Apr–Mar) periods + Dec 2025 onward, AY 2026-2027, active spec fee schedule. */
export async function buildWorld(): Promise<World> {
  await resetDb();
  await seedBaseData(db);
  await ensureFinancialYear(db, "FY2026-27", "2026-04-01", "2027-03-31");
  await ensureFinancialYear(db, "FY2025-26", "2025-04-01", "2026-03-31");
  const year = await db.academicYear.create({
    data: { code: "2026-2027", startDate: new Date("2026-06-01"), endDate: new Date("2027-03-31"), status: "ACTIVE" },
  });
  const v = await createSpecFeeSchedule(db, year.id, "u-manager", new Date("2026-06-01"));
  await db.$transaction((tx) => activateFeeVersion(tx, owner, v.id));
  const cash = await createFinancialAccount(db, { name: "Main Cash", type: "CASH", code: "1101" });
  const kbzBank = await createFinancialAccount(db, { name: "KBZ Bank", type: "BANK", code: "1201", identifierMasked: "****1234" });
  const kbzPay = await createFinancialAccount(db, { name: "KBZPay Wallet", type: "WALLET", code: "1301" });
  return {
    yearId: year.id,
    grades: new Map((await db.grade.findMany()).map((g) => [g.code, g.id])),
    cash,
    kbzBank,
    kbzPay,
    methods: new Map((await db.paymentMethod.findMany()).map((m) => [m.code, m.id])),
  };
}

let seq = 0;
export async function enrollStudent(w: World, grade: string, type: "DAY" | "BOARDING", name = "ကျောင်းသား") {
  seq += 1;
  const s = await db.student.create({ data: { studentNo: `S${String(seq).padStart(5, "0")}`, nameMy: `${name} ${seq}`, nameEn: `Student ${seq}` } });
  const e = await db.enrollment.create({
    data: { studentId: s.id, academicYearId: w.yearId, gradeId: w.grades.get(grade)!, studentType: type, startDate: new Date("2026-06-01") },
  });
  return { student: s, enrollment: e };
}

export const k = (n: number) => BigInt(n);
