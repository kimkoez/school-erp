import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/lib/db";

/**
 * Staff authentication. Self-hosted (no external service). Public sign-up is disabled:
 * accounts are created by a Super Admin (Settings → Staff accounts) or `pnpm admin:create`.
 */
function createAuth() {
  return betterAuth({
    database: prismaAdapter(db, { provider: "postgresql" }),
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 10, maxPasswordLength: 128 },
    session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 60 }, // 12h working session, refreshed hourly
    rateLimit: { enabled: process.env.NODE_ENV === "production", window: 60, max: 30, storage: "memory" },
    advanced: { useSecureCookies: process.env.NODE_ENV === "production" && process.env.BETTER_AUTH_URL?.startsWith("https") },
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
const g = globalThis as unknown as { __erpAuth?: Auth };

/** Created on first use so `next build` needs no database. */
export const auth: Auth = new Proxy({} as Auth, {
  get(_t, prop) {
    g.__erpAuth ??= createAuth();
    return Reflect.get(g.__erpAuth, prop, g.__erpAuth);
  },
});
