import { describe, it, expect, beforeEach } from "vitest";
import sharp from "sharp";
import { db, buildWorld, cashier, actor } from "../helpers";
import { uploadSchoolLogo, removeSchoolLogo, getSchoolLogo } from "@/modules/setup/logo";

const sa = actor("u-sa", "SUPER_ADMIN");
beforeEach(async () => {
  await buildWorld();
  if (!(await db.school.findFirst())) await db.school.create({ data: { nameMy: "ကျောင်း", nameEn: "School" } });
});

describe("school logo", () => {
  it("settings.manage uploads a PNG (transparency kept), others cannot; remove clears it", async () => {
    const img = await sharp({ create: { width: 1200, height: 1200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><circle cx="400" cy="400" r="380" fill="#1e3a5f"/></svg>'), top: 200, left: 200 }])
      .png().toBuffer();
    await expect(uploadSchoolLogo(db, cashier, { data: img, mimeType: "image/png" })).rejects.toThrow();
    await expect(uploadSchoolLogo(db, sa, { data: Buffer.from("x"), mimeType: "application/pdf" })).rejects.toThrow();
    await uploadSchoolLogo(db, sa, { data: img, mimeType: "image/png" });
    const logo = await getSchoolLogo(db);
    const meta = await sharp(logo!.data).metadata();
    expect([meta.format, meta.hasAlpha, (meta.width ?? 0) <= 600]).toEqual(["png", true, true]);
    await removeSchoolLogo(db, sa);
    expect(await getSchoolLogo(db)).toBeNull();
    expect(await db.auditLog.count({ where: { action: "school.logo" } })).toBe(2);
  });
});
