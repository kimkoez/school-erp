"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { createUser, setUserRoles, setUserActive, resetUserPassword } from "@/modules/users/users";
import { DomainError } from "@/modules/common/errors";

export type UserFormState = { error?: string; tempPassword?: string; email?: string; done?: boolean };

function fail(e: unknown): UserFormState {
  if (e instanceof DomainError) return { error: e.message };
  if (e && typeof e === "object" && "issues" in e) return { error: "Please check the name, email and roles." };
  throw e;
}

export async function createUserAction(_: UserFormState, fd: FormData): Promise<UserFormState> {
  const actor = await requireActor("user.manage");
  try {
    const { user, tempPassword } = await createUser(db, actor, {
      name: String(fd.get("name") ?? ""),
      email: String(fd.get("email") ?? ""),
      roleCodes: fd.getAll("roles").map(String),
    });
    revalidatePath("/settings/users");
    return { tempPassword: tempPassword ?? undefined, email: user.email, done: true };
  } catch (e) {
    return fail(e);
  }
}

export async function saveRolesAction(_: UserFormState, fd: FormData): Promise<UserFormState> {
  const actor = await requireActor("user.manage");
  try {
    await setUserRoles(db, actor, String(fd.get("userId")), fd.getAll("roles").map(String));
    revalidatePath("/settings/users");
    return { done: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setActiveAction(_: UserFormState, fd: FormData): Promise<UserFormState> {
  const actor = await requireActor("user.manage");
  try {
    await setUserActive(db, actor, String(fd.get("userId")), fd.get("active") === "true");
    revalidatePath("/settings/users");
    return { done: true };
  } catch (e) {
    return fail(e);
  }
}

export async function resetPasswordAction(_: UserFormState, fd: FormData): Promise<UserFormState> {
  const actor = await requireActor("user.manage");
  try {
    const tempPassword = await resetUserPassword(db, actor, String(fd.get("userId")));
    return { tempPassword, done: true };
  } catch (e) {
    return fail(e);
  }
}
