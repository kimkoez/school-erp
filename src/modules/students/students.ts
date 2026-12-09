import { z } from "zod";
import type { Db, Tx } from "@/lib/db";
import { normalizeDigits } from "@/lib/money";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { DomainError } from "@/modules/common/errors";
import { nextNumber } from "@/modules/common/sequence";
import { getAssessmentBalancesBulk } from "@/modules/finance/balances";
import type { Prisma } from "@/generated/prisma/client";

/** Digits only; Myanmar digits → ASCII; +95 / 95 prefix → 0. "၀၉ ၄၂၁-၁၂၃" → "09421123". */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let d = normalizeDigits(phone).replace(/\D/g, "");
  if (d.startsWith("95") && d.length >= 10) d = "0" + d.slice(2);
  return d || null;
}

/** NFC + lower-case text used by the trigram index. Includes guardian names/phones so parents are searchable. */
export function buildSearchText(parts: (string | null | undefined)[]): string {
  return parts
    .filter(Boolean)
    .map((p) => p!.normalize("NFC").toLowerCase().trim())
    .join(" | ");
}

export async function refreshSearchText(tx: Tx, studentId: string) {
  const s = await tx.student.findUniqueOrThrow({ where: { id: studentId }, include: { guardians: { include: { guardian: true } } } });
  const text = buildSearchText([
    s.studentNo,
    s.admissionNo,
    s.nameMy,
    s.nameEn,
    normalizePhone(s.phone),
    normalizePhone(s.altPhone),
    ...s.guardians.flatMap((g) => [g.guardian.nameMy, g.guardian.nameEn, normalizePhone(g.guardian.phone), normalizePhone(g.guardian.altPhone)]),
  ]);
  await tx.student.update({ where: { id: studentId }, data: { searchText: text } });
}

const optionalText = z.string().trim().max(200).optional().transform((v) => (v ? v : undefined));

export const NewStudentInput = z.object({
  studentNo: optionalText,
  admissionNo: optionalText,
  gender: z.enum(["MALE", "FEMALE"]).optional(),
  nameMy: z.string().trim().min(1).max(200),
  nameEn: optionalText,
  admissionDate: z.coerce.date().optional(),
  phone: optionalText,
  altPhone: optionalText,
  financeNote: z.string().trim().max(1000).optional(),
  guardian: z
    .object({
      existingGuardianId: z.string().optional(),
      nameMy: optionalText,
      nameEn: optionalText,
      phone: optionalText,
      altPhone: optionalText,
      relationship: z.enum(["FATHER", "MOTHER", "GUARDIAN", "OTHER"]).default("GUARDIAN"),
    })
    .optional(),
  enrollment: z
    .object({
      academicYearId: z.string(),
      gradeId: z.string(),
      sectionId: z.string().optional(),
      studentType: z.enum(["DAY", "BOARDING"]),
      startDate: z.coerce.date(),
    })
    .optional(),
});
export type NewStudentInput = z.input<typeof NewStudentInput>;

/** Create a permanent student record (+ guardian link, + enrollment for a year). Student ID never changes later. */
export async function createStudent(tx: Tx, actor: Actor, raw: NewStudentInput) {
  requirePermission(actor, "student.write");
  const input = NewStudentInput.parse(raw);
  let studentNo = input.studentNo ?? (await nextNumber(tx, "student", "S", 5));
  // An imported file may already have used the next auto IDs: skip forward past them.
  if (!input.studentNo) while (await tx.student.findUnique({ where: { studentNo }, select: { id: true } })) studentNo = await nextNumber(tx, "student", "S", 5);
  if (await tx.student.findUnique({ where: { studentNo } })) throw new DomainError("DUPLICATE_STUDENT_ID", `Student ID ${studentNo} already exists`);
  const student = await tx.student.create({
    data: {
      studentNo,
      admissionNo: input.admissionNo,
      gender: input.gender,
      nameMy: input.nameMy.normalize("NFC"),
      nameEn: input.nameEn,
      admissionDate: input.admissionDate,
      phone: normalizePhone(input.phone),
      altPhone: normalizePhone(input.altPhone),
      financeNote: input.financeNote,
    },
  });
  if (input.guardian && (input.guardian.existingGuardianId || input.guardian.nameMy)) {
    const g = input.guardian.existingGuardianId
      ? await tx.guardian.findUniqueOrThrow({ where: { id: input.guardian.existingGuardianId } })
      : await tx.guardian.create({
          data: {
            nameMy: input.guardian.nameMy!.normalize("NFC"),
            nameEn: input.guardian.nameEn,
            phone: normalizePhone(input.guardian.phone),
            altPhone: normalizePhone(input.guardian.altPhone),
          },
        });
    await tx.studentGuardian.create({ data: { studentId: student.id, guardianId: g.id, relationship: input.guardian.relationship, isPrimary: true } });
  }
  if (input.enrollment) await tx.enrollment.create({ data: { studentId: student.id, ...input.enrollment } });
  await refreshSearchText(tx, student.id);
  await audit(tx, actor, "student.create", "Student", student.id, { after: { studentNo, nameMy: input.nameMy } });
  return student;
}

export interface StudentSearch {
  q?: string;
  academicYearId?: string;
  gradeId?: string;
  studentType?: "DAY" | "BOARDING";
  status?: "ACTIVE" | "SUSPENDED" | "WITHDRAWN" | "GRADUATED" | "TRANSFERRED";
  page?: number;
  pageSize?: number;
}

/** Server-side search + filter + pagination, with balances from the bulk finance engine. */
export async function searchStudents(db: Db, actor: Actor, f: StudentSearch) {
  requirePermission(actor, "student.read");
  const pageSize = Math.min(f.pageSize ?? 50, 200);
  const page = Math.max(f.page ?? 1, 1);
  const where: Prisma.StudentWhereInput = {};
  const q = f.q?.trim();
  if (q) {
    const text = q.normalize("NFC").toLowerCase();
    const phone = normalizePhone(q);
    where.OR = [
      { studentNo: { equals: q, mode: "insensitive" } },
      { admissionNo: normalizeDigits(q) },
      { searchText: { contains: text } },
      ...(phone && phone.length >= 4 ? [{ searchText: { contains: phone } }] : []),
    ];
  }
  if (f.status) where.status = f.status;
  if (f.academicYearId || f.gradeId || f.studentType)
    where.enrollments = {
      some: {
        ...(f.academicYearId ? { academicYearId: f.academicYearId } : {}),
        ...(f.gradeId ? { gradeId: f.gradeId } : {}),
        ...(f.studentType ? { studentType: f.studentType } : {}),
      },
    };
  const [total, rows] = await Promise.all([
    db.student.count({ where }),
    db.student.findMany({
      where,
      orderBy: [{ studentNo: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        guardians: { where: { isPrimary: true }, include: { guardian: true } },
        enrollments: {
          where: f.academicYearId ? { academicYearId: f.academicYearId } : undefined,
          orderBy: { startDate: "desc" },
          take: 1,
          include: { grade: true, section: true, academicYear: true, assessment: { select: { id: true } } },
        },
      },
    }),
  ]);
  const ids = rows.map((r) => r.enrollments[0]?.assessment?.id).filter((x): x is string => !!x);
  const balances = await getAssessmentBalancesBulk(db, ids);
  return {
    total,
    page,
    pageSize,
    rows: rows.map((r) => {
      const e = r.enrollments[0];
      return {
        id: r.id,
        studentNo: r.studentNo,
        admissionNo: r.admissionNo,
        nameMy: r.nameMy,
        nameEn: r.nameEn,
        status: r.status,
        guardianName: r.guardians[0]?.guardian.nameMy ?? null,
        guardianPhone: r.guardians[0]?.guardian.phone ?? null,
        grade: e?.grade.code ?? null,
        section: e?.section?.name ?? null,
        studentType: e?.studentType ?? null,
        academicYear: e?.academicYear.code ?? null,
        balance: e?.assessment ? balances.get(e.assessment.id) ?? null : null,
      };
    }),
  };
}
