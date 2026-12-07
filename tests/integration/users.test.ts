import { describe, it, expect, beforeEach } from "vitest";
import { verifyPassword } from "better-auth/crypto";
import { db, resetDb, actor } from "../helpers";
import { seedBaseData } from "@/modules/setup/base-data";
import { createUser, setUserRoles, setUserActive, resetUserPassword } from "@/modules/users/users";

const cli = null;
let adminActor: ReturnType<typeof actor>;

beforeEach(async () => {
  await resetDb();
  await seedBaseData(db);
  const { user } = await createUser(db, cli, { name: "Admin", email: "admin@x.test", password: "AdminPassword1", roleCodes: ["SUPER_ADMIN"] });
  adminActor = actor(user.id, "SUPER_ADMIN");
});

describe("user management", () => {
  it("super admin creates staff with a one-time temporary password that must be changed", async () => {
    const { user, tempPassword } = await createUser(db, adminActor, { name: "Cashier A", email: "CA@x.test", roleCodes: ["CASHIER"] });
    expect(user.email).toBe("ca@x.test");
    expect(user.mustChangePassword).toBe(true);
    expect(tempPassword).toMatch(/^\w{4}-\w{4}-\w{4}$/);
    const acct = await db.account.findFirstOrThrow({ where: { userId: user.id } });
    expect(acct.password).not.toContain(tempPassword!);
    expect(await verifyPassword({ hash: acct.password!, password: tempPassword! })).toBe(true);
    expect(await db.auditLog.count({ where: { action: "user.create", entityId: user.id } })).toBe(1);
  });

  it("non-admins cannot manage users; duplicate email refused", async () => {
    await expect(createUser(db, actor("x", "FINANCE_MANAGER"), { name: "x", email: "y@x.test", roleCodes: ["CASHIER"] })).rejects.toThrow(/permission/i);
    await expect(createUser(db, adminActor, { name: "x", email: "admin@x.test", roleCodes: ["CASHIER"] })).rejects.toThrow(/already used/);
  });

  it("cannot change own roles, cannot remove or deactivate the last super admin", async () => {
    await expect(setUserRoles(db, adminActor, adminActor.userId, ["CASHIER"])).rejects.toThrow(/own roles/);
    await expect(setUserActive(db, adminActor, adminActor.userId, false)).rejects.toThrow(/own account/);
    const { user: other } = await createUser(db, adminActor, { name: "Admin2", email: "a2@x.test", roleCodes: ["SUPER_ADMIN"] });
    const a2 = actor(other.id, "SUPER_ADMIN");
    await setUserActive(db, a2, adminActor.userId, false); // fine: other is still active super admin
    await expect(setUserActive(db, actor("u-3", "SUPER_ADMIN"), other.id, false)).rejects.toThrow(/last|At least one/);
  });

  it("role change and password reset sign the user out; deactivation keeps the record", async () => {
    const { user } = await createUser(db, adminActor, { name: "C", email: "c@x.test", roleCodes: ["CASHIER"] });
    await db.session.create({ data: { id: "s1", token: "t1", userId: user.id, expiresAt: new Date(Date.now() + 3600e3) } });
    await setUserRoles(db, adminActor, user.id, ["ACCOUNTANT"]);
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
    const pw = await resetUserPassword(db, adminActor, user.id);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).mustChangePassword).toBe(true);
    const acct = await db.account.findFirstOrThrow({ where: { userId: user.id } });
    expect(await verifyPassword({ hash: acct.password!, password: pw })).toBe(true);
    await setUserActive(db, adminActor, user.id, false);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).isActive).toBe(false);
  });
});
