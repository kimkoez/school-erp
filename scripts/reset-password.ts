import "dotenv/config";
import { createDb } from "@/lib/db";
import { resetUserPassword } from "@/modules/users/users";

/**
 * Reset a staff password from the server shell (e.g. the only Super Admin is locked out).
 *   pnpm admin:reset-password --email owner@school.example [--out /path/file]
 * Generates an easy-to-type temporary password (xxxx-xxxx-xxxx, no look-alike characters), forces a change at
 * next login and signs the user out everywhere. With --out the password is written to that file instead of stdout.
 */
import { writeFileSync } from "node:fs";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = arg("email")?.toLowerCase();
  if (!email) throw new Error("--email is required");
  const db = createDb();
  try {
    const user = await db.user.findUnique({ where: { email } });
    if (!user) throw new Error(`No user with email ${email}`);
    if (!user.isActive) await db.user.update({ where: { id: user.id }, data: { isActive: true } });
    const pw = await resetUserPassword(db, { userId: "system:shell", permissions: new Set(["user.manage"]) }, user.id);
    const out = arg("out");
    if (out) {
      writeFileSync(out, `${pw}\n`, { mode: 0o600 });
      console.log(`Password for ${email} reset; temporary password written to ${out}.`);
    } else console.log(`Temporary password for ${email} (must be changed at first login): ${pw}`);
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
