"use server";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { reprintReceipt } from "@/modules/finance/payments";

/** Each print is counted (spec §19 reprint log); it never creates a payment. */
export async function countPrintAction(receiptId: string) {
  const actor = await requireActor("receipt.issue");
  const r = await db.$transaction((tx) => reprintReceipt(tx, actor, receiptId));
  return r.printCount;
}
