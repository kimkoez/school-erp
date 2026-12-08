"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { DomainError } from "@/modules/common/errors";
import { updateSchoolProfile, addFinancialAccount, setFinancialAccountActive } from "@/modules/setup/school";
import { setSetting } from "@/modules/setup/settings";
import { uploadSchoolLogo, removeSchoolLogo } from "@/modules/setup/logo";

export type SettingsState = { error?: string; ok?: boolean };

function fail(e: unknown): SettingsState {
  if (e instanceof DomainError) return { error: e.message };
  if (e && typeof e === "object" && "issues" in e) return { error: "ဖြည့်ထားသည်များကို စစ်ပါ။" };
  throw e;
}

export async function saveSchoolAction(_: SettingsState, fd: FormData): Promise<SettingsState> {
  const actor = await requireActor("settings.manage");
  try {
    const g = (k: string) => String(fd.get(k) ?? "");
    await updateSchoolProfile(db, actor, { nameMy: g("nameMy"), nameEn: g("nameEn"), addressMy: g("addressMy"), addressEn: g("addressEn"), phone: g("phone"), email: g("email") });
    const mode = g("selfConfirm");
    if (mode === "NONE" || mode === "CASH_ONLY" || mode === "ALL") await setSetting(db, actor, "payments.selfConfirm", mode);
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function addAccountAction(_: SettingsState, fd: FormData): Promise<SettingsState> {
  const actor = await requireActor("account.manage");
  try {
    await addFinancialAccount(db, actor, { name: String(fd.get("name") ?? ""), methodCode: String(fd.get("methodCode") ?? ""), identifierMasked: String(fd.get("last4") ?? "") || undefined });
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/settings/school");
  return { ok: true };
}

export async function toggleAccountAction(_: SettingsState, fd: FormData): Promise<SettingsState> {
  const actor = await requireActor("account.manage");
  try {
    await setFinancialAccountActive(db, actor, String(fd.get("id")), fd.get("active") === "true");
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/settings/school");
  return { ok: true };
}

export async function uploadLogoAction(_: SettingsState, fd: FormData): Promise<SettingsState> {
  const actor = await requireActor("settings.manage");
  try {
    const f = fd.get("logo");
    if (!(f instanceof File) || f.size === 0) return { error: "ပုံ ရွေးပါ" };
    await uploadSchoolLogo(db, actor, { data: Buffer.from(await f.arrayBuffer()), mimeType: f.type });
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function removeLogoAction(_: SettingsState, _fd: FormData): Promise<SettingsState> {
  const actor = await requireActor("settings.manage");
  await removeSchoolLogo(db, actor);
  revalidatePath("/", "layout");
  return { ok: true };
}
