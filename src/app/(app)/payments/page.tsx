import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { yangonDateString } from "@/lib/dates";
import { maySelfConfirm } from "@/modules/finance/payments";
import { Badge, Card, Money, Table } from "@/components/ui";
import { QueueActions } from "./forms";

/** Confirmation queue + payment log: who received, who confirmed, which receipt (spec §16, §34). */
export default async function PaymentsPage() {
  const actor = await requireActor();
  if (!can(actor, "payment.create") && !can(actor, "payment.confirm")) redirect("/forbidden");
  const { t, lang } = await getDict();
  const include = {
    tenders: { include: { paymentMethod: true, financialAccount: true } },
    allocations: { include: { student: true } },
    receipt: true,
    evidence: { select: { fileId: true } },
  } as const;
  const pending = await db.payment.findMany({ where: { status: "PENDING_VERIFICATION" }, orderBy: { enteredAt: "asc" }, include });
  const recent = await db.payment.findMany({ where: { status: { not: "PENDING_VERIFICATION" } }, orderBy: { enteredAt: "desc" }, take: 100, include });
  const ids = [...new Set([...pending, ...recent].flatMap((p) => [p.enteredBy, p.confirmedBy].filter((x): x is string => !!x)))];
  const people = new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const selfOk = new Map<string, boolean>();
  for (const p of pending) selfOk.set(p.id, await db.$transaction((tx) => maySelfConfirm(tx, p.tenders.map((x) => x.paymentMethod.kind))));

  const students = (p: (typeof pending)[number]) => [...new Map(p.allocations.map((a) => [a.studentId, a.student])).values()];
  const method = (p: (typeof pending)[number]) => p.tenders.map((x) => `${lang === "en" ? x.paymentMethod.nameEn : x.paymentMethod.nameMy} → ${x.financialAccount.name}`).join(", ");
  const refs = (p: (typeof pending)[number]) => p.tenders.map((x) => x.transactionRef).filter(Boolean).join(", ");
  const tone = { CONFIRMED: "green", REJECTED: "red", REVERSED: "red", DRAFT: "slate", CANCELLED: "slate", PARTIALLY_REFUNDED: "amber", REFUNDED: "amber", PENDING_VERIFICATION: "amber" } as const;

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">{t.pay.nav}</h1>
      <Card title={`${t.pay.queue} (${pending.length})`}>
        {pending.length === 0 ? (
          <p className="text-sm text-slate-500">{t.common.noResults}</p>
        ) : (
          <Table head={[t.finance.date, t.pay.student, t.finance.amount, t.finance.method, t.finance.reference, t.pay.slip, t.pay.receivedBy, ""]}>
            {pending.map((p) => (
              <tr key={p.id} data-testid="queue-row">
                <td className="num px-3 py-2">{yangonDateString(p.transactionDate)}</td>
                <td className="px-3 py-2">{students(p).map((s) => <Link key={s.id} href={`/students/${s.id}`} className="mr-2 text-brand underline">{s.nameMy}</Link>)}</td>
                <td className="px-3 py-2 text-right"><Money value={p.totalAmount} /></td>
                <td className="px-3 py-2 text-xs">{method(p)}</td>
                <td className="px-3 py-2 font-mono text-xs">{refs(p)}</td>
                <td className="px-3 py-2">
                  {p.evidence.length && can(actor, "payment.evidence.view")
                    ? p.evidence.map((e) => (
                        <a key={e.fileId} href={`/evidence/${e.fileId}`} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image */}
                          <img src={`/evidence/${e.fileId}?thumb=1`} alt={t.pay.viewSlip} className="h-16 rounded border" />
                        </a>
                      ))
                    : "—"}
                </td>
                <td className="px-3 py-2">{people.get(p.enteredBy) ?? "—"}</td>
                <td className="px-3 py-2">
                  <QueueActions
                    t={t}
                    paymentId={p.id}
                    canConfirm={can(actor, "payment.confirm") && (p.enteredBy !== actor.userId || selfOk.get(p.id) === true)}
                    canReject={can(actor, "payment.reject")}
                  />
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Card title={t.pay.recent}>
        <Table head={[t.finance.date, t.pay.student, t.finance.amount, t.finance.method, t.pay.receivedBy, t.pay.confirmedBy, t.finance.statusLabel, t.pay.receiptNo]}>
          {recent.map((p) => (
            <tr key={p.id}>
              <td className="num px-3 py-2">{yangonDateString(p.transactionDate)}</td>
              <td className="px-3 py-2">{students(p).map((s) => <Link key={s.id} href={`/students/${s.id}`} className="mr-2 text-brand underline">{s.nameMy}</Link>)}</td>
              <td className="px-3 py-2 text-right"><Money value={p.totalAmount} /></td>
              <td className="px-3 py-2 text-xs">{method(p)}</td>
              <td className="px-3 py-2">{people.get(p.enteredBy) ?? "—"}</td>
              <td className="px-3 py-2">{p.confirmedBy ? people.get(p.confirmedBy) ?? "—" : "—"}</td>
              <td className="px-3 py-2"><Badge tone={tone[p.status]}>{t.finance[p.status]}</Badge></td>
              <td className="px-3 py-2 font-mono text-xs">{p.receipt ? <Link href={`/receipts/${p.receipt.id}`} className="text-brand underline">{p.receipt.receiptNo}</Link> : "—"}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
