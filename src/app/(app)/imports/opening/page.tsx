import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { yangonDateString } from "@/lib/dates";
import { Badge, Card, Table } from "@/components/ui";
import { UploadForm } from "./forms";

const TONE = { previewed: "amber", committed: "green", cancelled: "slate", failed: "red" } as const;

export default async function OpeningImportPage() {
  const actor = await requireActor();
  if (!can(actor, "student.import") && !can(actor, "import.approve")) redirect("/forbidden");
  const { t } = await getDict();
  const i = t.imports;
  const years = await db.academicYear.findMany({ where: { status: "ACTIVE" }, orderBy: { startDate: "desc" }, select: { id: true, code: true } });
  const batches = await db.importBatch.findMany({ where: { kind: "opening_balances" }, orderBy: { createdAt: "desc" }, take: 50 });
  const users = new Map((await db.user.findMany({ where: { id: { in: batches.map((b) => b.createdBy) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">{i.title}</h1>
      <p className="text-sm text-slate-600">{i.intro}</p>
      <Card title={i.step1}>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download from a route handler */}
        <a href="/imports/opening/template" download className="text-sm font-semibold text-brand underline" data-testid="template-link">{i.download}</a>
      </Card>
      {can(actor, "student.import") && (
        <Card title={i.step2}>
          {years.length ? <UploadForm t={t} years={years} today={yangonDateString(new Date())} /> : <p className="text-sm text-slate-500">{t.home.noYear}</p>}
        </Card>
      )}
      <Card title={i.step3}><p className="text-sm text-slate-600">{i.makerChecker}</p></Card>
      <h2 className="text-sm font-semibold text-slate-600">{i.history}</h2>
      {batches.length === 0 ? (
        <p className="text-sm text-slate-500">{i.empty}</p>
      ) : (
        <Table head={[i.when, i.file, i.status, i.rows, i.ok, i.errors, i.by]}>
          {batches.map((b) => (
            <tr key={b.id}>
              <td className="num px-3 py-2">{b.createdAt.toISOString().slice(0, 16).replace("T", " ")}</td>
              <td className="px-3 py-2"><Link className="text-brand underline" href={`/imports/opening/${b.id}`}>{b.fileName}</Link></td>
              <td className="px-3 py-2"><Badge tone={TONE[b.status as keyof typeof TONE] ?? "slate"}>{i[b.status as keyof typeof TONE] ?? b.status}</Badge></td>
              <td className="num px-3 py-2">{b.totalRows}</td>
              <td className="num px-3 py-2">{b.okRows}</td>
              <td className="num px-3 py-2">{b.errorRows}</td>
              <td className="px-3 py-2">{users.get(b.createdBy) ?? "—"}</td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
