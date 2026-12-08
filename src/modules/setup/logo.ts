import { createHash } from "node:crypto";
import sharp from "sharp";
import type { Db } from "@/lib/db";
import { newKey, putObject, getObject } from "@/lib/storage";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { DomainError } from "@/modules/common/errors";

const MAX_BYTES = 5 * 1024 * 1024;

/** School logo (sidebar, login, receipt header and receipt watermark). Kept as PNG so a transparent background survives. */
export async function uploadSchoolLogo(db: Db, actor: Actor, input: { data: Buffer; mimeType: string }) {
  requirePermission(actor, "settings.manage");
  if (!["image/jpeg", "image/png", "image/webp"].includes(input.mimeType)) throw new DomainError("BAD_FILE", "PNG / JPG / WEBP ပုံသာ တင်ပါ");
  if (input.data.length > MAX_BYTES) throw new DomainError("FILE_TOO_LARGE", "ပုံ 5 MB ထက် မကြီးရပါ");
  let png: Buffer;
  try {
    png = await sharp(input.data, { limitInputPixels: 40_000_000 }).rotate().trim({ threshold: 5 }).resize({ width: 600, height: 600, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
  } catch {
    throw new DomainError("BAD_FILE", "ပုံကို ဖတ်မရပါ");
  }
  const storageKey = newKey("logo", "png");
  await putObject(storageKey, png);
  return db.$transaction(async (tx) => {
    const school = await tx.school.findFirstOrThrow();
    const f = await tx.storedFile.create({
      data: {
        purpose: "logo", storageKey, optimizedKey: storageKey, mimeType: "image/png", originalSize: input.data.length, optimizedSize: png.length,
        sha256Original: createHash("sha256").update(input.data).digest("hex"), sha256Optimized: createHash("sha256").update(png).digest("hex"), uploadedBy: actor.userId,
      },
    });
    await tx.school.update({ where: { id: school.id }, data: { logoFileId: f.id } });
    await audit(tx, actor, "school.logo", "School", school.id, { before: { logoFileId: school.logoFileId }, after: { logoFileId: f.id } });
    return f;
  });
}

export async function removeSchoolLogo(db: Db, actor: Actor) {
  requirePermission(actor, "settings.manage");
  await db.$transaction(async (tx) => {
    const school = await tx.school.findFirstOrThrow();
    await tx.school.update({ where: { id: school.id }, data: { logoFileId: null } });
    await audit(tx, actor, "school.logo", "School", school.id, { before: { logoFileId: school.logoFileId }, after: { logoFileId: null } });
  });
}

/** Current logo bytes, or null. Public (shown on the login page); a logo is not personal data. */
export async function getSchoolLogo(db: Db): Promise<{ id: string; data: Buffer } | null> {
  const school = await db.school.findFirst({ select: { logoFileId: true } });
  if (!school?.logoFileId) return null;
  const f = await db.storedFile.findUnique({ where: { id: school.logoFileId } });
  if (!f || f.purpose !== "logo") return null;
  return { id: f.id, data: await getObject(f.optimizedKey ?? f.storageKey) };
}
