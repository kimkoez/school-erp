"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { Button, Card, Field, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { receiveAction, type PayState } from "./actions";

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
      <Card title={t.pay.howPaid}>
        <div className="grid grid-cols-2 gap-3">
          {(["CASH", "ONLINE"] as const).map((m) => (
            <button
              key={m}
              type="button"
              data-testid={`mode-${m}`}
              onClick={() => {
                setMode(m);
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
      <Card>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label={t.pay.amount} hint={`${t.pay.dueNow}: ${props.dueNow} · ${t.pay.creditNote}`}>
            <input name="amount" inputMode="numeric" required autoFocus className={`${inputCls} num text-lg`} placeholder="0" data-testid="pay-amount" />
          </Field>
          <Field label={t.pay.date}>
            <input name="transactionDate" type="date" defaultValue={props.today} max={props.today} required className={inputCls} />
          </Field>
          {mode === "ONLINE" && (
            <Field label={t.pay.txId}>
              <input name="transactionRef" required={acct?.requiresRef ?? true} className={`${inputCls} font-mono`} data-testid="pay-ref" />
            </Field>
          )}
          <Field label={t.pay.slipNo}><input name="slipNo" className={inputCls} /></Field>
          <Field label={t.pay.note}><input name="note" className={inputCls} /></Field>
        </div>
      </Card>
      {state.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
      <Button type="submit" disabled={pending || !acct} className="w-full py-3 text-base md:w-auto" data-testid="pay-submit">
        {instant ? t.pay.submit : t.pay.submitPending}
      </Button>
    </form>
  );
}
