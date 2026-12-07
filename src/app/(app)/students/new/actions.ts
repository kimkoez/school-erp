"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { createStudent } from "@/modules/students/students";
import { assessEnrollment } from "@/modules/finance/fees";
import { DomainError } from "@/modules/common/errors";

export type FormState = { error?: string };

export async function createStudentAction(_: FormState, fd: FormData): Promise<FormState> {
  const actor = await requireActor("student.write");
  const s = (k: string) => (fd.get(k) as string | null) ?? undefined;
  let id: string;
  try {
    id = await db.$transaction(async (tx) => {
      const student = await createStudent(tx, actor, {
        studentNo: s("studentNo"),
        nameMy: s("nameMy") ?? "",
        nameEn: s("nameEn"),
        admissionDate: s("admissionDate") || undefined,
        phone: s("phone"),
        altPhone: s("altPhone"),
        financeNote: s("financeNote"),
        guardian: s("guardianName")
          ? { nameMy: s("guardianName"), phone: s("guardianPhone"), relationship: (s("relationship") as "MOTHER") ?? "GUARDIAN" }
          : undefined,
        enrollment: s("academicYearId") && s("gradeId")
          ? {
              academicYearId: s("academicYearId")!,
              gradeId: s("gradeId")!,
              studentType: s("studentType") === "BOARDING" ? "BOARDING" : "DAY",
              startDate: s("startDate") || new Date().toISOString().slice(0, 10),
            }
          : undefined,
      });
      // Optional: assess the annual fee in the same transaction (needs fee.assess permission).
      if (fd.get("assessNow") === "on" && can(actor, "fee.assess")) {
        const e = await tx.enrollment.findFirstOrThrow({ where: { studentId: student.id } });
        await assessEnrollment(tx, actor, e.id);
      }
      return student.id;
    });
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    if (e && typeof e === "object" && "issues" in e) return { error: "Invalid input" };
    throw e;
  }
  redirect(`/students/${id}`);
}
