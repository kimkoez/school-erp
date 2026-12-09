import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import type { Db } from "@/lib/db";
import { normalizeDigits } from "@/lib/money";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { DomainError } from "@/modules/common/errors";
import { createStudent } from "@/modules/students/students";
import { cellText, parseGrade } from "./opening-import";

/**
 * Student LIST import from the school's own register workbook (one sheet per grade, Burmese headers:
 * စဉ် | ကျောင်းအမည် | အတန်း | ကျောင်းဝင်အမှတ် | ခုံအမှတ် | အမည် | အဘအမည် | … | ကျား/မ | မှတ်ချက်).
 * No money: creates student + father as guardian + this year's enrollment. Fees and "paid so far"
 * come later through the opening-balance import. Student type is unknown in these files, so the
 * enrollment starts as DAY and the opening import may change it while no fee is assessed yet.
 */

export interface RosterRow {
  sheet: string;
  row: number;
  admissionNo: string | null;
  nameMy: string;
  fatherName: string | null;
  gradeCode: string;
  gender: "MALE" | "FEMALE" | null;
  existingStudentId: string | null;
  warnings: string[];
}
export interface RosterError {
  sheet: string;
  row: number;
  message: string;
}
export interface RosterSummary {
  academicYearId: string;
  rows: RosterRow[];
  byGrade: Record<string, number>;
  newCount: number;
  existingCount: number;
  missingAdmissionNo: number;
  duplicateAdmissionNos: { admissionNo: string; names: string[] }[];
}

const ZW = /[​-‍﻿]/g;
const clean = (v: string) => v.replace(ZW, "").normalize("NFC").replace(/\s+/g, " ").trim();

function gender(v: string): "MALE" | "FEMALE" | null {
  const s = clean(v).toLowerCase();
  if (["ကျား", "male", "m", "boy"].includes(s)) return "MALE";
  if (["မ", "female", "f", "girl"].includes(s)) return "FEMALE";
  return null;
}

/** Find the header row (has "အမည်" and "အတန်း") in each sheet and read the student rows under it. */
export async function readRosterWorkbook(data: Buffer) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data as unknown as ArrayBuffer);
  } catch {
    throw new DomainError("BAD_FILE", "Excel ဖိုင်ကို ဖတ်မရပါ (.xlsx ဖြစ်ရပါမည်)");
  }
  const rows: Omit<RosterRow, "existingStudentId" | "warnings">[] = [];
  const errors: RosterError[] = [];
  for (const ws of wb.worksheets) {
    let col: { adm?: number; name?: number; father?: number; grade?: number; gender?: number } | null = null;
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      const cells: string[] = [];
      for (let c = 1; c <= Math.max(r.cellCount, 20); c++) cells.push(clean(cellText(r.getCell(c).value)));
      if (!col) {
        const name = cells.findIndex((c) => c === "အမည်");
        const grade = cells.findIndex((c) => c === "အတန်း");
        if (name >= 0 && grade >= 0) {
          const find = (f: (c: string) => boolean) => {
            const i = cells.findIndex(f);
            return i >= 0 ? i : undefined;
          };
          col = { name, grade, adm: find((c) => c.includes("ကျောင်းဝင်")), father: find((c) => c.includes("အဘ")), gender: find((c) => c.includes("ကျား")) };
        }
        return;
      }
      const nameMy = cells[col.name!];
      if (!nameMy || nameMy === "အမည်") return; // blank line, or sub-header row (merged header cells repeat their text)
      const g = cells[col.grade!] ? parseGrade(cells[col.grade!]) : parseGrade(ws.name); // empty grade cell → sheet name
      if (!g) {
        errors.push({ sheet: ws.name, row: n, message: `အတန်း "${cells[col.grade!]}" ကို မသိပါ` });
        return;
      }
      const adm = col.adm !== undefined ? normalizeDigits(cells[col.adm]).replace(/\s/g, "") : "";
      rows.push({
        sheet: ws.name,
        row: n,
        admissionNo: adm || null,
        nameMy,
        fatherName: col.father !== undefined ? cells[col.father] || null : null,
        gradeCode: g,
        gender: col.gender !== undefined ? gender(cells[col.gender]) : null,
      });
    });
  }
  if (!rows.length && !errors.length) throw new DomainError("BAD_HEADER", "\"အမည်\" နှင့် \"အတန်း\" column ပါသော sheet မတွေ့ပါ");
  if (rows.length > 5000) throw new DomainError("TOO_MANY_ROWS", "တစ်ကြိမ်လျှင် အများဆုံး ၅,၀၀၀ ယောက်");
  return { rows, errors };
}

export async function previewRosterImport(db: Db, actor: Actor, input: { fileName: string; data: Buffer; academicYearId: string }) {
  requirePermission(actor, "student.import");
  requirePermission(actor, "student.write");
  await db.academicYear.findUniqueOrThrow({ where: { id: input.academicYearId } });
  const { rows: parsed, errors } = await readRosterWorkbook(input.data);

  // Already in the system? Same register number + same name, or (no number) same name in the same grade this year.
  const existing = await db.student.findMany({
    select: { id: true, nameMy: true, admissionNo: true, enrollments: { where: { academicYearId: input.academicYearId }, select: { grade: { select: { code: true } } } } },
  });
  const byAdm = new Map(existing.filter((s) => s.admissionNo).map((s) => [`${s.admissionNo}|${s.nameMy}`, s.id]));
  const byName = new Map(existing.flatMap((s) => s.enrollments.map((e) => [`${e.grade.code}|${s.nameMy}`, s.id] as const)));

  const admNames = new Map<string, Set<string>>();
  for (const r of parsed) if (r.admissionNo) admNames.set(r.admissionNo, (admNames.get(r.admissionNo) ?? new Set()).add(`${r.nameMy} (${r.gradeCode})`));
  const dupAdm = new Set([...admNames].filter(([, n]) => n.size > 1).map(([a]) => a));
  const seen = new Set<string>();

  const rows: RosterRow[] = [];
  for (const r of parsed) {
    const key = `${r.gradeCode}|${r.admissionNo ?? ""}|${r.nameMy}`;
    if (seen.has(key)) {
      errors.push({ sheet: r.sheet, row: r.row, message: "ဖိုင်ထဲတွင် ထပ်နေသည် (အမည်၊ အတန်း၊ ကျောင်းဝင်အမှတ် တူ)" });
      continue;
    }
    seen.add(key);
    const warnings: string[] = [];
    if (!r.admissionNo) warnings.push("ကျောင်းဝင်အမှတ် မပါ");
    if (r.admissionNo && dupAdm.has(r.admissionNo)) warnings.push(`ကျောင်းဝင်အမှတ် ${r.admissionNo} ကို အခြားကျောင်းသားလည်း သုံးထား`);
    if (!r.gender) warnings.push("ကျား/မ မပါ");
    const existingStudentId = (r.admissionNo ? byAdm.get(`${r.admissionNo}|${r.nameMy}`) : undefined) ?? byName.get(`${r.gradeCode}|${r.nameMy}`) ?? null;
    rows.push({ ...r, existingStudentId, warnings });
  }

  const byGrade: Record<string, number> = {};
  for (const r of rows) byGrade[r.gradeCode] = (byGrade[r.gradeCode] ?? 0) + 1;
  const summary: RosterSummary = {
    academicYearId: input.academicYearId,
    rows,
    byGrade,
    newCount: rows.filter((r) => !r.existingStudentId).length,
    existingCount: rows.filter((r) => r.existingStudentId).length,
    missingAdmissionNo: rows.filter((r) => !r.admissionNo).length,
    duplicateAdmissionNos: [...dupAdm].map((a) => ({ admissionNo: a, names: [...admNames.get(a)!] })),
  };
  const batch = await db.importBatch.create({
    data: {
      kind: "students",
      fileName: input.fileName.slice(0, 200),
      fileHash: createHash("sha256").update(input.data).digest("hex"),
      status: "previewed",
      totalRows: rows.length + errors.length,
      okRows: rows.length,
      errorRows: errors.length,
      errors: errors as never,
      summary: summary as never,
      createdBy: actor.userId,
    },
  });
  await db.$transaction((tx) => audit(tx, actor, "import.preview", "ImportBatch", batch.id, { after: { kind: "students", rows: rows.length, errors: errors.length } }));
  return batch;
}

/** Create the new students of a previewed batch in one transaction. Rows already in the system are skipped. */
export async function commitRosterImport(db: Db, actor: Actor, batchId: string) {
  requirePermission(actor, "student.import");
  requirePermission(actor, "student.write");
  return db.$transaction(
    async (tx) => {
      const batch = await tx.importBatch.findUniqueOrThrow({ where: { id: batchId } });
      if (batch.kind !== "students" || batch.status !== "previewed") throw new DomainError("BAD_BATCH", "ဤစာရင်းကို သွင်းပြီးသား သို့မဟုတ် ပယ်ဖျက်ပြီးသား ဖြစ်ပါသည်");
      const s = batch.summary as unknown as RosterSummary;
      const year = await tx.academicYear.findUniqueOrThrow({ where: { id: s.academicYearId } });
      const grades = new Map((await tx.grade.findMany()).map((g) => [g.code, g.id]));
      let created = 0;
      for (const r of s.rows) {
        if (r.existingStudentId) continue;
        await createStudent(tx, actor, {
          admissionNo: r.admissionNo ?? undefined,
          gender: r.gender ?? undefined,
          nameMy: r.nameMy,
          guardian: r.fatherName ? { nameMy: r.fatherName, relationship: "FATHER" } : undefined,
          enrollment: { academicYearId: year.id, gradeId: grades.get(r.gradeCode)!, studentType: "DAY", startDate: year.startDate },
        });
        created++;
      }
      await tx.importBatch.update({ where: { id: batch.id }, data: { status: "committed", summary: { ...s, created } as never } });
      await audit(tx, actor, "import.commit", "ImportBatch", batch.id, { after: { kind: "students", created, skipped: s.rows.length - created } });
      return { created, skipped: s.rows.length - created };
    },
    { timeout: 600_000, maxWait: 20_000 },
  );
}

export async function cancelRosterImport(db: Db, actor: Actor, batchId: string) {
  requirePermission(actor, "student.import");
  const batch = await db.importBatch.findUniqueOrThrow({ where: { id: batchId } });
  if (batch.kind !== "students" || batch.status !== "previewed") throw new DomainError("BAD_BATCH", "ပယ်ဖျက်၍ မရပါ");
  await db.importBatch.update({ where: { id: batchId }, data: { status: "cancelled" } });
}
