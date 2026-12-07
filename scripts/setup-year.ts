import "dotenv/config";
import { createDb } from "@/lib/db";
import { ensureFinancialYear, createSpecFeeSchedule, seedBaseData } from "@/modules/setup/base-data";
import { activateFeeVersion } from "@/modules/finance/fees";
import { getActorForUser } from "@/modules/auth/actor";
import { requirePermission } from "@/modules/auth/permissions";

/**
 * Production-safe setup of one academic year from the server shell:
 * academic year (ACTIVE), financial year + monthly periods, and the annual fee schedule from the
 * owner's spec (§8) as version 1, activated by a real user who holds fee.schedule.approve (maker-checker:
 * the version is created by "system:setup", approved by that user).
 *   pnpm year:setup --code 2026-2027 --start 2026-06-01 --end 2027-03-31 \
 *     --fy-code FY2026-27 --fy-start 2026-04-01 --fy-end 2027-03-31 --approver-email owner@school.example
 * Re-running is safe: existing year / periods / active schedule are kept.
 */
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const need = (n: string) => arg(n) ?? (() => { throw new Error(`--${n} is required`); })();
  const code = need("code"), start = need("start"), end = need("end");
  const fyCode = need("fy-code"), fyStart = need("fy-start"), fyEnd = need("fy-end");
  const approverEmail = need("approver-email").toLowerCase();
  const db = createDb();
  try {
    await seedBaseData(db);
    // Check the approver first so a failed run leaves nothing half-done.
    const approver = await db.user.findUnique({ where: { email: approverEmail } });
    if (!approver) throw new Error(`No user with email ${approverEmail}`);
    const actor = await getActorForUser(db, approver.id);
    requirePermission(actor, "fee.schedule.approve");
    await ensureFinancialYear(db, fyCode, fyStart, fyEnd);
    const year = await db.academicYear.upsert({
      where: { code },
      create: { code, startDate: new Date(`${start}T00:00:00Z`), endDate: new Date(`${end}T00:00:00Z`), status: "ACTIVE" },
      update: {},
    });
    const active = await db.feeScheduleVersion.findFirst({ where: { status: "ACTIVE", feeSchedule: { academicYearId: year.id } } });
    if (active) {
      console.log(`Academic year ${code} already has active fee schedule version ${active.versionNo}; nothing changed.`);
      return;
    }
    const v = await createSpecFeeSchedule(db, year.id, "system:setup", new Date(`${start}T00:00:00Z`));
    await db.$transaction((tx) => activateFeeVersion(tx, actor, v.id));
    console.log(`Academic year ${code} is active with fee schedule version ${v.versionNo} (approved by ${approverEmail}).`);
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
