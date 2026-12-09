import Link from "next/link";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { getDict } from "@/i18n/server";
import { Badge, Card, Table } from "@/components/ui";
import { RosterUploadForm } from "./forms";

export default async function RosterImportPage() {
  await requireActor("student.import");
  const { t } = await getDict();
  const years = await db.academicYear.findMany({ where: { status: "ACTIVE" }, orderBy: { startDate: "desc" }, select: { id: true, code: true } });
  const batches = await db.importBatch.findMany({ where: { kind: "students" }, orderBy: { createdAt: "desc" }, take: 20 });
  const tone = { previewed: "amber", committed: "green", cancelled: "slate" } as const;
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">{t.roster.title}</h1>
      <Card>
        <p className="mb-3 text-sm text-slate-600">{t.roster.intro}</p>
        <RosterUploadForm t={t} years={years} />
      </Card>
      {batches.length > 0 && (
        <Card title={t.imports.history}>
          <Table head={[t.imports.file, t.roster.rows, t.finance.statusLabel, ""]}>
            {batches.map((b) => (
              <tr key={b.id}>
                <td className="px-3 py-2">{b.fileName}</td>
                <td className="num px-3 py-2">{b.okRows}</td>
                <td className="px-3 py-2"><Badge tone={tone[b.status as keyof typeof tone] ?? "slate"}>{t.roster[b.status as "previewed"] ?? b.status}</Badge></td>
                <td className="px-3 py-2"><Link href={`/imports/students/${b.id}`} className="text-brand underline">{t.common.view}</Link></td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}
