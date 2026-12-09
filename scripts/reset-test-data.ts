import "dotenv/config";
import { createDb } from "@/lib/db";
import { audit } from "@/modules/audit/audit";

/**
 * TEST SERVERS ONLY — wipe students and all money records made while testing, before real data goes in.
 *   pnpm admin:reset-test-data                       → dry run: prints what would be removed
 *   pnpm admin:reset-test-data --confirm --expect-students N
 * Keeps: users/roles, school details + logo, settings, academic/financial years, grades, fee schedules,
 * payment methods, receiving accounts, chart of accounts, staff tasks, audit log.
 * Removes: students, guardians, enrollments, fee assessments/adjustments, payments, receipts, refunds,
 * opening balances, slip images (DB rows), OCR cache, journals, import batches; resets ID/receipt counters.
 * Never runs when APP_ENV=production.
 * Refuses if any expense / other income / transfer / bank statement exists (those are not test-only here yet).
 * The journal tables are append-only by row triggers; TRUNCATE does not fire row triggers, which is why this
 * is a separate, audited, shell-only tool and never part of the app.
 */
const TABLES = [
  "payment_evidence", "receipts", "refunds", "credit_applications", "payment_allocations", "payment_tenders", "payments",
  "opening_balances", "installment_schedules", "fee_adjustments", "fee_assessment_lines", "student_fee_assessments",
  "enrollments", "student_guardians", "guardians", "students", "journal_lines", "journal_entries", "ocr_extractions",
  "import_batches", "cash_register_sessions",
];
const BLOCKERS = ["expenses", "other_incomes", "internal_transfers", "bank_statement_imports"];

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  if (process.env.APP_ENV === "production") throw new Error("Refused: APP_ENV=production. This tool is for test servers only.");
  const db = createDb();
  try {
    const count = async (t: string) => Number((await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM "${t}"`))[0].n);
    const counts: Record<string, number> = {};
    for (const t of [...TABLES, ...BLOCKERS]) counts[t] = await count(t);
    counts["stored_files (slips)"] = await db.storedFile.count({ where: { purpose: "payment_evidence" } });
    console.table(counts);
    const students = await db.student.findMany({ select: { studentNo: true, nameMy: true }, take: 20, orderBy: { studentNo: "asc" } });
    console.log("Students now:", students.map((s) => `${s.studentNo} ${s.nameMy}`).join(", ") || "(none)");
    const blocked = BLOCKERS.filter((t) => counts[t] > 0);
    if (blocked.length) throw new Error(`Refused: ${blocked.join(", ")} has data.`);
    if (!process.argv.includes("--confirm")) {
      console.log("Dry run only. Re-run with --confirm --expect-students <number of students shown above>.");
      return;
    }
    if (Number(arg("expect-students")) !== counts.students) throw new Error(`Refused: --expect-students must equal the current student count (${counts.students}).`);
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")}`); // no CASCADE: fails if anything else still points at these
      await tx.storedFile.deleteMany({ where: { purpose: "payment_evidence" } });
      await tx.$executeRawUnsafe(`DELETE FROM number_sequences WHERE key = 'student' OR key ~ '^(payment|receipt|journal|refund):'`);
      await audit(tx, { userId: "system:shell", permissions: new Set() }, "test_data.reset", "System", "test-data", { before: counts });
    });
    console.log(`Done. Removed ${counts.students} student(s) and ${counts.payments} payment(s). Counters reset.`);
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
