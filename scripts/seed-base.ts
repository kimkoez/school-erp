import "dotenv/config";
import { createDb } from "@/lib/db";
import { seedBaseData } from "@/modules/setup/base-data";

// Reference data only (roles, chart of accounts, fee categories, payment methods, grades). Safe in production.
const db = createDb();
seedBaseData(db)
  .then(() => console.log("Base data seeded."))
  .finally(() => db.$disconnect());
