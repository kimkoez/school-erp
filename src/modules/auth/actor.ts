import type { Db, Tx } from "@/lib/db";
import { DomainError } from "@/modules/common/errors";
import type { Actor } from "./permissions";

/** Load an Actor (permissions from the DB) for a user id. Used by shell scripts; web requests use getActor(). */
export async function getActorForUser(db: Db | Tx, userId: string): Promise<Actor> {
  const user = await db.user.findUnique({
    where: { id: userId },
    include: { roles: { include: { role: { include: { permissions: true } } } } },
  });
  if (!user || !user.isActive) throw new DomainError("USER_INACTIVE", "User not found or inactive");
  return { userId: user.id, permissions: new Set(user.roles.flatMap((r) => r.role.permissions.map((p) => p.permissionCode))) };
}
