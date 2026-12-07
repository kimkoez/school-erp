import { z } from "zod";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Db } from "@/lib/db";
import { type Actor, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { DomainError } from "@/modules/common/errors";

export const NewUserInput = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(10).max(128),
  roleCodes: z.array(z.string()).min(1),
});

/** Create a staff account (credential login). `actor=null` is only for the bootstrap CLI. */
export async function createUser(db: Db, actor: Actor | null, raw: z.input<typeof NewUserInput>) {
  if (actor) requirePermission(actor, "user.manage");
  const input = NewUserInput.parse(raw);
  const roles = await db.role.findMany({ where: { code: { in: input.roleCodes } } });
  if (roles.length !== input.roleCodes.length) throw new DomainError("BAD_ROLE", "Unknown role");
  if (await db.user.findUnique({ where: { email: input.email } })) throw new DomainError("EMAIL_TAKEN", "Email already used");
  const id = randomUUID();
  const hash = await hashPassword(input.password);
  return db.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { id, name: input.name, email: input.email, emailVerified: true } });
    await tx.account.create({ data: { id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash } });
    await tx.userRole.createMany({ data: roles.map((r) => ({ userId: id, roleId: r.id })) });
    await audit(tx, actor ?? { userId: "system:cli", permissions: new Set() }, "user.create", "User", id, {
      after: { name: input.name, email: input.email, roles: input.roleCodes },
    });
    return user;
  });
}
