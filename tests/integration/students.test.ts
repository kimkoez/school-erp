import { describe, it, expect, beforeEach } from "vitest";
import { db, buildWorld, manager, cashier, actor, type World } from "../helpers";
import { createStudent, searchStudents, normalizePhone } from "@/modules/students/students";
import { assessEnrollment } from "@/modules/finance/fees";
import { createPayment, confirmPayment } from "@/modules/finance/payments";
import { getAssessmentBalance, getAssessmentBalancesBulk } from "@/modules/finance/balances";

const admin = actor("u-admin", "SUPER_ADMIN");
let w: World;
beforeEach(async () => {
  w = await buildWorld();
});

async function newStudent(nameMy: string, guardian: string, phone: string, grade = "G5", type: "DAY" | "BOARDING" = "DAY") {
  return db.$transaction((tx) =>
    createStudent(tx, admin, {
      nameMy,
      nameEn: "Test",
      guardian: { nameMy: guardian, phone, relationship: "MOTHER" },
      enrollment: { academicYearId: w.yearId, gradeId: w.grades.get(grade)!, studentType: type, startDate: new Date("2026-06-01") },
    }),
  );
}

describe("student registry", () => {
  it("auto-generates permanent IDs and refuses duplicates", async () => {
    const a = await newStudent("မောင်အောင်", "ဒေါ်မြ", "09-421 123 456");
    expect(a.studentNo).toBe("S00001");
    await expect(db.$transaction((tx) => createStudent(tx, admin, { studentNo: "S00001", nameMy: "x" }))).rejects.toThrow(/already exists/);
  });

  it("finds students by Myanmar name, parent name, phone (any format) and ID", async () => {
    await newStudent("မောင်အောင်ကျော်", "ဒေါ်မြင့်မြင့်", "+95 9 421 123 456");
    await newStudent("မမီမီ", "ဦးဘ", "၀၉၇၇၇၁၂၃၄၅");
    const s = (q: string) => searchStudents(db, cashier, { q }).then((r) => r.rows.map((x) => x.nameMy));
    expect(await s("အောင်ကျော်")).toEqual(["မောင်အောင်ကျော်"]);
    expect(await s("မြင့်မြင့်")).toEqual(["မောင်အောင်ကျော်"]);
    expect(await s("09421123456")).toEqual(["မောင်အောင်ကျော်"]);
    expect(await s("0977712")).toEqual(["မမီမီ"]);
    expect(await s("s00002")).toEqual(["မမီမီ"]);
    expect(normalizePhone("၀၉-၄၂၁")).toBe("09421");
  });

  it("filters by grade and type; cashier cannot create", async () => {
    await newStudent("က", "ခ", "091", "G5", "DAY");
    await newStudent("ဂ", "ဃ", "092", "G5", "BOARDING");
    const r = await searchStudents(db, cashier, { academicYearId: w.yearId, gradeId: w.grades.get("G5"), studentType: "BOARDING" });
    expect(r.rows.map((x) => x.nameMy)).toEqual(["ဂ"]);
    await expect(db.$transaction((tx) => createStudent(tx, cashier, { nameMy: "x" }))).rejects.toThrow(/permission/i);
  });

  it("bulk balance engine agrees with the per-assessment engine", async () => {
    const st = await newStudent("က", "ခ", "091", "G10", "BOARDING");
    const enr = await db.enrollment.findFirstOrThrow({ where: { studentId: st.id } });
    const a = await db.$transaction((tx) => assessEnrollment(tx, manager, enr.id));
    const { payment } = await db.$transaction((tx) =>
      createPayment(tx, cashier, {
        idempotencyKey: "bulk-test-1",
        transactionDate: new Date("2026-07-01T10:00:00+06:30"),
        tenders: [{ paymentMethodId: w.methods.get("CASH")!, financialAccountId: w.cash.id, amount: 700_000 }],
        allocations: [{ studentId: st.id, assessmentId: a.id, amount: 700_000 }],
      }),
    );
    await db.$transaction((tx) => confirmPayment(tx, manager, payment.id));
    const one = await db.$transaction((tx) => getAssessmentBalance(tx, a.id));
    const bulk = (await getAssessmentBalancesBulk(db, null)).get(a.id)!;
    expect([bulk.netFee, bulk.netPaid, bulk.outstanding]).toEqual([one.netFee, one.netPaid, one.outstanding]);
    const list = await searchStudents(db, cashier, { q: "က" });
    expect(list.rows[0].balance!.outstanding).toBe(4_300_000n);
  });
});
