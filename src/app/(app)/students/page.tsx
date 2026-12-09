import Link from "next/link";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { db } from "@/lib/db";
import { searchStudents } from "@/modules/students/students";
import { Badge, Button, LinkButton, Money, Table, inputCls } from "@/components/ui";

type SP = Promise<Record<string, string | undefined>>;

export default async function StudentsPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireActor("student.read");
  const { t } = await getDict();
  const sp = await searchParams;
  const years = await db.academicYear.findMany({ orderBy: { startDate: "desc" } });
  const grades = await db.grade.findMany({ orderBy: { sortOrder: "asc" } });
  const yearId = sp.year ?? years.find((y) => y.status === "ACTIVE")?.id ?? years[0]?.id;
  const type = sp.type === "DAY" || sp.type === "BOARDING" ? sp.type : undefined;
  const status = ["ACTIVE", "SUSPENDED", "WITHDRAWN", "GRADUATED", "TRANSFERRED"].includes(sp.status ?? "") ? (sp.status as "ACTIVE") : undefined;
  const page = Number(sp.page ?? 1) || 1;
  const res = await searchStudents(db, actor, { q: sp.q, academicYearId: yearId, gradeId: sp.grade || undefined, studentType: type, status, page });
  const showMoney = can(actor, "report.finance") || can(actor, "payment.create");
  const qs = (p: number) => new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => v)), page: String(p) } as Record<string, string>).toString();
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">
          {t.nav.students} <span className="text-sm font-normal text-slate-500">({res.total})</span>
        </h1>
        {can(actor, "student.write") && <LinkButton href="/students/new">{t.student.new}</LinkButton>}
      </div>
      <form className="grid grid-cols-2 gap-2 md:grid-cols-6">
        <input name="q" defaultValue={sp.q} placeholder={t.student.searchHint} className={`${inputCls} col-span-2`} />
        <select name="year" defaultValue={yearId} className={inputCls}>
          {years.map((y) => (
            <option key={y.id} value={y.id}>{y.code}</option>
          ))}
        </select>
        <select name="grade" defaultValue={sp.grade ?? ""} className={inputCls}>
          <option value="">{t.student.grade}: {t.common.all}</option>
          {grades.map((g) => (
            <option key={g.id} value={g.id}>{g.code}</option>
          ))}
        </select>
        <select name="type" defaultValue={type ?? ""} className={inputCls}>
          <option value="">{t.student.type}: {t.common.all}</option>
          <option value="DAY">{t.student.DAY}</option>
          <option value="BOARDING">{t.student.BOARDING}</option>
        </select>
        <Button type="submit">{t.common.search}</Button>
      </form>
      <Table
        head={[t.student.studentNo, t.student.nameMy, t.student.grade, t.student.type, t.student.guardian, ...(showMoney ? [t.finance.netFee, t.finance.paid, t.finance.outstanding] : [])]}
      >
        {res.rows.length === 0 && (
          <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-500">{t.common.noResults}</td></tr>
        )}
        {res.rows.map((r) => (
          <tr key={r.id} className="hover:bg-slate-50">
            <td className="px-3 py-2 font-mono text-xs"><Link className="text-brand underline" href={`/students/${r.id}`}>{r.studentNo}</Link>{r.admissionNo && <div className="text-slate-500">{t.roster.admissionNo} {r.admissionNo}</div>}</td>
            <td className="px-3 py-2">
              {r.nameMy}
              {r.status !== "ACTIVE" && <> <Badge tone="amber">{t.student[r.status]}</Badge></>}
            </td>
            <td className="px-3 py-2">{r.grade}{r.section ? ` / ${r.section}` : ""}</td>
            <td className="px-3 py-2">{r.studentType ? t.student[r.studentType] : "—"}</td>
            <td className="px-3 py-2 text-xs">{r.guardianName}<div className="text-slate-500">{r.guardianPhone}</div></td>
            {showMoney && (
              <>
                <td className="px-3 py-2 text-right"><Money value={r.balance?.netFee} /></td>
                <td className="px-3 py-2 text-right"><Money value={r.balance?.netPaid} /></td>
                <td className="px-3 py-2 text-right font-semibold"><Money value={r.balance?.outstanding} /></td>
              </>
            )}
          </tr>
        ))}
      </Table>
      <div className="flex items-center justify-end gap-2 text-sm">
        {page > 1 && <LinkButton variant="secondary" href={`/students?${qs(page - 1)}`}>{t.common.prev}</LinkButton>}
        {page * res.pageSize < res.total && <LinkButton variant="secondary" href={`/students?${qs(page + 1)}`}>{t.common.next}</LinkButton>}
      </div>
    </div>
  );
}
