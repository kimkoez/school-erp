import "dotenv/config";
import { randomBytes } from "node:crypto";
import { createDb } from "@/lib/db";
import { seedBaseData } from "@/modules/setup/base-data";
import { createUser } from "@/modules/users/users";

/**
 * Create a staff account from the server shell (deployment step "create Super Admin").
 *   pnpm admin:create --email admin@school.example --name "Admin" [--role SUPER_ADMIN] [--role FINANCE_MANAGER]
 * Password: taken from ADMIN_PASSWORD, otherwise a random one is generated and printed ONCE.
 */
function arg(name: string): string[] {
  const out: string[] = [];
  process.argv.forEach((a, i) => a === `--${name}` && process.argv[i + 1] && out.push(process.argv[i + 1]));
  return out;
}

async function main() {
  const email = arg("email")[0];
  const name = arg("name")[0] ?? "Administrator";
  const roles = arg("role").length ? arg("role") : ["SUPER_ADMIN"];
  if (!email) throw new Error("--email is required");
  const generated = !process.env.ADMIN_PASSWORD;
  const password = process.env.ADMIN_PASSWORD ?? randomBytes(12).toString("base64url");
  const db = createDb();
  try {
    await seedBaseData(db); // idempotent: makes sure roles exist
    await createUser(db, null, { name, email, password, roleCodes: roles });
    if (generated) await db.user.update({ where: { email: email.toLowerCase() }, data: { mustChangePassword: true } });
    console.log(`Created ${email} with roles ${roles.join(", ")}.`);
    if (generated) console.log(`Temporary password (shown once; must be changed at first login): ${password}`);
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
