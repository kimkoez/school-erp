import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { getDict } from "@/i18n/server";
import { Badge, Card, Stat, Table } from "@/components/ui";
import type { RosterSummary, RosterError } from "@/modules/imports/roster-import";
import { RosterBatchActions } from "../forms";

const ORDER = ["KG", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8", "G9", "G10", "G11", "G12"];

export default async function RosterBatchPage({ params }: { params: Promise<{ id: string }> }) {
  await requireActor("student.import");
  const { t } = await getDict();
  const r = t.roster;
  const { id } = await params;
  const b = await db.importBatch.findUnique({ where: { id } });
  if (!b || b.kind !== "students") notFound();
  const s = b.summary as unknown as RosterSummary & { created?: number };
  const errors = (b.errors ?? []) as unknown as RosterError[];
  const flagged = s.rows.filter((x) => x.warnings.some((w) => !w.startsWith("ကျား")));
  return (
    <div className="space-y-4">
      <Link href="/imports/students" className="text-sm text-brand underline">← {t.common.back}</Link>
      <h1 className="text-lg font-semibold">{r.title} · {b.fileName} <Badge tone={b.status === "committed" ? "green" : b.status === "previewed" ? "amber" : "slate"}>{r[b.status as "previewed"] ?? b.status}</Badge></h1>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="roster-stats">
        <Stat label={r.rows} value={s.rows.length} />
        <Stat label={b.status === "committed" ? r.created : r.newStudents} value={b.status === "committed" ? s.created ?? 0 : s.newCount} />
        <Stat label={r.existing} value={s.existingCount} />
        <Stat label={r.errors} value={errors.length} />
      </div>
      <Card title={r.byGrade}>
        <div className="flex flex-wrap gap-2">
          {ORDER.filter((g) => s.byGrade[g]).map((g) => <span key={g} className="rounded border border-slate-200 px-3 py-1 text-sm">{g}: <b className="num">{s.byGrade[g]}</b></span>)}
        </div>
        <p className="mt-3 text-xs text-slate-500">{r.typeNote}</p>
      </Card>
      {b.status === "previewed" && <RosterBatchActions t={t} batchId={b.id} newCount={s.newCount} />}
      {errors.length > 0 && (
        <Card title={r.errors}>
          <Table head={["Sheet", "Row", r.problem]}>
            {errors.map((e, i) => <tr key={i}><td className="px-3 py-2">{e.sheet}</td><td className="num px-3 py-2">{e.row}</td><td className="px-3 py-2 text-red-700">{e.message}</td></tr>)}
          </Table>
        </Card>
      )}
      {(s.missingAdmissionNo > 0 || s.duplicateAdmissionNos.length > 0) && (
        <Card title={`${r.check} (${flagged.length})`}>
          <p className="mb-2 text-xs text-slate-500">{r.checkNote}</p>
          <Table head={[t.student.grade, r.admissionNo, t.student.nameMy, r.problem]}>
            {flagged.map((x, i) => (
              <tr key={i}>
                <td className="px-3 py-2">{x.gradeCode}</td>
                <td className="num px-3 py-2">{x.admissionNo ?? "—"}</td>
                <td className="px-3 py-2">{x.nameMy}</td>
                <td className="px-3 py-2 text-amber-800">{x.warnings.filter((w) => !w.startsWith("ကျား")).join("၊ ")}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}
