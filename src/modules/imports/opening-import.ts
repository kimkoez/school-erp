import { createHash, randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import type { Db, Tx } from "@/lib/db";
import { type Kyat, ZERO, normalizeDigits, sum } from "@/lib/money";
import { yangonDateString } from "@/lib/dates";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { DomainError } from "@/modules/common/errors";
import { postJournal } from "@/modules/accounting/posting";
import { SYS } from "@/modules/accounting/accounts";
import { assessEnrollment, requestAdjustment, approveAdjustment } from "@/modules/finance/fees";
import { getAssessmentBalancesBulk, lockAssessment } from "@/modules/finance/balances";
import { normalizePhone, refreshSearchText } from "@/modules/students/students";
import { getActorForUser } from "@/modules/auth/actor";

/**
 * Spec §7 — Excel import of students together with their OPENING BALANCE for the current academic year
 * (the school goes live mid-year and only knows "total paid so far" per student).
 *
 * Flow: upload → preview (validate every row, nothing posted) → a DIFFERENT user with import.approve commits.
 * Commit, in one DB transaction: student (create or update) → guardian (de-duplicated by phone) → enrollment →
 * annual fee assessment → discount (requested by the uploader, approved by the committer) → opening balance
 * (Dr Opening Balance Equity / Cr AR, Cr Student advances for prepaid credit) dated asOfDate.
 * Opening balances are not Payments, so they never count as cash income for any month.
 */

export const OPENING_COLUMNS = [
  { key: "student_no", my: "ကျောင်းသား ID", required: true, example: "S00001" },
  { key: "name_my", my: "အမည် (မြန်မာ)", required: true, example: "မောင်အောင်အောင်" },
  { key: "name_en", my: "အမည် (English)", required: false, example: "Aung Aung" },
  { key: "grade", my: "အတန်း (KG, G1 … G12)", required: true, example: "G10" },
  { key: "type", my: "အမျိုးအစား (DAY / BOARDING)", required: true, example: "BOARDING" },
  { key: "admission_date", my: "ကျောင်းဝင်ရက် (YYYY-MM-DD)", required: false, example: "2024-06-01" },
  { key: "student_phone", my: "ကျောင်းသားဖုန်း", required: false, example: "" },
  { key: "guardian_name", my: "မိဘ/အုပ်ထိန်းသူ အမည်", required: false, example: "ဦးမြင့်" },
  { key: "guardian_phone", my: "မိဘဖုန်း (မောင်နှမ ချိတ်ရန်)", required: false, example: "09421123456" },
  { key: "guardian_relation", my: "ဆွေမျိုးတော်စပ်ပုံ (FATHER/MOTHER/GUARDIAN/OTHER)", required: false, example: "FATHER" },
  { key: "annual_fee", my: "နှစ်စဉ်ကျောင်းလခ (စစ်ဆေးရန်၊ မထည့်လည်းရ)", required: false, example: "5000000" },
  { key: "discount", my: "လျှော့ပေးငွေ (ကျပ်)", required: false, example: "0" },
  { key: "discount_reason", my: "လျှော့ပေးရသည့် အကြောင်းရင်း", required: false, example: "" },
  { key: "paid_so_far", my: "ယခုထိ ပေးပြီးငွေ (ကျပ်)", required: true, example: "2000000" },
  { key: "advance_credit", my: "ကြိုတင်ပေးငွေ/ပိုငွေ (ကျပ်)", required: false, example: "0" },
  { key: "old_receipt_no", my: "ယခင်ပြေစာအမှတ် (ရှိလျှင်)", required: false, example: "" },
  { key: "note", my: "မှတ်ချက်", required: false, example: "" },
] as const;
type ColKey = (typeof OPENING_COLUMNS)[number]["key"];
type RawRow = Partial<Record<ColKey, string>>;

export interface OpeningRow {
  row: number; // spreadsheet row number, for error reports
  studentNo: string;
  nameMy: string;
  nameEn?: string;
  gradeCode: string;
  studentType: "DAY" | "BOARDING";
  admissionDate?: string;
  studentPhone?: string;
  guardianName?: string;
  guardianPhone?: string;
  guardianRelation: "FATHER" | "MOTHER" | "GUARDIAN" | "OTHER";
  annualFee: string; // bigint as string (JSON-safe)
  discount: string;
  discountReason?: string;
  paidSoFar: string;
  advanceCredit: string;
  oldReceiptNo?: string;
  note?: string;
  existingStudent: boolean;
  warnings: string[];
}
export interface RowError {
  row: number;
  studentNo?: string;
  column?: string;
  message: string;
}
export interface OpeningTotals {
  students: number;
  newStudents: number;
  netFees: string;
  discounts: string;
  paidSoFar: string;
  advanceCredit: string;
  outstanding: string;
}

// ─── template ─────────────────────────────────────────────────────────────

export async function buildOpeningTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Students");
  ws.columns = OPENING_COLUMNS.map((c) => ({ header: c.key, key: c.key, width: Math.max(14, c.key.length + 4) }));
  ws.getRow(1).font = { bold: true };
  OPENING_COLUMNS.forEach((c, i) => {
    const cell = ws.getRow(1).getCell(i + 1);
    cell.note = `${c.my}${c.required ? " (မဖြစ်မနေ)" : ""}`;
    if (c.required) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDE68A" } };
  });
  ws.addRow(Object.fromEntries(OPENING_COLUMNS.map((c) => [c.key, c.example])));
  const gradeCol = OPENING_COLUMNS.findIndex((c) => c.key === "grade") + 1;
  const typeCol = OPENING_COLUMNS.findIndex((c) => c.key === "type") + 1;
  for (let r = 2; r <= 3000; r++) {
    ws.getCell(r, gradeCol).dataValidation = { type: "list", allowBlank: true, formulae: ['"KG,G1,G2,G3,G4,G5,G6,G7,G8,G9,G10,G11,G12"'] };
    ws.getCell(r, typeCol).dataValidation = { type: "list", allowBlank: true, formulae: ['"DAY,BOARDING"'] };
  }
  ws.views = [{ state: "frozen", ySplit: 1 }];

  const help = wb.addWorksheet("ညွှန်ကြားချက်");
  help.getColumn(1).width = 28;
  help.getColumn(2).width = 90;
  help.addRow(["ဤဖိုင်ကို ဘယ်လိုဖြည့်ရမလဲ"]).font = { bold: true, size: 14 };
  help.addRow(["", "Students sheet တွင် ကျောင်းသားတစ်ယောက် တစ်ကြောင်း ဖြည့်ပါ။ ဒုတိယကြောင်း (နမူနာ) ကို ဖျက်ပါ။"]);
  help.addRow(["", "ပထမကြောင်း (column အမည်များ) ကို မပြောင်းပါနှင့်။ အဝါရောင် column များ မဖြစ်မနေ ဖြည့်ရပါမည်။"]);
  help.addRow(["", "ငွေပမာဏများကို ကျပ်ဖြင့် ဂဏန်းသက်သက် ရေးပါ (ဥပမာ 2000000 သို့မဟုတ် 2,000,000)။ မြန်မာဂဏန်းလည်း ရပါသည်။"]);
  help.addRow(["", "paid_so_far = ဤပညာသင်နှစ်အတွက် စနစ်မသုံးမီ ပေးပြီးသမျှ စုစုပေါင်း။ ဘယ်လ ဝင်ငွေမှာမှ ထပ်မပေါင်းပါ။"]);
  help.addRow(["", "ပေးပြီးငွေက (ကျောင်းလခ − လျှော့ငွေ) ထက် ပိုနေလျှင် ပိုသည့်ငွေကို advance_credit တွင် ခွဲထည့်ပါ။"]);
  help.addRow(["", "annual_fee ကို ထည့်လျှင် စနစ်ရှိ ကျောင်းလခဇယားနှင့် တိုက်စစ်ပါမည်။ မတူလျှင် ကွာခြားငွေကို discount အဖြစ် ထည့်ပါ။"]);
  help.addRow(["", "guardian_phone တူသော ကျောင်းသားများကို မောင်နှမအဖြစ် မိဘတစ်ဦးတည်းနှင့် ချိတ်ပေးပါမည်။"]);
  help.addRow(["", "ရှိပြီးသား Student ID ဖြစ်လျှင် အမည်/ဖုန်း update လုပ်ပါမည်။ Opening balance ထည့်ပြီးသား ကျောင်းသားကို ထပ်မထည့်နိုင်ပါ။"]);
  help.addRow([]);
  help.addRow(["Column", "အဓိပ္ပာယ်"]).font = { bold: true };
  for (const c of OPENING_COLUMNS) help.addRow([c.key, `${c.my}${c.required ? " (မဖြစ်မနေ)" : ""}`]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ─── parsing ──────────────────────────────────────────────────────────────

export function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v && v.result !== undefined) return cellText(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    return "";
  }
  return String(v).trim();
}

function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (cur += '"'), i++;
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") row.push(cur), (cur = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur), out.push(row), (row = []), (cur = "");
    } else cur += ch;
  }
  if (cur || row.length) row.push(cur), out.push(row);
  return out;
}

/** Read the first sheet (or "Students") of an .xlsx, or a UTF-8 .csv, into rows keyed by template column. */
export async function readOpeningFile(fileName: string, data: Buffer): Promise<{ row: number; raw: RawRow }[]> {
  let grid: string[][];
  if (/\.csv$/i.test(fileName)) {
    grid = parseCsv(data.toString("utf8").replace(/^﻿/, ""));
  } else if (/\.xlsx$/i.test(fileName)) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(data as unknown as ArrayBuffer);
    } catch {
      throw new DomainError("BAD_FILE", "Excel ဖိုင်ကို ဖတ်မရပါ (.xlsx ဖြစ်ရပါမည်)");
    }
    const ws = wb.getWorksheet("Students") ?? wb.worksheets[0];
    if (!ws) throw new DomainError("BAD_FILE", "Sheet မတွေ့ပါ");
    grid = [];
    ws.eachRow({ includeEmpty: true }, (r, n) => {
      const vals: string[] = [];
      for (let c = 1; c <= Math.max(r.cellCount, OPENING_COLUMNS.length); c++) vals.push(cellText(r.getCell(c).value));
      grid[n - 1] = vals;
    });
  } else throw new DomainError("BAD_FILE", "ဖိုင်အမျိုးအစား .xlsx သို့မဟုတ် .csv ဖြစ်ရပါမည်");

  const header = (grid[0] ?? []).map((h) => (h ?? "").trim().toLowerCase());
  const missing = OPENING_COLUMNS.filter((c) => c.required && !header.includes(c.key)).map((c) => c.key);
  if (missing.length) throw new DomainError("BAD_HEADER", `Column မပါပါ: ${missing.join(", ")} (Template ကို သုံးပါ)`);
  const out: { row: number; raw: RawRow }[] = [];
  for (let i = 1; i < grid.length; i++) {
    const cells = grid[i] ?? [];
    if (cells.every((c) => !c || !String(c).trim())) continue;
    const raw: RawRow = {};
    header.forEach((h, j) => {
      if (OPENING_COLUMNS.some((c) => c.key === h)) raw[h as ColKey] = (cells[j] ?? "").toString().trim();
    });
    out.push({ row: i + 1, raw });
  }
  if (out.length > 5000) throw new DomainError("TOO_MANY_ROWS", "တစ်ကြိမ်လျှင် အများဆုံး ၅,၀၀၀ ကြောင်း");
  return out;
}

// ─── validation ───────────────────────────────────────────────────────────

function parseKyat(v: string | undefined): Kyat | null | "bad" {
  if (v === undefined || v.trim() === "") return null;
  const s = normalizeDigits(v).replace(/[,\s]/g, "").replace(/(ks|kyat|ကျပ်)$/i, "");
  if (/^\d+(\.0+)?$/.test(s)) return BigInt(s.split(".")[0]);
  return "bad";
}

function parseDate(v: string | undefined): string | null | "bad" {
  if (!v) return null;
  const s = normalizeDigits(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // DD/MM/YYYY (Myanmar usage)
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "bad";
}

const GRADE_ALIASES: Record<string, string> = { kg: "KG", "သူငယ်တန်း": "KG", kindergarten: "KG" };
export function parseGrade(v: string | undefined): string | null {
  if (!v) return null;
  const s = normalizeDigits(v).trim().toLowerCase().replace(/\s+/g, "");
  if (GRADE_ALIASES[s]) return GRADE_ALIASES[s];
  const m = s.match(/^(?:g|grade)?(\d{1,2})$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return `G${+m[1]}`;
  return null;
}
function parseType(v: string | undefined): "DAY" | "BOARDING" | null {
  const s = (v ?? "").trim().toLowerCase();
  if (["day", "နေ့", "နေ့ကျောင်း", "နေ့ကျောင်းသား"].includes(s)) return "DAY";
  if (["boarding", "အဆောင်", "အဆောင်ကျောင်းသား", "boarder"].includes(s)) return "BOARDING";
  return null;
}
function parseRelation(v: string | undefined): OpeningRow["guardianRelation"] | null {
  const s = (v ?? "").trim().toLowerCase();
  if (!s) return "GUARDIAN";
  if (["father", "အဖေ", "ဖခင်"].includes(s)) return "FATHER";
  if (["mother", "အမေ", "မိခင်"].includes(s)) return "MOTHER";
  if (["guardian", "အုပ်ထိန်းသူ"].includes(s)) return "GUARDIAN";
  if (["other", "အခြား"].includes(s)) return "OTHER";
  return null;
}

/** Validate parsed rows against the database. Never writes. */
export async function validateOpeningRows(
  db: Db | Tx,
  academicYearId: string,
  input: { row: number; raw: RawRow }[],
): Promise<{ rows: OpeningRow[]; errors: RowError[]; totals: OpeningTotals }> {
  const errors: RowError[] = [];
  const rows: OpeningRow[] = [];
  const grades = new Map((await db.grade.findMany()).map((g) => [g.code, g.id]));
  const version = await db.feeScheduleVersion.findFirst({
    where: { status: "ACTIVE", feeSchedule: { academicYearId } },
    orderBy: { versionNo: "desc" },
    include: { rates: true },
  });
  if (!version) throw new DomainError("NO_ACTIVE_FEE_SCHEDULE", "ဤပညာသင်နှစ်အတွက် အတည်ပြုထားသော ကျောင်းလခဇယား မရှိသေးပါ");
  const seenIds = new Map<string, number>();
  const seenReceipts = new Map<string, number>();
  const ids = input.map((r) => (r.raw.student_no ?? "").trim()).filter(Boolean);
  const existing = new Map(
    (
      await db.student.findMany({
        where: { studentNo: { in: ids } },
        include: {
          enrollments: {
            where: { academicYearId },
            include: { assessment: { include: { openingBalance: true, allocations: { where: { payment: { status: { in: ["CONFIRMED", "PARTIALLY_REFUNDED", "REFUNDED", "PENDING_VERIFICATION"] } } } } } } },
          },
        },
      })
    ).map((s) => [s.studentNo, s]),
  );

  let netFees = ZERO, discounts = ZERO, paid = ZERO, advance = ZERO, outstanding = ZERO, newStudents = 0;
  for (const { row, raw } of input) {
    const errs: RowError[] = [];
    const err = (column: string, message: string) => errs.push({ row, studentNo: raw.student_no, column, message });
    const studentNo = (raw.student_no ?? "").trim();
    if (!studentNo) err("student_no", "Student ID မပါပါ");
    else if (!/^[A-Za-z0-9\-_/]{1,30}$/.test(studentNo)) err("student_no", "Student ID တွင် စာလုံး/ဂဏန်း/-/_ သာ သုံးပါ");
    else if (seenIds.has(studentNo)) err("student_no", `Student ID ထပ်နေသည် (row ${seenIds.get(studentNo)})`);
    else seenIds.set(studentNo, row);
    const nameMy = (raw.name_my ?? "").normalize("NFC").trim();
    if (!nameMy) err("name_my", "အမည် မပါပါ");
    const gradeCode = parseGrade(raw.grade);
    if (!gradeCode || !grades.has(gradeCode)) err("grade", `အတန်း "${raw.grade ?? ""}" ကို မသိပါ (KG, G1 … G12)`);
    const type = parseType(raw.type);
    if (!type) err("type", `အမျိုးအစား "${raw.type ?? ""}" — DAY သို့မဟုတ် BOARDING ဖြစ်ရပါမည်`);
    const admission = parseDate(raw.admission_date);
    if (admission === "bad") err("admission_date", "ရက်စွဲ ပုံစံ YYYY-MM-DD သို့မဟုတ် DD/MM/YYYY");
    const relation = parseRelation(raw.guardian_relation);
    if (!relation) err("guardian_relation", "FATHER / MOTHER / GUARDIAN / OTHER");
    const gPhone = normalizePhone(raw.guardian_phone);
    if (raw.guardian_phone && (!gPhone || gPhone.length < 6)) err("guardian_phone", "ဖုန်းနံပါတ် မမှန်ပါ");
    if (gPhone && !(raw.guardian_name ?? "").trim()) err("guardian_name", "မိဘဖုန်း ထည့်လျှင် အမည်လည်း ထည့်ပါ");

    const money: Record<string, Kyat> = {};
    for (const k of ["annual_fee", "discount", "paid_so_far", "advance_credit"] as const) {
      const v = parseKyat(raw[k]);
      if (v === "bad") err(k, `"${raw[k]}" — ကျပ် ဂဏန်းအပြည့် ဖြစ်ရပါမည်`);
      else money[k] = v ?? ZERO;
    }
    if (parseKyat(raw.paid_so_far) === null) err("paid_so_far", "ပေးပြီးငွေ ထည့်ပါ (မပေးရသေးလျှင် 0)");
    if ((money.discount ?? ZERO) > ZERO && !(raw.discount_reason ?? "").trim()) err("discount_reason", "လျှော့ပေးငွေ အကြောင်းရင်း ထည့်ပါ");

    let fee = ZERO;
    if (gradeCode && type && grades.has(gradeCode)) {
      const rates = version.rates.filter((r) => r.gradeId === grades.get(gradeCode) && r.studentType === type);
      if (!rates.length) err("grade", "ဤအတန်း/အမျိုးအစားအတွက် ကျောင်းလခ မသတ်မှတ်ရသေးပါ");
      fee = sum(rates.map((r) => r.amount));
      if (money.annual_fee && money.annual_fee !== fee)
        err("annual_fee", `ကျောင်းလခဇယားတွင် ${fee.toLocaleString()} ဖြစ်သည်; ကွာခြားငွေကို discount တွင် ထည့်ပါ`);
    }
    const net = fee - (money.discount ?? ZERO);
    if (net < ZERO) err("discount", "လျှော့ငွေက ကျောင်းလခထက် များနေသည်");
    if ((money.paid_so_far ?? ZERO) > net && net >= ZERO)
      err("paid_so_far", `ပေးပြီးငွေက အသားတင်ကျောင်းလခ ${net.toLocaleString()} ထက် ပိုနေသည်; ပိုငွေကို advance_credit တွင် ခွဲထည့်ပါ`);

    const warnings: string[] = [];
    const ex = studentNo ? existing.get(studentNo) : undefined;
    const enr = ex?.enrollments[0];
    // Guard against a shifted ID column: an existing ID must carry the same name (spaces/zero-width ignored).
    const nameKey = (v: string) => v.replace(/[\s\u200B-\u200D\uFEFF]/g, "").normalize("NFC");
    if (ex && nameMy && nameKey(ex.nameMy) !== nameKey(nameMy)) err("name_my", `ID ${studentNo} သည် စနစ်ထဲတွင် "${ex.nameMy}" ဖြစ်သည် — ID နှင့် အမည် မကိုက်ပါ`);
    if (enr) {
      // Before any fee is assessed (e.g. after a student-list import) grade/type may still be corrected here.
      if (enr.assessment && gradeCode && enr.gradeId !== grades.get(gradeCode)) err("grade", "စနစ်ထဲတွင် အတန်း မတူပါ");
      if (enr.assessment && type && enr.studentType !== type) err("type", "စနစ်ထဲတွင် အမျိုးအစား မတူပါ");
      if (!enr.assessment && ((gradeCode && enr.gradeId !== grades.get(gradeCode)) || (type && enr.studentType !== type)))
        warnings.push("စနစ်ထဲရှိ အတန်း/အမျိုးအစားကို ဤဖိုင်အတိုင်း ပြင်ပါမည်");
      if (enr.assessment?.openingBalance) err("paid_so_far", "Opening balance ထည့်ပြီးသားပါ (ထပ်ထည့်လျှင် နှစ်ခါတွက်မိမည်)");
      if (enr.assessment && enr.assessment.allocations.length)
        warnings.push("ဤကျောင်းသားအတွက် စနစ်ထဲတွင် ငွေပေးချေမှု ရှိပြီးသား — paid_so_far တွင် ထိုငွေ မပါကြောင်း သေချာပါစေ");
      if (enr.assessment) {
        const b = (await getAssessmentBalancesBulk(db, [enr.assessment.id])).get(enr.assessment.id);
        if (b && b.discounts > ZERO && (money.discount ?? ZERO) > ZERO) err("discount", "စနစ်ထဲတွင် လျှော့ငွေ ရှိပြီးသား");
      }
    }
    const receipt = (raw.old_receipt_no ?? "").trim();
    if (receipt) {
      if (seenReceipts.has(receipt)) err("old_receipt_no", `ပြေစာအမှတ် ထပ်နေသည် (row ${seenReceipts.get(receipt)})`);
      else seenReceipts.set(receipt, row);
    }

    if (errs.length) {
      errors.push(...errs);
      continue;
    }
    if (!ex) newStudents++;
    netFees += net;
    discounts += money.discount;
    paid += money.paid_so_far;
    advance += money.advance_credit;
    outstanding += net - money.paid_so_far;
    rows.push({
      row,
      studentNo,
      nameMy,
      nameEn: raw.name_en || undefined,
      gradeCode: gradeCode!,
      studentType: type!,
      admissionDate: (admission as string | null) ?? undefined,
      studentPhone: raw.student_phone || undefined,
      guardianName: raw.guardian_name?.normalize("NFC") || undefined,
      guardianPhone: gPhone ?? undefined,
      guardianRelation: relation!,
      annualFee: fee.toString(),
      discount: money.discount.toString(),
      discountReason: raw.discount_reason || undefined,
      paidSoFar: money.paid_so_far.toString(),
      advanceCredit: money.advance_credit.toString(),
      oldReceiptNo: receipt || undefined,
      note: raw.note || undefined,
      existingStudent: !!ex,
      warnings,
    });
  }
  return {
    rows,
    errors,
    totals: {
      students: rows.length,
      newStudents,
      netFees: netFees.toString(),
      discounts: discounts.toString(),
      paidSoFar: paid.toString(),
      advanceCredit: advance.toString(),
      outstanding: outstanding.toString(),
    },
  };
}

// ─── preview & commit ─────────────────────────────────────────────────────

export interface OpeningPreviewSummary {
  academicYearId: string;
  asOfDate: string; // YYYY-MM-DD (Asia/Yangon business date)
  rows: OpeningRow[];
  totals: OpeningTotals;
  reconciliation?: Record<string, { expected: string; actual: string; ok: boolean }>;
}

export async function previewOpeningImport(
  db: Db,
  actor: Actor,
  input: { fileName: string; data: Buffer; academicYearId: string; asOfDate: string },
) {
  requirePermission(actor, "student.import");
  const asOf = parseDate(input.asOfDate);
  if (!asOf || asOf === "bad") throw new DomainError("BAD_DATE", "Opening balance ရက်စွဲ မမှန်ပါ");
  const year = await db.academicYear.findUniqueOrThrow({ where: { id: input.academicYearId } });
  const asOfDate = new Date(`${asOf}T00:00:00Z`);
  if (asOfDate < year.startDate || asOfDate > year.endDate)
    throw new DomainError("BAD_DATE", "Opening balance ရက်စွဲသည် ပညာသင်နှစ်အတွင်း ဖြစ်ရပါမည်");
  if (asOf > yangonDateString(new Date())) throw new DomainError("BAD_DATE", "အနာဂတ်ရက်စွဲ မဖြစ်ရပါ");
  for (const code of [asOf.slice(0, 7), year.startDate.toISOString().slice(0, 7)]) {
    const period = await db.financialPeriod.findUnique({ where: { code } });
    if (!period || period.status !== "OPEN") throw new DomainError("PERIOD_NOT_OPEN", `ဘဏ္ဍာရေးကာလ ${code} မရှိပါ သို့မဟုတ် ပိတ်ထားပါသည်`);
  }
  const parsed = await readOpeningFile(input.fileName, input.data);
  const { rows, errors, totals } = await validateOpeningRows(db, input.academicYearId, parsed);
  const summary: OpeningPreviewSummary = { academicYearId: input.academicYearId, asOfDate: asOf, rows, totals };
  const batch = await db.importBatch.create({
    data: {
      kind: "opening_balances",
      fileName: input.fileName.slice(0, 200),
      fileHash: createHash("sha256").update(input.data).digest("hex"),
      status: "previewed",
      totalRows: parsed.length,
      okRows: rows.length,
      errorRows: new Set(errors.map((e) => e.row)).size,
      errors: errors as never,
      summary: summary as never,
      createdBy: actor.userId,
    },
  });
  await db.$transaction((tx) => audit(tx, actor, "import.preview", "ImportBatch", batch.id, { after: { kind: batch.kind, totals } }));
  return batch;
}

/**
 * Post a previewed batch. Maker-checker: the uploader cannot commit. import.approve authorises the
 * underlying fee assessment / discount approval / opening-balance posting for the rows in this batch.
 */
export async function commitOpeningImport(db: Db, actor: Actor, batchId: string) {
  requirePermission(actor, "import.approve");
  return db.$transaction(
    async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM import_batches WHERE id = ${batchId} FOR UPDATE`;
      if (!locked) throw new DomainError("NOT_FOUND", "Import batch not found");
      const batch = await tx.importBatch.findUniqueOrThrow({ where: { id: batchId } });
      if (batch.kind !== "opening_balances") throw new DomainError("BAD_BATCH", "Wrong import type");
      if (batch.status !== "previewed") throw new DomainError("ALREADY_DONE", "ဤ import ကို တင်ပြီး/ပယ်ပြီးသားပါ");
      if (batch.createdBy === actor.userId) throw new DomainError("MAKER_CHECKER", "Upload လုပ်သူကိုယ်တိုင် အတည်မပြုနိုင်ပါ");
      if (batch.errorRows > 0) throw new DomainError("HAS_ERRORS", "အမှားရှိသော row များကို ပြင်ပြီး ဖိုင်အသစ် ပြန်တင်ပါ");
      const summary = batch.summary as unknown as OpeningPreviewSummary;

      // Re-validate against the current database (something may have changed since preview).
      const recheck = await validateOpeningRows(
        tx,
        summary.academicYearId,
        summary.rows.map((r) => ({
          row: r.row,
          raw: {
            student_no: r.studentNo, name_my: r.nameMy, name_en: r.nameEn, grade: r.gradeCode, type: r.studentType,
            admission_date: r.admissionDate, student_phone: r.studentPhone, guardian_name: r.guardianName,
            guardian_phone: r.guardianPhone, guardian_relation: r.guardianRelation, discount: r.discount,
            discount_reason: r.discountReason, paid_so_far: r.paidSoFar, advance_credit: r.advanceCredit,
            old_receipt_no: r.oldReceiptNo, note: r.note,
          },
        })),
      );
      if (recheck.errors.length) throw new DomainError("STALE_PREVIEW", `Preview ပြီးနောက် data ပြောင်းသွားသည်: ${recheck.errors[0].message}`);

      const maker = await getActorForUser(tx, batch.createdBy);
      const makerScoped: Actor = { ...maker, permissions: new Set([...maker.permissions, "fee.adjustment.request"]) };
      const checker: Actor = { ...actor, permissions: new Set([...actor.permissions, "fee.assess", "fee.adjustment.approve", "student.write"]) };
      const grades = new Map((await tx.grade.findMany()).map((g) => [g.code, g.id]));
      const asOfDate = new Date(`${summary.asOfDate}T00:00:00Z`);
      const year = await tx.academicYear.findUniqueOrThrow({ where: { id: summary.academicYearId } });
      const assessmentIds: string[] = [];

      for (const r of recheck.rows) {
        // 1. student
        let student = await tx.student.findUnique({ where: { studentNo: r.studentNo } });
        if (student) {
          student = await tx.student.update({
            where: { id: student.id },
            data: { nameMy: r.nameMy, nameEn: r.nameEn ?? student.nameEn, phone: normalizePhone(r.studentPhone) ?? student.phone },
          });
        } else {
          student = await tx.student.create({
            data: {
              studentNo: r.studentNo,
              nameMy: r.nameMy,
              nameEn: r.nameEn,
              phone: normalizePhone(r.studentPhone),
              admissionDate: r.admissionDate ? new Date(`${r.admissionDate}T00:00:00Z`) : undefined,
            },
          });
        }
        // 2. guardian, de-duplicated by phone (siblings share one guardian)
        if (r.guardianName) {
          const g =
            (r.guardianPhone ? await tx.guardian.findFirst({ where: { phone: r.guardianPhone }, orderBy: { createdAt: "asc" } }) : null) ??
            (await tx.guardian.create({ data: { nameMy: r.guardianName, phone: r.guardianPhone ?? null } }));
          await tx.studentGuardian.upsert({
            where: { studentId_guardianId: { studentId: student.id, guardianId: g.id } },
            create: { studentId: student.id, guardianId: g.id, relationship: r.guardianRelation, isPrimary: true },
            update: {},
          });
        }
        await refreshSearchText(tx, student.id);
        // 3. enrollment + 4. assessment (posted on the first day of the academic year)
        let enrollment =
          (await tx.enrollment.findUnique({ where: { studentId_academicYearId: { studentId: student.id, academicYearId: year.id } } })) ??
          (await tx.enrollment.create({
            data: { studentId: student.id, academicYearId: year.id, gradeId: grades.get(r.gradeCode)!, studentType: r.studentType, startDate: year.startDate },
          }));
        const assessedAlready = await tx.studentFeeAssessment.findUnique({ where: { enrollmentId: enrollment.id }, select: { id: true } });
        if (!assessedAlready && (enrollment.studentType !== r.studentType || enrollment.gradeId !== grades.get(r.gradeCode)))
          enrollment = await tx.enrollment.update({ where: { id: enrollment.id }, data: { studentType: r.studentType, gradeId: grades.get(r.gradeCode)! } });
        const assessment =
          (await tx.studentFeeAssessment.findUnique({ where: { enrollmentId: enrollment.id } })) ??
          (await assessEnrollment(tx, checker, enrollment.id, { postingDate: year.startDate }));
        await lockAssessment(tx, assessment.id);
        assessmentIds.push(assessment.id);
        // 5. discount: requested by the uploader, approved by the committer
        if (BigInt(r.discount) > ZERO) {
          const adj = await requestAdjustment(tx, makerScoped, {
            assessmentId: assessment.id,
            type: "DISCOUNT_FIXED",
            amount: BigInt(r.discount),
            reason: `Opening import: ${r.discountReason}`,
            effectiveDate: asOfDate,
          });
          await approveAdjustment(tx, checker, adj.id);
        }
        // 6. opening balance (never a Payment → never cash income)
        const paidBefore = BigInt(r.paidSoFar);
        const creditBefore = BigInt(r.advanceCredit);
        if (paidBefore + creditBefore > ZERO) {
          const id = randomUUID();
          const journal = await postJournal(tx, checker, {
            entryDate: asOfDate,
            description: `Opening balance (paid before go-live)${r.oldReceiptNo ? `, old receipt ${r.oldReceiptNo}` : ""}`,
            sourceType: "opening_balance",
            sourceId: id,
            lines: [
              { systemKey: SYS.OPENING_BALANCE_EQUITY, debit: paidBefore + creditBefore },
              { systemKey: SYS.AR_STUDENTS, credit: paidBefore, studentId: student.id },
              { systemKey: SYS.STUDENT_ADVANCES, credit: creditBefore, studentId: student.id },
            ],
          });
          await tx.openingBalance.create({
            data: {
              id,
              assessmentId: assessment.id,
              studentId: student.id,
              paidBefore,
              creditBefore,
              asOfDate,
              oldReceiptRef: r.oldReceiptNo,
              note: r.note,
              importBatchId: batch.id,
              journalEntryId: journal.id,
              createdBy: actor.userId,
            },
          });
        }
      }

      // 7. reconciliation: file totals vs. the balance engine after posting
      const bal = await getAssessmentBalancesBulk(tx, assessmentIds);
      const eng = { netFee: ZERO, outstanding: ZERO };
      for (const b of bal.values()) (eng.netFee += b.netFee), (eng.outstanding += b.outstanding);
      const ob = await tx.openingBalance.findMany({ where: { importBatchId: batch.id }, select: { paidBefore: true, creditBefore: true } });
      const rec = {
        netFees: { expected: summary.totals.netFees, actual: eng.netFee.toString() },
        paidSoFar: { expected: summary.totals.paidSoFar, actual: sum(ob.map((o) => o.paidBefore)).toString() },
        advanceCredit: { expected: summary.totals.advanceCredit, actual: sum(ob.map((o) => o.creditBefore)).toString() },
        outstanding: { expected: summary.totals.outstanding, actual: eng.outstanding.toString() },
      };
      const reconciliation = Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, { ...v, ok: v.expected === v.actual }]));
      if (Object.values(reconciliation).some((v) => !v.ok))
        throw new DomainError("RECONCILIATION_FAILED", `စုစုပေါင်း မကိုက်ညီပါ: ${JSON.stringify(reconciliation)}`);

      const done = await tx.importBatch.update({
        where: { id: batch.id },
        data: { status: "committed", summary: { ...summary, reconciliation } as never },
      });
      await audit(tx, actor, "import.commit", "ImportBatch", batch.id, { after: { totals: summary.totals, reconciliation } });
      return done;
    },
    { timeout: 10 * 60_000, maxWait: 30_000 },
  );
}

/** Uploader or an approver can discard a preview. Nothing was posted, so this only changes the batch status. */
export async function cancelOpeningImport(db: Db, actor: Actor, batchId: string) {
  requirePermission(actor, "student.import");
  await db.$transaction(async (tx) => {
    const b = await tx.importBatch.findUniqueOrThrow({ where: { id: batchId } });
    if (b.status !== "previewed") throw new DomainError("ALREADY_DONE", "ဤ import ကို တင်ပြီး/ပယ်ပြီးသားပါ");
    await tx.importBatch.update({ where: { id: batchId }, data: { status: "cancelled" } });
    await audit(tx, actor, "import.cancel", "ImportBatch", batchId);
  });
}

