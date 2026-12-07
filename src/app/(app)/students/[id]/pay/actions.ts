"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { DomainError } from "@/modules/common/errors";
import { receivePayment } from "@/modules/finance/receive";

export type PayState = { error?: string; pendingPaymentNo?: string };

export async function receiveAction(_: PayState, fd: FormData): Promise<PayState> {
  const actor = await requireActor("payment.create");
  const studentId = String(fd.get("studentId") ?? "");
  let result;
  try {
    result = await receivePayment(db, actor, {
      idempotencyKey: String(fd.get("idempotencyKey") ?? ""),
      studentId,
      amount: String(fd.get("amount") ?? ""),
      financialAccountId: String(fd.get("financialAccountId") ?? ""),
      transactionDate: String(fd.get("transactionDate") ?? ""),
      transactionRef: String(fd.get("transactionRef") ?? "") || undefined,
      slipNo: String(fd.get("slipNo") ?? "") || undefined,
      note: String(fd.get("note") ?? "") || undefined,
    });
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    if (e && typeof e === "object" && "issues" in e) return { error: "ပမာဏ နှင့် account ကို စစ်ပါ။" };
    throw e;
  }
  revalidatePath(`/students/${studentId}`);
  revalidatePath("/payments");
  if (result.receipt) redirect(`/receipts/${result.receipt.id}?new=1`);
  return { pendingPaymentNo: result.payment.paymentNo };
}
