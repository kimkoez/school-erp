import "dotenv/config";
import { createDb } from "@/lib/db";
import { seedBaseData } from "@/modules/setup/base-data";
import { addFinancialAccount } from "@/modules/setup/school";

/**
 * Create receiving accounts from the server shell (also possible in the web UI: Settings → Money accounts).
 *   pnpm accounts:add --name "ငွေသား (ရုံး)" --method CASH
 *   pnpm accounts:add --name "KBZPay – Owner" --method KBZPAY --last4 4123
 * Skips an account whose name already exists.
 */
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const name = arg("name");
  const methodCode = arg("method");
  if (!name || !methodCode) throw new Error("--name and --method are required");
  const db = createDb();
  try {
    await seedBaseData(db);
    if (await db.financialAccount.findFirst({ where: { name } })) {
      console.log(`Account "${name}" already exists; nothing changed.`);
      return;
    }
    const a = await addFinancialAccount(db, { userId: "system:shell", permissions: new Set(["account.manage"]) }, { name, methodCode, identifierMasked: arg("last4") });
    console.log(`Created account "${a.name}" (${a.type}).`);
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
