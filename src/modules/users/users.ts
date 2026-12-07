import { z } from "zod";
import { randomUUID, randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Db } from "@/lib/db";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { DomainError } from "@/modules/common/errors";

/** Readable temporary password, e.g. "Kx7m-9QpR-2wZt" (no ambiguous characters). */
export function generateTempPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(12);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
}

export const NewUserInput = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email(),
  /** omitted → a temporary password is generated and must be changed at first login */
  password: z.string().min(10).max(128).optional(),
  roleCodes: z.array(z.string()).min(1),
});

const SYSTEM_ACTOR: Actor = { userId: "system:cli", permissions: new Set() };

/**
 * Create a staff account (credential login). `actor=null` is only for the bootstrap CLI.
 * Returns the temporary password once when one was generated; it is never stored in plain text.
 */
export async function createUser(db: Db, actor: Actor | null, raw: z.input<typeof NewUserInput>) {
  if (actor) requirePermission(actor, "user.manage");
  const input = NewUserInput.parse(raw);
  const roles = await db.role.findMany({ where: { code: { in: input.roleCodes } } });
  if (roles.length !== new Set(input.roleCodes).size) throw new DomainError("BAD_ROLE", "Unknown role");
  if (await db.user.findUnique({ where: { email: input.email } })) throw new DomainError("EMAIL_TAKEN", "Email already used");
  const id = randomUUID();
  const tempPassword = input.password ? null : generateTempPassword();
  const hash = await hashPassword(input.password ?? tempPassword!);
  const user = await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: { id, name: input.name, email: input.email, emailVerified: true, mustChangePassword: actor !== null || !input.password },
    });
    await tx.account.create({ data: { id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash } });
    await tx.userRole.createMany({ data: roles.map((r) => ({ userId: id, roleId: r.id })) });
    await audit(tx, actor ?? SYSTEM_ACTOR, "user.create", "User", id, { after: { name: input.name, email: input.email, roles: input.roleCodes } });
    return user;
  });
  return { user, tempPassword };
}

export async function listUsers(db: Db, actor: Actor) {
  requirePermission(actor, "user.manage");
  return db.user.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    include: { roles: { include: { role: true } }, sessions: { orderBy: { updatedAt: "desc" }, take: 1, select: { updatedAt: true } } },
  });
}

async function activeSuperAdminCount(db: Db, excludingUserId?: string) {
  return db.user.count({
    where: { isActive: true, id: excludingUserId ? { not: excludingUserId } : undefined, roles: { some: { role: { code: "SUPER_ADMIN" } } } },
  });
}

/** Replace a user's roles. Guards: you cannot change your own roles; at least one active Super Admin must remain. */
export async function setUserRoles(db: Db, actor: Actor, userId: string, roleCodes: string[]) {
  requirePermission(actor, "user.manage");
  if (userId === actor.userId) throw new DomainError("SELF_ROLE_CHANGE", "You cannot change your own roles");
  if (roleCodes.length === 0) throw new DomainError("BAD_ROLE", "Choose at least one role");
  const roles = await db.role.findMany({ where: { code: { in: roleCodes } } });
  if (roles.length !== new Set(roleCodes).size) throw new DomainError("BAD_ROLE", "Unknown role");
  const before = await db.userRole.findMany({ where: { userId }, include: { role: true } });
  if (before.some((r) => r.role.code === "SUPER_ADMIN") && !roleCodes.includes("SUPER_ADMIN") && (await activeSuperAdminCount(db, userId)) === 0)
    throw new DomainError("LAST_SUPER_ADMIN", "At least one active Super Admin must remain");
  await db.$transaction(async (tx) => {
    await tx.userRole.deleteMany({ where: { userId } });
    await tx.userRole.createMany({ data: roles.map((r) => ({ userId, roleId: r.id })) });
    await tx.session.deleteMany({ where: { userId } }); // new permissions take effect on next login
    await audit(tx, actor, "user.roles", "User", userId, { before: before.map((r) => r.role.code), after: roleCodes });
  });
}

/** Deactivate / reactivate. Deactivation signs the user out everywhere. Accounts are never deleted (audit trail). */
export async function setUserActive(db: Db, actor: Actor, userId: string, isActive: boolean) {
  requirePermission(actor, "user.manage");
  if (userId === actor.userId) throw new DomainError("SELF_DEACTIVATE", "You cannot deactivate your own account");
  if (!isActive) {
    const target = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { roles: { include: { role: true } } } });
    if (target.roles.some((r) => r.role.code === "SUPER_ADMIN") && (await activeSuperAdminCount(db, userId)) === 0)
      throw new DomainError("LAST_SUPER_ADMIN", "At least one active Super Admin must remain");
  }
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { isActive } });
    if (!isActive) await tx.session.deleteMany({ where: { userId } });
    await audit(tx, actor, isActive ? "user.activate" : "user.deactivate", "User", userId);
  });
}

/** Admin password reset: new temporary password (shown once), forced change at next login, all sessions revoked. */
export async function resetUserPassword(db: Db, actor: Actor, userId: string) {
  requirePermission(actor, "user.manage");
  const tempPassword = generateTempPassword();
  const hash = await hashPassword(tempPassword);
  await db.$transaction(async (tx) => {
    const acct = await tx.account.findFirst({ where: { userId, providerId: "credential" } });
    if (!acct) throw new DomainError("NO_PASSWORD_LOGIN", "User has no password login");
    await tx.account.update({ where: { id: acct.id }, data: { password: hash } });
    await tx.user.update({ where: { id: userId }, data: { mustChangePassword: true } });
    await tx.session.deleteMany({ where: { userId } });
    await audit(tx, actor, "user.password_reset", "User", userId);
  });
  return tempPassword;
}
