import { describe, it, expect, beforeEach } from "vitest";
import ExcelJS from "exceljs";
import { db, buildWorld, k, type World } from "../helpers";
import { getActorForUser } from "@/modules/auth/actor";
import type { Actor } from "@/modules/auth/permissions";
import {
  buildOpeningTemplate,
  previewOpeningImport,
  commitOpeningImport,
  cancelOpeningImport,
  type OpeningPreviewSummary,
  type RowError,
} from "@/modules/imports/opening-import";
import { getAssessmentBalance, getAssessmentBalancesBulk, getStudentCredit } from "@/modules/finance/balances";

let w: World;
let uploader: Actor;
let approver: Actor;

async function user(id: string, role: string) {
  const r = await db.role.findUniqueOrThrow({ where: { code: role } });
  await db.user.create({ data: { id, name: id, email: `${id}@example.test`, roles: { create: { roleId: r.id } } } });
  return getActorForUser(db, id);
}

beforeEach(async () => {
  w = await buildWorld();
  uploader = await user("imp-uploader", "SUPER_ADMIN");
  approver = await user("imp-owner", "SCHOOL_OWNER");
});

const HEADER = "student_no,name_my,name_en,grade,type,guardian_name,guardian_phone,guardian_relation,annual_fee,discount,discount_reason,paid_so_far,advance_credit,old_receipt_no";
const csv = (...lines: string[]) => Buffer.from([HEADER, ...lines].join("\n"), "utf8");
const preview = (data: Buffer, fileName = "opening.csv", asOfDate = "2026-12-01") =>
  previewOpeningImport(db, uploader, { fileName, data, academicYearId: w.yearId, asOfDate });

describe("opening balance import (spec §7, go-live mid-year)", () => {
  it("previews, then a second person commits: fees, discount, paid-so-far and credit all land, nothing counts as cash", async () => {
    const batch = await preview(
      csv(
        "A001,မောင်အောင်,Aung,G10,BOARDING,ဦးမြင့်,09 421 123 456,FATHER,5000000,0,,2000000,0,R-77",
        'A002,မမြ,Mya,G5,နေ့,ဦးမြင့်,+95 9421123456,အဖေ,,"100,000",sibling,"၅၀၀,၀၀၀",0,',
        "A003,မောင်ဘ,Ba,KG,DAY,,,,,0,,500000,200000,",
      ),
    );
    expect(batch.errorRows).toBe(0);
    const s = batch.summary as unknown as OpeningPreviewSummary;
    expect(s.totals).toMatchObject({ students: 3, newStudents: 3, netFees: "6000000", paidSoFar: "3000000", advanceCredit: "200000", outstanding: "3000000" });
    expect(await db.student.count()).toBe(0); // preview writes nothing but the batch

    await expect(commitOpeningImport(db, uploader, batch.id)).rejects.toThrow(); // uploader lacks import.approve / maker-checker
    const done = await commitOpeningImport(db, approver, batch.id);
    expect(done.status).toBe("committed");
    const rec = (done.summary as unknown as OpeningPreviewSummary).reconciliation!;
    expect(Object.values(rec).every((r) => r.ok)).toBe(true);

    const a1 = await db.student.findUniqueOrThrow({ where: { studentNo: "A001" }, include: { enrollments: { include: { assessment: true } }, guardians: true } });
    const a2 = await db.student.findUniqueOrThrow({ where: { studentNo: "A002" }, include: { enrollments: { include: { assessment: true } }, guardians: true } });
    const a3 = await db.student.findUniqueOrThrow({ where: { studentNo: "A003" }, include: { enrollments: { include: { assessment: true } } } });
    // siblings share one guardian (phone normalised)
    expect(a1.guardians[0].guardianId).toBe(a2.guardians[0].guardianId);
    expect(await db.guardian.count()).toBe(1);

    const b1 = await db.$transaction((tx) => getAssessmentBalance(tx, a1.enrollments[0].assessment!.id));
    expect([b1.netFee, b1.openingPaid, b1.paidAllocated, b1.outstanding]).toEqual([k(5_000_000), k(2_000_000), k(0), k(3_000_000)]);
    const b2 = await db.$transaction((tx) => getAssessmentBalance(tx, a2.enrollments[0].assessment!.id));
    expect([b2.discounts, b2.netFee, b2.netPaid, b2.outstanding]).toEqual([k(100_000), k(500_000), k(500_000), k(0)]);
    const b3 = await db.$transaction((tx) => getAssessmentBalance(tx, a3.enrollments[0].assessment!.id));
    expect(b3.outstanding).toBe(k(0));
    expect(await db.$transaction((tx) => getStudentCredit(tx, a3.id))).toBe(k(200_000));

    // the SQL twin agrees with the engine
    const ids = [a1, a2, a3].map((s) => s.enrollments[0].assessment!.id);
    const bulk = await getAssessmentBalancesBulk(db, ids);
    for (const id of ids) {
      const one = await db.$transaction((tx) => getAssessmentBalance(tx, id));
      expect(bulk.get(id)!.outstanding).toBe(one.outstanding);
      expect(bulk.get(id)!.netPaid).toBe(one.netPaid);
    }

    // never cash: no payments, and the opening journal hits Opening Balance Equity on the as-of date
    expect(await db.payment.count()).toBe(0);
    const ob = await db.openingBalance.findFirstOrThrow({ where: { studentId: a1.id } });
    expect(ob.oldReceiptRef).toBe("R-77");
    const je = await db.journalEntry.findUniqueOrThrow({ where: { id: ob.journalEntryId }, include: { lines: { include: { account: true } } } });
    expect(je.entryDate.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(je.lines.find((l) => l.debit > k(0))!.account.systemKey).toBe("OPENING_BALANCE_EQUITY");
    const cashLines = await db.journalLine.count({ where: { account: { code: { in: ["1101", "1201", "1301"] } } } });
    expect(cashLines).toBe(0);

    // committing twice, or re-importing the same students, cannot double count
    await expect(commitOpeningImport(db, approver, batch.id)).rejects.toThrow(/ALREADY|တင်ပြီး/);
    const again = await preview(csv("A001,မောင်အောင်,Aung,G10,BOARDING,,,,,0,,100000,0,"));
    expect(again.errorRows).toBe(1);
    expect((again.errors as unknown as RowError[])[0].message).toMatch(/Opening balance ထည့်ပြီးသား/);
  });

  it("reports every bad row and blocks the commit", async () => {
    const batch = await preview(
      csv(
        "B1,က,,G13,DAY,,,,,0,,0,0,",
        "B2,ခ,,G1,DAY,,,,,50000,,0,0,",
        "B3,ဂ,,G1,DAY,,,,,0,,600000,0,",
        "B3,ဃ,,G1,DAY,,,,,0,,0,0,",
        "B5,င,,G1,DAY,,,,400000,0,,abc,0,",
      ),
    );
    const errors = batch.errors as unknown as RowError[];
    const cols = errors.map((e) => `${e.row}:${e.column}`);
    expect(cols).toEqual(expect.arrayContaining(["2:grade", "3:discount_reason", "4:paid_so_far", "5:student_no", "6:annual_fee", "6:paid_so_far"]));
    expect([batch.okRows, batch.errorRows]).toEqual([0, 5]);
    await expect(commitOpeningImport(db, approver, batch.id)).rejects.toThrow(/ပြင်ပြီး/);
    await cancelOpeningImport(db, uploader, batch.id);
    expect((await db.importBatch.findUniqueOrThrow({ where: { id: batch.id } })).status).toBe("cancelled");
  });

  it("reads the downloadable Excel template", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildOpeningTemplate()) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Students")!;
    ws.getRow(2).getCell(1).value = "T001";
    ws.getRow(3).values = ["T002", "မောင်ချစ်", "", "G3", "DAY", new Date("2020-06-01"), "", "", "", "", 500000, 0, "", 250000];
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const batch = await preview(buf, "filled.xlsx");
    expect(batch.errorRows).toBe(0);
    const s = batch.summary as unknown as OpeningPreviewSummary;
    expect(s.rows.map((r) => [r.studentNo, r.paidSoFar, r.admissionDate ?? null])).toEqual([
      ["T001", "2000000", "2024-06-01"],
      ["T002", "250000", "2020-06-01"],
    ]);
  });

  it("rejects an as-of date outside the year or in a closed period", async () => {
    await expect(preview(csv("C1,က,,G1,DAY,,,,,0,,0,0,"), "x.csv", "2027-06-01")).rejects.toThrow(/ပညာသင်နှစ်/);
  });
});
