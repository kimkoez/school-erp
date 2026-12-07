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
export const db: PrismaClient = globalForDb.__erpDb ?? createDb();
if (process.env.NODE_ENV !== "production") globalForDb.__erpDb = db;
