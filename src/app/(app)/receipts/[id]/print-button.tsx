"use client";
import { useTransition } from "react";
import { countPrintAction } from "./actions";

export function PrintButton({ receiptId, label }: { receiptId: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      data-testid="print-receipt"
      onClick={() =>
        start(async () => {
          await countPrintAction(receiptId);
          window.print();
        })
      }
      className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-fg hover:opacity-90 disabled:opacity-50"
    >
      🖨 {label}
    </button>
  );
}
