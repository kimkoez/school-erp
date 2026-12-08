import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { getDict } from "@/i18n/server";
import { formatKyat } from "@/lib/money";
import { yangonDateString } from "@/lib/dates";
import { PrintButton } from "./print-button";
import { logoUrl } from "@/components/school-logo";

type Line = {
  studentNo: string; studentName: string; studentNameEn?: string | null; grade?: string; academicYear?: string; studentType?: "DAY" | "BOARDING";
  netAnnualFee?: string; previouslyPaid?: string; thisPayment: string; balanceAfter?: string; kind?: "ADVANCE"; creditAfter?: string;
};
type Snapshot = {
  paymentNo: string; receivedAt: string; total: string; receivedBy: string; confirmedBy: string;
  tenders: { method: string; amount: string; ref: string | null }[]; lines: Line[];
};

/** Official school receipt (spec §19), rendered from the snapshot frozen at confirmation. A4 or compact. */
export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ size?: string }> }) {
  await requireActor("receipt.issue");
  const { t, lang } = await getDict();
  const { id } = await params;
  const { size } = await searchParams;
  const r = await db.receipt.findUnique({ where: { id }, include: { payment: { include: { allocations: { take: 1 } } } } });
  if (!r) notFound();
  const s = r.snapshot as unknown as Snapshot;
  const school = await db.school.findFirst();
  const people = new Map((await db.user.findMany({ where: { id: { in: [s.receivedBy, s.confirmedBy] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const methods = new Map((await db.paymentMethod.findMany()).map((m) => [m.code, lang === "en" ? m.nameEn : m.nameMy]));
  const compact = size === "compact";
  const logo = logoUrl(school);
  const studentId = r.payment.allocations[0]?.studentId;
  const K = (v?: string) => (v === undefined ? "—" : `${formatKyat(BigInt(v))} ${t.common.kyat}`);
  const row = (label: string, value: React.ReactNode, strong = false) => (
    <div className={`flex justify-between gap-4 py-1 ${strong ? "text-base font-bold" : ""}`}>
      <span className="text-slate-600">{label}</span>
      <span className="num text-right">{value}</span>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {studentId && <Link href={`/students/${studentId}`} className="text-sm text-brand underline">← {t.common.back}</Link>}
        <span className="flex-1" />
        <Link href={`/receipts/${r.id}`} className={`rounded border px-3 py-1 text-sm ${!compact ? "border-brand font-semibold" : "border-slate-300"}`}>{t.pay.a4}</Link>
        <Link href={`/receipts/${r.id}?size=compact`} className={`rounded border px-3 py-1 text-sm ${compact ? "border-brand font-semibold" : "border-slate-300"}`}>{t.pay.compact}</Link>
        <PrintButton receiptId={r.id} label={t.pay.print} />
      </div>

      <article
        data-testid="receipt"
        className={`relative isolate mx-auto overflow-hidden bg-white text-slate-900 ${compact ? "w-[80mm] p-3 text-[12px]" : "w-full max-w-[190mm] rounded-lg border border-slate-200 p-8 text-sm print:border-0"}`}
      >
        {logo && (
          // Watermark: faint logo behind the receipt text (prints too; images are not "backgrounds").
          // eslint-disable-next-line @next/next/no-img-element -- served by our own route
          <img src={logo} alt="" aria-hidden data-testid="receipt-watermark"
            className={`pointer-events-none absolute -z-10 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 select-none object-contain opacity-[0.08] ${compact ? "w-[60mm]" : "w-[120mm]"}`} />
        )}
        <header className="relative border-b border-slate-300 pb-3 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route */}
          {logo && <img src={logo} alt="" className={`mx-auto mb-1 object-contain ${compact ? "h-10" : "h-16"}`} data-testid="receipt-logo" />}
          <div className={`${compact ? "text-sm" : "text-xl"} font-bold`}>{lang === "en" ? school?.nameEn : school?.nameMy}</div>
          {(school?.addressMy || school?.addressEn) && <div>{lang === "en" ? school?.addressEn ?? school?.addressMy : school?.addressMy ?? school?.addressEn}</div>}
          {school?.phone && <div className="num">☎ {school.phone}</div>}
          <div className={`mt-2 ${compact ? "text-sm" : "text-lg"} font-semibold`}>{t.pay.receiptTitle}</div>
        </header>

        <section className="border-b border-slate-300 py-2">
          {row(t.pay.receiptNo, <b className="font-mono">{r.receiptNo}</b>)}
          {row(t.pay.paymentNo, <span className="font-mono">{s.paymentNo}</span>)}
          {row(t.pay.receivedAt, yangonDateString(new Date(s.receivedAt)))}
          {row(t.pay.issuedAt, yangonDateString(r.issuedAt))}
          {r.printCount > 1 && row(t.pay.reprint, `${t.pay.copyNo} ${r.printCount}`)}
        </section>

        {s.lines.map((l, i) => (
          <section key={i} className="border-b border-slate-300 py-2">
            {row(t.pay.student, `${l.studentName} (${l.studentNo})`)}
            {l.kind !== "ADVANCE" ? (
              <>
                {row(`${t.student.grade} / ${t.student.academicYear}`, `${l.grade} · ${l.academicYear}`)}
                {l.studentType && row(t.student.type, t.student[l.studentType])}
                {row(t.finance.netFee, K(l.netAnnualFee))}
                {row(t.pay.previouslyPaid, K(l.previouslyPaid))}
                {row(t.pay.thisPayment, K(l.thisPayment), true)}
                {row(t.pay.balanceAfter, K(l.balanceAfter), true)}
              </>
            ) : (
              <>
                {row(t.pay.advance, K(l.thisPayment), true)}
                {row(t.pay.creditAfter, K(l.creditAfter))}
              </>
            )}
          </section>
        ))}

        <section className="border-b border-slate-300 py-2">
          {s.tenders.map((x, i) => (
            <div key={i}>
              {row(t.finance.method, methods.get(x.method) ?? x.method)}
              {x.ref && row(t.finance.reference, <span className="font-mono">{x.ref}</span>)}
            </div>
          ))}
          {row(t.finance.amount, K(s.total), true)}
          {row(t.pay.receivedBy, people.get(s.receivedBy) ?? "—")}
          {s.confirmedBy !== s.receivedBy && row(t.pay.confirmedBy, people.get(s.confirmedBy) ?? "—")}
        </section>

        <footer className={`grid ${compact ? "grid-cols-1" : "grid-cols-2"} gap-8 pt-10`}>
          <div className="border-t border-slate-400 pt-1 text-center text-xs">{t.pay.receivedBy} — {t.pay.signature}</div>
          {!compact && <div className="border-t border-slate-400 pt-1 text-center text-xs">{t.pay.student} / {t.student.guardian} — {t.pay.signature}</div>}
        </footer>
      </article>
    </div>
  );
}
