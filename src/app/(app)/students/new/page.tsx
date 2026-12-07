import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { db } from "@/lib/db";
import { StudentForm } from "./student-form";

export default async function NewStudentPage() {
  const actor = await requireActor("student.write");
  const { t } = await getDict();
  const years = await db.academicYear.findMany({ where: { status: { not: "CLOSED" } }, orderBy: { startDate: "desc" } });
  const grades = await db.grade.findMany({ orderBy: { sortOrder: "asc" } });
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-lg font-semibold">{t.student.new}</h1>
      <StudentForm
        t={t}
        years={years.map((y) => ({ id: y.id, code: y.code }))}
        grades={grades.map((g) => ({ id: g.id, code: g.code }))}
        canAssess={can(actor, "fee.assess")}
      />
    </div>
  );
}
