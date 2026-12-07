import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { type Actor, type PermissionCode, can } from "./permissions";

export interface SessionActor extends Actor {
  name: string;
  email: string;
  roles: string[];
  mustChangePassword: boolean;
}

/** Current staff member with permissions loaded from the DB. Cached per request. */
export const getActor = cache(async (): Promise<SessionActor | null> => {
  const h = await headers();
  const session = await auth.api.getSession({ headers: h });
  if (!session) return null;
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    include: { roles: { include: { role: { include: { permissions: true } } } } },
  });
  if (!user || !user.isActive) return null;
  const permissions = new Set(user.roles.flatMap((r) => r.role.permissions.map((p) => p.permissionCode)));
  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    roles: user.roles.map((r) => r.role.code),
    mustChangePassword: user.mustChangePassword,
    permissions,
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? undefined,
    userAgent: h.get("user-agent") ?? undefined,
  };
});

/** For pages/actions: require login (and optionally a permission). Server-side, never UI-only. */
export async function requireActor(permission?: PermissionCode, opts: { allowPasswordChange?: boolean } = {}): Promise<SessionActor> {
  const actor = await getActor();
  if (!actor) redirect("/login");
  if (actor.mustChangePassword && !opts.allowPasswordChange) redirect("/account/password");
  if (permission && !can(actor, permission)) redirect("/forbidden");
  return actor;
}
