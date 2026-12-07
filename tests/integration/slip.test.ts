import { describe, it, expect, beforeEach } from "vitest";
import sharp from "sharp";
import { db, buildWorld, enrollStudent, manager, manager2, k, type World } from "../helpers";
import { assessEnrollment } from "@/modules/finance/fees";
import { receivePayment } from "@/modules/finance/receive";
import { uploadSlip } from "@/modules/evidence/slip";
import { confirmPayment } from "@/modules/finance/payments";

let w: World;
beforeEach(async () => {
  w = await buildWorld();
});

/** A synthetic KBZPay-style screenshot rendered from SVG (real slips from the school should be added later). */
async function slipImage(ref: string, amount: string, extra = "") {
  const lines = ["Payment Successful", `-${amount}.00 Ks`, "Transaction Time 07/12/2026 14:30:12", `Transaction No. ${ref}`, "Transfer To Mann Winn (******4123)", `Amount -${amount}.00 Ks`, extra];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="560"><rect width="100%" height="100%" fill="white"/>${lines
    .map((l, i) => `<text x="30" y="${60 + i * 64}" font-family="DejaVu Sans, Arial, sans-serif" font-size="30" fill="black">${l}</text>`)
    .join("")}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
const today = () => new Date(Date.now() + 6.5 * 3600_000).toISOString().slice(0, 10);

describe("KBZPay slip: OCR pre-fill and duplicate check (spec §15, §17)", () => {
  it("reads the slip, links it to the payment, and blocks the same slip or transaction id a second time", async () => {
    const { student, enrollment } = await enrollStudent(w, "G10", "DAY");
    await db.$transaction((tx) => assessEnrollment(tx, manager, enrollment.id, { postingDate: new Date("2026-06-01") }));
    const img = await slipImage("2026120700012345678", "250,000");
    const up = await uploadSlip(db, manager, { data: img, mimeType: "image/png" });
    expect(up.ocrAvailable).toBe(true);
    expect(up.fields).toMatchObject({ transactionRef: "2026120700012345678", amount: "250000", date: "2026-12-07", receiverLast4: "4123" });
    expect(up.duplicates).toEqual([]);

    const r = await receivePayment(db, manager, {
      idempotencyKey: "slip-pay-1", studentId: student.id, amount: up.fields.amount!, financialAccountId: w.kbzPay.id,
      transactionDate: today(), transactionRef: up.fields.transactionRef!, evidenceFileId: up.fileId,
    });
    expect(r.confirmed).toBe(false); // online: second person checks
    expect(await db.paymentEvidence.count({ where: { paymentId: r.payment.id } })).toBe(1);
    await db.$transaction((tx) => confirmPayment(tx, manager2, r.payment.id));

    // Same screenshot uploaded again: flagged at once, and refused when saving.
    const again = await uploadSlip(db, manager, { data: img, mimeType: "image/png" });
    expect(again.duplicates.map((d) => d.kind).sort()).toEqual(["same_image", "same_reference"]);
    await expect(
      receivePayment(db, manager, { idempotencyKey: "slip-pay-2", studentId: student.id, amount: "1000", financialAccountId: w.kbzPay.id, transactionDate: today(), transactionRef: "99999999999", evidenceFileId: again.fileId }),
    ).rejects.toThrow(/သုံးပြီးသား/);

    // Re-saved (re-compressed) copy of the same slip: different file, but OCR reads the same transaction number.
    const recompressed = await sharp(img).jpeg({ quality: 60 }).toBuffer();
    const copy = await uploadSlip(db, manager, { data: recompressed, mimeType: "image/jpeg" });
    expect(copy.duplicates.map((d) => d.kind)).toEqual(["same_reference"]);
    await expect(
      receivePayment(db, manager, { idempotencyKey: "slip-pay-3", studentId: student.id, amount: "1000", financialAccountId: w.kbzPay.id, transactionDate: today(), transactionRef: "2026120700012345678", evidenceFileId: copy.fileId }),
    ).rejects.toThrow(/reference is already recorded/);
    expect(await db.payment.count()).toBe(1);
    void k;
  });

  it("rejects non-images", async () => {
    await expect(uploadSlip(db, manager, { data: Buffer.from("hello"), mimeType: "application/pdf" })).rejects.toThrow(/JPG/);
    await expect(uploadSlip(db, manager, { data: Buffer.from("hello"), mimeType: "image/png" })).rejects.toThrow(/ဖတ်မရ/);
  });
});
