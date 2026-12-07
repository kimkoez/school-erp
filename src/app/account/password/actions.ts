"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { APIError } from "better-auth/api";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { audit } from "@/modules/audit/audit";

export type PwState = { error?: "mismatch" | "wrongCurrent" | "tooShort" };

export async function changePasswordAction(_: PwState, fd: FormData): Promise<PwState> {
  const actor = await requireActor(undefined, { allowPasswordChange: true });
  const current = String(fd.get("current") ?? "");
  const next = String(fd.get("next") ?? "");
  if (next !== String(fd.get("confirm") ?? "")) return { error: "mismatch" };
  if (next.length < 10) return { error: "tooShort" };
  const h = await headers();
  try {
    await auth.api.changePassword({ body: { currentPassword: current, newPassword: next }, headers: h });
  } catch (e) {
    if (e instanceof APIError) return { error: "wrongCurrent" };
    throw e;
  }
  const session = await auth.api.getSession({ headers: h });
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: actor.userId }, data: { mustChangePassword: false } });
    // sign out every other device; keep this browser's session
    await tx.session.deleteMany({ where: { userId: actor.userId, id: { not: session?.session.id ?? "" } } });
    await audit(tx, actor, "user.password_change", "User", actor.userId);
  });
  redirect("/");
}
