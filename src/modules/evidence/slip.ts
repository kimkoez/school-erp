import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import sharp from "sharp";
import type { Db, Tx } from "@/lib/db";
import { putObject, newKey } from "@/lib/storage";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { DomainError } from "@/modules/common/errors";
import { normalizeRef } from "@/modules/finance/payments";
import { parseSlipText, type SlipFields } from "./slip-parser";

/**
 * Payment slip upload + free, self-hosted OCR (Tesseract CLI, spec §15) + duplicate-slip check (spec §17).
 * OCR only pre-fills the form; the cashier checks every field. OCR is never proof that money arrived.
 */
export const OCR_VERSION = "tesseract-eng-v1";
const LIVE = ["DRAFT", "PENDING_VERIFICATION", "CONFIRMED", "PARTIALLY_REFUNDED", "REFUNDED"] as const;
const MAX_BYTES = 10 * 1024 * 1024;

export interface SlipDuplicate {
  kind: "same_image" | "same_reference";
  paymentNo: string;
  status: string;
  studentName?: string;
}
export interface SlipUploadResult {
  fileId: string;
  fields: SlipFields;
  ocrAvailable: boolean;
  duplicates: SlipDuplicate[];
}

/** 64-bit difference hash: robust to re-compression / resizing of the same screenshot. */
async function dHash(img: Buffer): Promise<string> {
  const px = await sharp(img).rotate().grayscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let bits = BigInt(0);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = (bits << BigInt(1)) | BigInt(px[y * 9 + x] > px[y * 9 + x + 1] ? 1 : 0);
  return bits.toString(16).padStart(16, "0");
}

/** Run the tesseract binary (installed in the Docker image). Returns null if OCR is not installed. */
export async function runTesseract(png: Buffer): Promise<string | null> {
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    const p = spawn("tesseract", ["stdin", "stdout", "-l", "eng", "--psm", "6"], { stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => {
      if (!done) (done = true), p.kill("SIGKILL"), resolve(null);
    }, 30_000);
    p.on("error", () => {
      if (!done) (done = true), clearTimeout(timer), resolve(null);
    });
    p.stdout.on("data", (d) => (out += d));
    p.on("close", (code) => {
      if (!done) (done = true), clearTimeout(timer), resolve(code === 0 ? out : null);
    });
    p.stdin.on("error", () => {});
    p.stdin.end(png);
  });
}

/** Find live payments that already used this image (exact or near-identical) or this transaction reference. */
export async function findSlipDuplicates(
  tx: Db | Tx,
  q: { sha256?: string; perceptualHash?: string | null; transactionRef?: string | null; excludeFileId?: string },
): Promise<SlipDuplicate[]> {
  const out: SlipDuplicate[] = [];
  const evidence = await tx.paymentEvidence.findMany({
    where: { payment: { status: { in: [...LIVE] } }, ...(q.excludeFileId ? { fileId: { not: q.excludeFileId } } : {}) },
    select: { fileId: true, payment: { select: { paymentNo: true, status: true, allocations: { take: 1, select: { student: { select: { nameMy: true } } } } } } },
  });
  if (evidence.length) {
    const files = await tx.storedFile.findMany({
      where: { id: { in: evidence.map((e) => e.fileId) } },
      select: { id: true, sha256Original: true, sha256Optimized: true, perceptualHash: true },
    });
    for (const f of files) {
      const e = evidence.find((x) => x.fileId === f.id)!;
      const base = { paymentNo: e.payment.paymentNo, status: e.payment.status, studentName: e.payment.allocations[0]?.student.nameMy };
      if (q.sha256 && (f.sha256Original === q.sha256 || f.sha256Optimized === q.sha256)) out.push({ kind: "same_image", ...base });
      // A perceptual "similar image" check is deliberately NOT used: wallet slips share one layout and differ only in a
      // few digits, so small hashes call different slips "similar" (tested). Re-saved copies are caught by the
      // transaction number instead. perceptualHash is still stored for later, better matching.
    }
  }
  const ref = normalizeRef(q.transactionRef);
  if (ref) {
    const hits = await tx.paymentTender.findMany({
      where: { transactionRef: ref, refActive: true },
      select: { payment: { select: { paymentNo: true, status: true, allocations: { take: 1, select: { student: { select: { nameMy: true } } } } } } },
    });
    for (const h of hits)
      out.push({ kind: "same_reference", paymentNo: h.payment.paymentNo, status: h.payment.status, studentName: h.payment.allocations[0]?.student.nameMy });
  }
  return out;
}

/** Store the slip (optimised WebP + thumbnail), OCR it, and report duplicates. Nothing is posted to the books. */
export async function uploadSlip(db: Db, actor: Actor, input: { data: Buffer; mimeType: string }): Promise<SlipUploadResult> {
  requirePermission(actor, "payment.create");
  if (!["image/jpeg", "image/png", "image/webp"].includes(input.mimeType)) throw new DomainError("BAD_FILE", "JPG / PNG / WEBP ပုံသာ တင်ပါ");
  if (input.data.length > MAX_BYTES) throw new DomainError("FILE_TOO_LARGE", "ပုံ 10 MB ထက် မကြီးရပါ");
  const sha256Original = createHash("sha256").update(input.data).digest("hex");
  let optimized: Buffer, thumb: Buffer, ocrInput: Buffer, perceptualHash: string;
  try {
    const base = sharp(input.data, { limitInputPixels: 40_000_000 }).rotate();
    optimized = await base.clone().resize({ width: 1600, height: 2400, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    thumb = await base.clone().resize({ width: 320, withoutEnlargement: true }).webp({ quality: 70 }).toBuffer();
    // OCR works best on large, grey, high-contrast text.
    ocrInput = await base.clone().resize({ width: 1800, withoutEnlargement: false }).grayscale().normalise().png().toBuffer();
    perceptualHash = await dHash(input.data);
  } catch {
    throw new DomainError("BAD_FILE", "ပုံကို ဖတ်မရပါ");
  }

  const cached = await db.ocrExtraction.findUnique({ where: { fileHash_ocrVersion: { fileHash: sha256Original, ocrVersion: OCR_VERSION } } });
  let fields: SlipFields;
  let ocrAvailable = true;
  if (cached) fields = cached.fields as unknown as SlipFields;
  else {
    const text = await runTesseract(ocrInput);
    ocrAvailable = text !== null;
    fields = text ? parseSlipText(text) : { transactionRef: null, amount: null, date: null, time: null, receiverLast4: null };
    if (text !== null)
      await db.ocrExtraction.create({
        data: {
          fileHash: sha256Original,
          ocrVersion: OCR_VERSION,
          templateId: "kbzpay-en",
          fields: fields as never,
          confidence: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v === null ? "unread" : "read"])) as never,
          rawText: text.slice(0, 4000),
        },
      });
  }

  const storageKey = newKey("ev", "webp");
  const thumbKey = storageKey.replace(/\.webp$/, ".t.webp");
  await putObject(storageKey, optimized);
  await putObject(thumbKey, thumb);
  const file = await db.$transaction(async (tx) => {
    const f = await tx.storedFile.create({
      data: {
        purpose: "payment_evidence",
        storageKey,
        optimizedKey: storageKey,
        thumbKey,
        mimeType: "image/webp",
        originalSize: input.data.length,
        optimizedSize: optimized.length,
        sha256Original,
        sha256Optimized: createHash("sha256").update(optimized).digest("hex"),
        perceptualHash,
        uploadedBy: actor.userId,
      },
    });
    await audit(tx, actor, "evidence.upload", "StoredFile", f.id, { after: { size: input.data.length, ocr: ocrAvailable } });
    return f;
  });
  const duplicates = await findSlipDuplicates(db, { sha256: sha256Original, perceptualHash, transactionRef: fields.transactionRef, excludeFileId: file.id });
  return { fileId: file.id, fields, ocrAvailable, duplicates };
}
