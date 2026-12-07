import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { Badge, Card, Money, Stat, Table } from "@/components/ui";
import type { OpeningPreviewSummary, RowError } from "@/modules/imports/opening-import";
import { BatchActions } from "../forms";

const TONE = { previewed: "amber", committed: "green", cancelled: "slate", failed: "red" } as const;

export default async function OpeningBatchPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  if (!can(actor, "student.import") && !can(actor, "import.approve")) redirect("/forbidden");
  const { t, lang } = await getDict();
  const i = t.imports;
  const { id } = await params;
  const b = await db.importBatch.findUnique({ where: { id } });
  if (!b || b.kind !== "opening_balances") notFound();
  const s = b.summary as unknown as OpeningPreviewSummary;
  const errors = (b.errors as unknown as RowError[] | null) ?? [];
  const uploader = await db.user.findUnique({ where: { id: b.createdBy }, select: { name: true } });
  const warned = s.rows.filter((r) => r.warnings.length);
  const isOpen = b.status === "previewed";
  const canCommit = isOpen && errors.length === 0 && can(actor, "import.approve") && actor.userId !== b.createdBy;
  const K = (v: string) => <Money value={BigInt(v)} />;
  const labels: Record<string, string> = { netFees: i.netFees, paidSoFar: i.paidSoFar, advanceCredit: i.advance, outstanding: i.outstanding };

  return (
    <div className="space-y-4">
      <Link href="/imports/opening" className="text-sm text-brand underline">← {i.history}</Link>
      <h1 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
        {b.fileName}
        <Badge tone={TONE[b.status as keyof typeof TONE] ?? "slate"}>{i[b.status as keyof typeof TONE] ?? b.status}</Badge>
      </h1>
      <p className="text-sm text-slate-600">
        {i.by}: {uploader?.name ?? "—"} · {i.asOf}: <span className="num">{s.asOfDate}</span> · {i.rows}: <span className="num">{b.totalRows}</span>
      </p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={i.students} value={`${s.totals.students} (${i.newStudents} ${s.totals.newStudents})`} />
        <Stat label={i.netFees} value={K(s.totals.netFees)} />
        <Stat label={i.discounts} value={K(s.totals.discounts)} />
        <Stat label={i.paidSoFar} value={K(s.totals.paidSoFar)} />
        <Stat label={i.advance} value={K(s.totals.advanceCredit)} />
        <Stat label={i.outstanding} value={K(s.totals.outstanding)} />
        <Stat label={i.errors} value={<span className={errors.length ? "text-red-700" : ""} data-testid="error-count">{b.errorRows}</span>} />
      </div>

      {s.reconciliation && (
        <Card title={i.reconciliation}>
          <Table head={["", i.expected, i.actual, i.match]}>
            {Object.entries(s.reconciliation).map(([k, v]) => (
              <tr key={k}>
                <td className="px-3 py-2">{labels[k] ?? k}</td>
                <td className="px-3 py-2 text-right">{K(v.expected)}</td>
                <td className="px-3 py-2 text-right">{K(v.actual)}</td>
                <td className="px-3 py-2"><Badge tone={v.ok ? "green" : "red"}>{v.ok ? "✓" : "✗"}</Badge></td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {errors.length > 0 && (
        <Card title={`${i.errorRows} (${b.errorRows})`}>
          <p className="mb-2 text-sm text-red-700">{i.fixErrors}</p>
          <a href={`/imports/opening/${b.id}/errors`} className="mb-3 inline-block text-sm font-semibold text-brand underline">{i.downloadErrors}</a>
          <Table head={[i.rows, "Student ID", i.column, i.message]}>
            {errors.slice(0, 300).map((e, n) => (
              <tr key={n}>
                <td className="num px-3 py-2">{e.row}</td>
                <td className="px-3 py-2">{e.studentNo}</td>
                <td className="px-3 py-2 font-mono text-xs">{e.column}</td>
                <td className="px-3 py-2">{e.message}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {warned.length > 0 && (
        <Card title={`${i.warnings} (${warned.length})`}>
          <ul className="list-disc space-y-1 pl-5 text-sm text-amber-800">
            {warned.slice(0, 100).map((r) => <li key={r.row}>Row {r.row} · {r.studentNo}: {r.warnings.join("; ")}</li>)}
          </ul>
        </Card>
      )}

      {isOpen && (
        <Card>
          <p className="mb-3 text-sm text-slate-600">{canCommit ? i.commitHelp : i.makerChecker}</p>
          <BatchActions t={t} batchId={b.id} canCommit={canCommit} />
        </Card>
      )}

      <Card title={i.preview}>
        <Table head={[i.rows, "Student ID", t.student.nameMy, t.home.grade, t.student.type, i.netFees, i.discounts, i.paidSoFar, i.advance, i.outstanding]}>
          {s.rows.slice(0, 200).map((r) => {
            const net = BigInt(r.annualFee) - BigInt(r.discount);
            return (
              <tr key={r.row}>
                <td className="num px-3 py-2">{r.row}</td>
                <td className="px-3 py-2">{r.studentNo}{r.existingStudent && <span className="ml-1 text-xs text-slate-500">(update)</span>}</td>
                <td className="px-3 py-2">{lang === "en" && r.nameEn ? r.nameEn : r.nameMy}</td>
                <td className="px-3 py-2">{r.gradeCode}</td>
                <td className="px-3 py-2">{t.student[r.studentType]}</td>
                <td className="px-3 py-2 text-right"><Money value={net} /></td>
                <td className="px-3 py-2 text-right"><Money value={BigInt(r.discount)} /></td>
                <td className="px-3 py-2 text-right"><Money value={BigInt(r.paidSoFar)} /></td>
                <td className="px-3 py-2 text-right"><Money value={BigInt(r.advanceCredit)} /></td>
                <td className="px-3 py-2 text-right"><Money value={net - BigInt(r.paidSoFar)} /></td>
              </tr>
            );
          })}
        </Table>
      </Card>
    </div>
  );
}
