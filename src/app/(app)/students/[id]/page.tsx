import { notFound } from "next/navigation";
import Link from "next/link";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { db } from "@/lib/db";
import { getAssessmentBalance, getStudentCredit } from "@/modules/finance/balances";
import { getBoardingSplit } from "@/modules/finance/boarding-split";
import { Badge, Card, LinkButton, Money, Stat, Table } from "@/components/ui";
import { formatKyat } from "@/lib/money";
import { yangonDateString } from "@/lib/dates";

/** Student finance profile (spec §20). Read-only for now; recording payments from here comes with the cashier screens. */
export default async function StudentProfile({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("student.read");
  const { t } = await getDict();
  const { id } = await params;
  const s = await db.student.findUnique({
    where: { id },
    include: {
      guardians: { include: { guardian: { include: { students: { include: { student: true } } } } } },
      enrollments: { orderBy: { startDate: "desc" }, include: { grade: true, section: true, academicYear: true, assessment: true } },
    },
  });
  if (!s) notFound();
  const showMoney = can(actor, "report.finance") || can(actor, "payment.create");
  const current = s.enrollments[0];
  const data = showMoney
    ? await db.$transaction(async (tx) => ({
        bal: current?.assessment ? await getAssessmentBalance(tx, current.assessment.id) : null,
        split: current?.assessment ? await getBoardingSplit(tx, current.assessment.id) : null,
        credit: await getStudentCredit(tx, s.id),
      }))
    : null;
  const payments = showMoney
    ? await db.paymentAllocation.findMany({
        where: { studentId: s.id },
        orderBy: { payment: { transactionDate: "desc" } },
        include: { payment: { include: { tenders: { include: { paymentMethod: true } }, receipt: true } }, assessment: { include: { enrollment: { include: { academicYear: true } } } } },
      })
    : [];
  const adjustments = showMoney && current?.assessment
    ? await db.feeAdjustment.findMany({ where: { assessmentId: current.assessment.id }, orderBy: { requestedAt: "desc" } })
    : [];
  const people = new Map(
    (await db.user.findMany({ where: { id: { in: [...new Set(payments.map((a) => a.payment.enteredBy))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
  );
  const siblings = s.guardians.flatMap((g) => g.guardian.students.map((x) => x.student)).filter((x) => x.id !== s.id);
  const bal = data?.bal;
  const pct = bal && bal.netFee > BigInt(0) ? Number((bal.netPaid * BigInt(1000)) / bal.netFee) / 10 : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-lg font-semibold">{s.nameMy}</h1>
        <span className="text-slate-500">{s.nameEn}</span>
        <span className="font-mono text-sm">{s.studentNo}</span>
        {s.admissionNo && <span className="text-sm text-slate-600">{t.roster.admissionNo} <b className="num">{s.admissionNo}</b></span>}
        {s.gender && <span className="text-sm text-slate-600">{s.gender === "MALE" ? t.roster.male : t.roster.female}</span>}
        <Badge tone={s.status === "ACTIVE" ? "green" : "amber"}>{t.student[s.status]}</Badge>
        {can(actor, "payment.create") && (
          <LinkButton href={`/students/${s.id}/pay`} className="ml-auto" data-testid="pay-button">💵 {t.pay.button}</LinkButton>
        )}
        {current && (
          <span className="text-sm text-slate-600">
            {current.academicYear.code} · {current.grade.code}{current.section ? `/${current.section.name}` : ""} · {t.student[current.studentType]}
          </span>
        )}
      </div>

      {showMoney && (
        current?.assessment && bal ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <Stat label={t.finance.netFee} value={<Money value={bal.netFee} />} />
            <Stat label={t.finance.paid} value={<Money value={bal.netPaid} />} />
            <Stat label={t.finance.outstanding} value={<Money value={bal.outstanding} />} />
            <Stat label={t.finance.credit} value={<Money value={data!.credit} />} />
            <Stat label={t.finance.paidPct} value={pct === null ? "—" : `${pct}%`} />
            <Stat label={t.finance.discounts} value={<Money value={bal.discounts} />} />
          </div>
        ) : (
          <Card><p className="text-sm text-slate-600">{t.finance.notAssessed}</p></Card>
        )
      )}

      {showMoney && data?.split && (
        <Card title={<>{t.finance.boardingSplit} {!data.split.confirmed && <Badge tone="amber">{t.common.provisional}</Badge>}</>}>
          <p className="num text-sm">
            {t.finance.tuitionPart}: {formatKyat(data.split.tuition)} · {t.finance.dormPart}: {formatKyat(data.split.dormitory)}
          </p>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t.student.guardian}>
          {s.guardians.map((g) => (
            <p key={g.guardianId} className="text-sm">
              {g.guardian.nameMy} ({t.student[g.relationship as "MOTHER"] ?? g.relationship}) · <span className="num">{g.guardian.phone}</span>
            </p>
          ))}
          {siblings.length > 0 && (
            <p className="mt-2 text-sm">
              {t.student.siblings}:{" "}
              {siblings.map((x) => (
                <Link key={x.id} href={`/students/${x.id}`} className="mr-2 text-brand underline">{x.nameMy}</Link>
              ))}
            </p>
          )}
        </Card>
        {s.financeNote && <Card title={t.student.financeNote}><p className="text-sm">{s.financeNote}</p></Card>}
      </div>

      {showMoney && (
        <Card title={t.finance.payments}>
          <Table head={[t.finance.date, t.student.academicYear, t.finance.amount, t.finance.method, t.finance.reference, t.pay.receivedBy, t.finance.statusLabel, t.finance.receipt]}>
            {payments.length === 0 && <tr><td colSpan={8} className="px-3 py-4 text-center text-slate-500">{t.common.noResults}</td></tr>}
            {payments.map((a) => (
              <tr key={a.id}>
                <td className="px-3 py-2 num">{yangonDateString(a.payment.transactionDate)}</td>
                <td className="px-3 py-2">{a.assessment?.enrollment.academicYear.code ?? t.finance.credit}</td>
                <td className="px-3 py-2 text-right"><Money value={a.amount} /></td>
                <td className="px-3 py-2">{a.payment.tenders.map((x) => x.paymentMethod.nameMy).join(" + ")}</td>
                <td className="px-3 py-2 font-mono text-xs">{a.payment.tenders.map((x) => x.transactionRef).filter(Boolean).join(", ")}</td>
                <td className="px-3 py-2">{people.get(a.payment.enteredBy) ?? "—"}</td>
                <td className="px-3 py-2"><Badge tone={a.payment.status === "CONFIRMED" ? "green" : a.payment.status === "PENDING_VERIFICATION" ? "amber" : "slate"}>{t.finance[a.payment.status]}</Badge></td>
                <td className="px-3 py-2 font-mono text-xs">{a.payment.receipt ? <Link href={`/receipts/${a.payment.receipt.id}`} className="text-brand underline">{a.payment.receipt.receiptNo}</Link> : "—"}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {showMoney && adjustments.length > 0 && (
        <Card title={t.finance.adjustments}>
          <Table head={[t.finance.date, t.finance.amount, t.finance.reason, t.finance.statusLabel]}>
            {adjustments.map((a) => (
              <tr key={a.id}>
                <td className="px-3 py-2 num">{yangonDateString(a.requestedAt)}</td>
                <td className="px-3 py-2 text-right"><Money value={a.amount} /></td>
                <td className="px-3 py-2">{a.reason}</td>
                <td className="px-3 py-2"><Badge tone={a.status === "APPROVED" ? "green" : a.status === "PENDING" ? "amber" : "red"}>{t.finance[a.status]}</Badge></td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}
