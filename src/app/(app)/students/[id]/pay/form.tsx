"use client";
import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { Button, Card, Field, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { receiveAction, uploadSlipAction, checkRefAction, type PayState, type SlipState } from "./actions";

type Account = { id: string; name: string; type: string; masked: string | null; requiresRef: boolean };

export function PayForm(props: {
  t: Dictionary;
  studentId: string;
  idempotencyKey: string;
  accounts: Account[];
  today: string;
  dueNow: string;
  canConfirmCash: boolean;
  canConfirmOnline: boolean;
}) {
  const { t, accounts } = props;
  const [state, action, pending] = useActionState<PayState, FormData>(receiveAction, {});
  const cashAccounts = accounts.filter((a) => a.type === "CASH");
  const onlineAccounts = accounts.filter((a) => a.type !== "CASH");
  const [mode, setMode] = useState<"CASH" | "ONLINE">(cashAccounts.length ? "CASH" : "ONLINE");
  const list = mode === "CASH" ? cashAccounts : onlineAccounts;
  const [accountId, setAccountId] = useState(list[0]?.id ?? "");
  const acct = accounts.find((a) => a.id === accountId) ?? list[0];
  const instant = mode === "CASH" ? props.canConfirmCash : props.canConfirmOnline;
  const [slip, setSlip] = useState<SlipState>({});
  const [reading, startReading] = useTransition();
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const [date, setDate] = useState(props.today);
  const [refDup, setRefDup] = useState<{ paymentNo: string; studentName?: string }[]>([]);
  const onSlip = (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("slip", file);
    startReading(async () => {
      const r = await uploadSlipAction(fd);
      setSlip(r);
      if (r.fields?.amount) setAmount(Number(r.fields.amount).toLocaleString("en-US"));
      if (r.fields?.transactionRef) setRef(r.fields.transactionRef);
      if (r.fields?.date && r.fields.date <= props.today) setDate(r.fields.date);
      setRefDup([]);
    });
  };
  const blocked = !!slip.duplicates?.some((d) => d.kind === "same_image");
  const last4Mismatch = mode === "ONLINE" && slip.fields?.receiverLast4 && acct?.masked && !acct.masked.endsWith(slip.fields.receiverLast4);

  if (state.pendingPaymentNo)
    return (
      <Card>
        <p className="text-sm text-amber-800" data-testid="pay-pending">{t.pay.waitNotice}</p>
        <p className="num mt-2 font-mono">{state.pendingPaymentNo}</p>
        <Link href={`/students/${props.studentId}`} className="mt-3 inline-block text-sm text-brand underline">← {t.common.back}</Link>
      </Card>
    );

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="studentId" value={props.studentId} />
      <input type="hidden" name="idempotencyKey" value={props.idempotencyKey} />
      <input type="hidden" name="financialAccountId" value={acct?.id ?? ""} />
      {mode === "ONLINE" && slip.fileId && <input type="hidden" name="evidenceFileId" value={slip.fileId} />}
      <Card title={t.pay.howPaid}>
        <div className="grid grid-cols-2 gap-3">
          {(["CASH", "ONLINE"] as const).map((m) => (
            <button
              key={m}
              type="button"
              data-testid={`mode-${m}`}
              onClick={() => {
                setMode(m);
                setSlip({});
                setAccountId((m === "CASH" ? cashAccounts : onlineAccounts)[0]?.id ?? "");
              }}
              className={`rounded-lg border-2 px-4 py-4 text-base font-semibold ${mode === m ? "border-brand bg-brand text-brand-fg" : "border-slate-300 bg-white"}`}
            >
              {m === "CASH" ? `💵 ${t.pay.cash}` : `📱 ${t.pay.online}`}
            </button>
          ))}
        </div>
        {list.length > 1 && (
          <div className="mt-3">
            <Field label={t.pay.account}>
              <select className={inputCls} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {list.map((a) => <option key={a.id} value={a.id}>{a.name}{a.masked ? ` (${a.masked})` : ""}</option>)}
              </select>
            </Field>
          </div>
        )}
        {list.length === 1 && <p className="mt-3 text-sm text-slate-600">{t.pay.account}: <b>{acct?.name}</b>{acct?.masked ? ` (${acct.masked})` : ""}</p>}
        {list.length === 0 && <p className="mt-3 text-sm text-red-700">{t.pay.noAccounts}</p>}
      </Card>
      {mode === "ONLINE" && (
        <Card title={t.pay.slip}>
          <div className="grid gap-4 md:grid-cols-[1fr_200px]">
            <div className="space-y-2">
              <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className={inputCls} data-testid="slip-file" onChange={(e) => onSlip(e.target.files?.[0])} />
              <p className="text-xs text-slate-500">{t.pay.slipHelp}</p>
              {reading && <p className="text-sm text-slate-600" data-testid="slip-reading">⏳ {t.pay.reading}</p>}
              {slip.error && <p className="text-sm text-red-700">{slip.error}</p>}
              {slip.fileId && !reading && (
                <p className="text-sm text-slate-700" data-testid="slip-read">
                  {slip.ocrAvailable === false ? t.pay.ocrOff : t.pay.ocrDone}
                  {slip.fields && Object.values(slip.fields).every((v) => v === null) && slip.ocrAvailable !== false && ` ${t.pay.ocrNothing}`}
                </p>
              )}
              {slip.duplicates && slip.duplicates.length > 0 && (
                <div className="rounded-md border border-red-300 bg-red-50 p-2 text-sm text-red-800" data-testid="slip-duplicate">
                  ⚠️ {blocked ? t.pay.dupImage : t.pay.dupRef}
                  <ul className="list-disc pl-5">
                    {[...new Map(slip.duplicates.map((d) => [d.paymentNo, d])).values()].map((d, i) => <li key={i}>{d.paymentNo} · {d.studentName ?? ""} · {t.finance[d.status as "CONFIRMED"] ?? d.status}</li>)}
                  </ul>
                </div>
              )}
              {last4Mismatch && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-800">⚠️ {t.pay.wrongReceiver} (****{slip.fields!.receiverLast4})</p>}
            </div>
            {slip.fileId && (
              <a href={`/evidence/${slip.fileId}`} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image */}
                <img src={`/evidence/${slip.fileId}`} alt="slip" className="max-h-80 w-full rounded border object-contain" />
              </a>
            )}
          </div>
        </Card>
      )}
      <Card>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label={t.pay.amount} hint={`${t.pay.dueNow}: ${props.dueNow} · ${t.pay.creditNote}`}>
            <input name="amount" inputMode="numeric" required autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} num text-lg`} placeholder="0" data-testid="pay-amount" />
          </Field>
          <Field label={t.pay.date}>
            <input name="transactionDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} max={props.today} required className={inputCls} />
          </Field>
          {mode === "ONLINE" && (
            <Field label={t.pay.txId}>
              <input
                name="transactionRef"
                required={acct?.requiresRef ?? true}
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                onBlur={async () => setRefDup(ref.trim().length >= 6 ? await checkRefAction(ref) : [])}
                className={`${inputCls} font-mono`}
                data-testid="pay-ref"
              />
              {refDup.length > 0 && <span className="mt-1 block text-xs text-red-700">⚠️ {t.pay.dupRef}: {refDup.map((d) => d.paymentNo).join(", ")}</span>}
            </Field>
          )}
          <Field label={t.pay.slipNo}><input name="slipNo" className={inputCls} /></Field>
          <Field label={t.pay.note}><input name="note" className={inputCls} /></Field>
        </div>
      </Card>
      {state.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
      <Button type="submit" disabled={pending || reading || !acct || (mode === "ONLINE" && blocked)} className="w-full py-3 text-base md:w-auto" data-testid="pay-submit">
        {instant ? t.pay.submit : t.pay.submitPending}
      </Button>
    </form>
  );
}
