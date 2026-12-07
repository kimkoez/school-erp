"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { DomainError } from "@/modules/common/errors";
import { confirmPayment, rejectPayment } from "@/modules/finance/payments";

export type QueueState = { error?: string };

export async function confirmAction(_: QueueState, fd: FormData): Promise<QueueState> {
  const actor = await requireActor("payment.confirm");
  let receiptId: string;
  try {
    const r = await db.$transaction((tx) => confirmPayment(tx, actor, String(fd.get("paymentId")), { verificationNote: "Checked in the confirmation queue" }));
    receiptId = r.receipt.id;
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    throw e;
  }
  revalidatePath("/payments");
  redirect(`/receipts/${receiptId}?new=1`);
}

export async function rejectAction(_: QueueState, fd: FormData): Promise<QueueState> {
  const actor = await requireActor("payment.reject");
  try {
    await db.$transaction((tx) => rejectPayment(tx, actor, String(fd.get("paymentId")), String(fd.get("reason") ?? "")));
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    throw e;
  }
  revalidatePath("/payments");
  return {};
}
