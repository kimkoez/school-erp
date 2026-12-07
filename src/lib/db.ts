import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

export type Db = PrismaClient;
/** Interactive-transaction client type. Every finance service takes one of these. */
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

export function createDb(url = process.env.DATABASE_URL): PrismaClient {
  if (!url) throw new Error("DATABASE_URL is not set");
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

const globalForDb = globalThis as unknown as { __erpDb?: PrismaClient };

function instance(): PrismaClient {
  if (!globalForDb.__erpDb) globalForDb.__erpDb = createDb();
  return globalForDb.__erpDb;
}

/**
 * Shared client, created on first use (not at import), so `next build` works without a database
 * (e.g. inside Docker). One client per process.
 */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    const client = instance();
    const value = Reflect.get(client, prop, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
