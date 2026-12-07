import "dotenv/config";
import { createDb } from "@/lib/db";
import { seedBaseData } from "@/modules/setup/base-data";
import { audit } from "@/modules/audit/audit";

/**
 * Add a role to an existing staff account from the server shell (e.g. give the owner's account SCHOOL_OWNER
 * so the finance columns of the dashboard show). Web users cannot change their own roles; this is the root path.
 *   pnpm admin:add-role --email owner@school.example --role SCHOOL_OWNER
 */
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = arg("email")?.toLowerCase();
  const roleCode = arg("role");
  if (!email || !roleCode) throw new Error("--email and --role are required");
  const db = createDb();
  try {
    await seedBaseData(db);
    const user = await db.user.findUnique({ where: { email } });
    if (!user) throw new Error(`No user with email ${email}`);
    const role = await db.role.findUnique({ where: { code: roleCode } });
    if (!role) throw new Error(`Unknown role ${roleCode}`);
    await db.$transaction(async (tx) => {
      await tx.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: role.id } },
        create: { userId: user.id, roleId: role.id },
        update: {},
      });
      await tx.session.deleteMany({ where: { userId: user.id } }); // new permissions take effect on next login
      await audit(tx, { userId: "system:shell", permissions: new Set() }, "user.roles.add", "User", user.id, { after: roleCode });
    });
    console.log(`Added ${roleCode} to ${email}. They must log in again.`);
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
