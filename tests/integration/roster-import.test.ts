import { describe, it, expect, beforeEach } from "vitest";
import ExcelJS from "exceljs";
import { db, buildWorld, actor, type World } from "../helpers";
import { previewRosterImport, commitRosterImport } from "@/modules/imports/roster-import";
import { previewOpeningImport, commitOpeningImport } from "@/modules/imports/opening-import";
import type { RosterSummary } from "@/modules/imports/roster-import";

let w: World;
const sa = actor("u-sa", "SUPER_ADMIN");
beforeEach(async () => {
  w = await buildWorld();
  await db.user.create({ data: { id: "u-sa", name: "sa", email: "sa@example.test" } });
});

/** Same layout as the school's register: two title rows, header, sub-header, then students. */
async function registerFile(sheets: Record<string, (string | number | null)[][]>) {
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = wb.addWorksheet(name);
    ws.addRow(["၂၀၂၆ -၂၀၂၇ ပညာသင်နှစ် စာရင်း"]);
    ws.addRow(["မြို့နယ်"]);
    ws.addRow(["စဉ်", "ကျောင်းအမည်", "အတန်း", "ကျောင်းဝင် အမှတ်", "ခုံအမှတ်", "အမည်", "အဘအမည်", "ယခင်တက်ရောက်ခဲ့သော", null, "ကျား/မ", "မှတ်ချက်"]);
    ws.addRow([null, null, "အတန်း", null, null, "အမည်", "အဘအမည်", "ကျောင်းအမည်", "မြို့နယ်"]); // merged header cells repeat in the sub-header row
    for (const r of rows) ws.addRow(r);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("student list import from the school's register workbook", () => {
  it("reads every grade sheet, flags missing/duplicate admission numbers, creates students once, then opening import can set boarding", async () => {
    const file = await registerFile({
      KG: [[1, "School", "KG", 1863, "KG-၁", "မောင်ဖြိုး", "ဦးခင်မောင်", null, null, "ကျား"], [2, "School", "KG", null, "KG-2", "‌မမြ", "ဦးလှ", null, null, "မ"]],
      "G 3": [[1, "School", "G 3", "997", "တ-၁", "မောင်မြတ်", "ဦးမင်း", null, null, "ကျား"]],
      "G 11": [[1, "School", "G 11", "၉၉၇", "ဆယ့်-1", "မောင်ပြည့်", "ဦးစုံ", null, null, "ကျား"], [2, "School", "G 13", 5, "x", "မောင်မှား", "ဦး", null, null, "ကျား"]],
    });
    const b = await previewRosterImport(db, sa, { fileName: "list.xlsx", data: file, academicYearId: w.yearId });
    const s = b.summary as unknown as RosterSummary;
    expect(s.byGrade).toEqual({ KG: 2, G3: 1, G11: 1 });
    expect(s.missingAdmissionNo).toBe(1);
    expect(s.duplicateAdmissionNos.map((d) => d.admissionNo)).toEqual(["997"]); // Myanmar digits normalised
    expect(b.errorRows).toBe(1); // G 13
    expect(s.rows.find((r) => r.admissionNo === null)!.nameMy).toBe("မမြ"); // zero-width char removed

    expect(await commitRosterImport(db, sa, b.id)).toEqual({ created: 4, skipped: 0 });
    const kg = await db.student.findFirstOrThrow({ where: { admissionNo: "1863" }, include: { guardians: { include: { guardian: true } }, enrollments: { include: { grade: true } } } });
    expect([kg.gender, kg.guardians[0].guardian.nameMy, kg.guardians[0].relationship, kg.enrollments[0].grade.code, kg.enrollments[0].studentType]).toEqual(["MALE", "ဦးခင်မောင်", "FATHER", "KG", "DAY"]);
    expect(await db.studentFeeAssessment.count()).toBe(0); // no money yet

    // Uploading the same file again adds nobody.
    const again = await previewRosterImport(db, sa, { fileName: "list.xlsx", data: file, academicYearId: w.yearId });
    expect((again.summary as unknown as RosterSummary).newCount).toBe(0);

    // Later fee data: the opening import may switch the provisional DAY enrollment to BOARDING (no fee assessed yet).
    const ob = new ExcelJS.Workbook();
    const ws = ob.addWorksheet("Students");
    ws.addRow(["student_no", "name_my", "grade", "type", "paid_so_far"]);
    ws.addRow([kg.studentNo, kg.nameMy, "KG", "BOARDING", "1000000"]);
    const p = await previewOpeningImport(db, sa, { fileName: "ob.xlsx", data: Buffer.from(await ob.xlsx.writeBuffer()), academicYearId: w.yearId, asOfDate: "2026-12-01" });
    expect(p.errorRows).toBe(0);
    await commitOpeningImport(db, actor("u-fm2", "FINANCE_MANAGER"), p.id).catch(async (e) => {
      throw e;
    });
    const enr = await db.enrollment.findFirstOrThrow({ where: { studentId: kg.id } });
    expect(enr.studentType).toBe("BOARDING");
  });
});
