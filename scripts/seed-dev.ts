import "dotenv/config";
import { createDb } from "@/lib/db";
import { DEFAULT_ROLES } from "@/modules/auth/permissions";
import { seedBaseData, ensureFinancialYear, createSpecFeeSchedule, createFinancialAccount } from "@/modules/setup/base-data";
import { activateFeeVersion } from "@/modules/finance/fees";

/**
 * DEVELOPMENT ONLY: academic year 2026-2027, financial periods, active fee schedule (spec §8 rates), 3 money accounts.
 * Refuses to run in production. The full 1,500-student demo dataset comes later (spec §43).
 */
if (process.env.NODE_ENV === "production" || process.env.APP_ENV === "production") {
  console.error("Refusing to seed development data in production.");
  process.exit(1);
}

async function main() {
  const db = createDb();
  try {
    await seedBaseData(db);
    await ensureFinancialYear(db, "FY2026-27", "2026-04-01", "2027-03-31");
    const year = await db.academicYear.upsert({
      where: { code: "2026-2027" },
      create: { code: "2026-2027", startDate: new Date("2026-06-01"), endDate: new Date("2027-03-31"), status: "ACTIVE" },
      update: {},
    });
    if (!(await db.feeScheduleVersion.findFirst({ where: { status: "ACTIVE", feeSchedule: { academicYearId: year.id } } }))) {
      const v = await createSpecFeeSchedule(db, year.id, "system:dev-seed", new Date("2026-06-01"));
      await db.$transaction((tx) =>
        activateFeeVersion(tx, { userId: "system:dev-seed-approver", permissions: new Set(DEFAULT_ROLES.SCHOOL_OWNER.permissions) }, v.id),
      );
    }
    if ((await db.financialAccount.count()) === 0) {
      await createFinancialAccount(db, { name: "Main Cash", type: "CASH", code: "1101" });
      await createFinancialAccount(db, { name: "KBZ Bank", type: "BANK", code: "1201", identifierMasked: "****0000" });
      await createFinancialAccount(db, { name: "KBZPay Wallet", type: "WALLET", code: "1301" });
    }
    console.log("Development data ready (academic year 2026-2027).");
  } finally {
    await db.$disconnect();
  }
}
main();
