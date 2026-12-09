import "dotenv/config";
import { createDb } from "@/lib/db";
import { audit } from "@/modules/audit/audit";

/**
 * TEST SERVERS ONLY — wipe students and all money records made while testing, before real data goes in.
 *   pnpm admin:reset-test-data                       → dry run: prints what would be removed
 *   pnpm admin:reset-test-data --confirm --expect-students N
 *   pnpm admin:reset-test-data --payments-only [--confirm]   → keep students/fees/opening balances; remove only
 *     test payments, receipts, refunds, credit applications, slip images and their journals.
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
    if (process.argv.includes("--payments-only")) {
      const pay = await db.payment.count();
      const refunds = await db.refund.count();
      const credits = await db.creditApplication.count();
      console.log(`Payments-only mode: ${pay} payment(s), ${refunds} refund(s), ${credits} credit application(s) would be removed; students, fees and opening balances stay.`);
      if (!process.argv.includes("--confirm")) return console.log("Dry run only. Re-run with --payments-only --confirm.");
      await db.$transaction(async (tx) => {
        const ids = [
          ...(await tx.payment.findMany({ select: { journalEntryId: true, reversalJournalId: true } })).flatMap((p) => [p.journalEntryId, p.reversalJournalId]),
          ...(await tx.refund.findMany({ select: { journalEntryId: true } })).map((r) => r.journalEntryId),
          ...(await tx.creditApplication.findMany({ select: { journalEntryId: true } })).map((c) => c.journalEntryId),
        ].filter((x): x is string => !!x);
        await tx.$executeRawUnsafe(`TRUNCATE "payment_evidence", "receipts", "refunds", "credit_applications", "payment_allocations", "payment_tenders", "payments", "ocr_extractions"`);
        await tx.storedFile.deleteMany({ where: { purpose: "payment_evidence" } });
        // journals are append-only by row triggers: switch them off for this transaction only (DDL is transactional in PostgreSQL)
        await tx.$executeRawUnsafe(`ALTER TABLE journal_lines DISABLE TRIGGER USER`);
        await tx.$executeRawUnsafe(`ALTER TABLE journal_entries DISABLE TRIGGER USER`);
        if (ids.length) {
          await tx.journalLine.deleteMany({ where: { entryId: { in: ids } } });
          await tx.journalEntry.deleteMany({ where: { id: { in: ids } } });
        }
        await tx.$executeRawUnsafe(`ALTER TABLE journal_entries ENABLE TRIGGER USER`);
        await tx.$executeRawUnsafe(`ALTER TABLE journal_lines ENABLE TRIGGER USER`);
        await tx.$executeRawUnsafe(`DELETE FROM number_sequences WHERE key ~ '^(payment|receipt|refund):'`);
        await audit(tx, { userId: "system:shell", permissions: new Set() }, "test_data.reset_payments", "System", "test-data", { before: { payments: pay, refunds, credits, journals: ids.length } });
      });
      return console.log(`Done. Removed ${pay} payment(s) and their journals. Receipt/payment numbers restart at 1.`);
    }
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
