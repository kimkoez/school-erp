"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { DomainError } from "@/modules/common/errors";
import { receivePayment } from "@/modules/finance/receive";
import { uploadSlip, findSlipDuplicates } from "@/modules/evidence/slip";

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
      evidenceFileId: String(fd.get("evidenceFileId") ?? "") || undefined,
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

export type SlipState = {
  error?: string;
  fileId?: string;
  fields?: { transactionRef: string | null; amount: string | null; date: string | null; time: string | null; receiverLast4: string | null };
  ocrAvailable?: boolean;
  duplicates?: { kind: string; paymentNo: string; status: string; studentName?: string }[];
};

/** Upload the KBZPay slip: store it, OCR it, check duplicates. Posts nothing. */
export async function uploadSlipAction(fd: FormData): Promise<SlipState> {
  const actor = await requireActor("payment.create");
  const file = fd.get("slip");
  if (!(file instanceof File) || file.size === 0) return { error: "ပုံ ရွေးပါ" };
  try {
    const r = await uploadSlip(db, actor, { data: Buffer.from(await file.arrayBuffer()), mimeType: file.type });
    return { fileId: r.fileId, fields: r.fields, ocrAvailable: r.ocrAvailable, duplicates: r.duplicates };
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    throw e;
  }
}

/** Re-check a typed/edited transaction id against recorded payments (spec §17), before saving. */
export async function checkRefAction(ref: string): Promise<{ paymentNo: string; studentName?: string }[]> {
  await requireActor("payment.create");
  const d = await findSlipDuplicates(db, { transactionRef: ref });
  return d.map((x) => ({ paymentNo: x.paymentNo, studentName: x.studentName }));
}
