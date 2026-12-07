"use client";
import { useActionState } from "react";
import { Button, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { confirmAction, rejectAction, type QueueState } from "./actions";

export function QueueActions({ t, paymentId, canConfirm, canReject }: { t: Dictionary; paymentId: string; canConfirm: boolean; canReject: boolean }) {
  const [c, confirm, cp] = useActionState<QueueState, FormData>(confirmAction, {});
  const [r, reject, rp] = useActionState<QueueState, FormData>(rejectAction, {});
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        {canConfirm && (
          <form action={confirm}>
            <input type="hidden" name="paymentId" value={paymentId} />
            <Button type="submit" disabled={cp || rp} className="px-3 py-1 text-xs" data-testid="queue-confirm">{t.pay.confirm}</Button>
          </form>
        )}
        {canReject && (
          <form action={reject} className="flex gap-1">
            <input type="hidden" name="paymentId" value={paymentId} />
            <input name="reason" required placeholder={t.pay.rejectReason} className={`${inputCls} w-40 py-1 text-xs`} />
            <Button type="submit" variant="secondary" disabled={cp || rp} className="px-3 py-1 text-xs">{t.pay.reject}</Button>
          </form>
        )}
      </div>
      {(c.error || r.error) && <p className="text-xs text-red-700">{c.error ?? r.error}</p>}
    </div>
  );
}
