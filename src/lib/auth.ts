import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/lib/db";

/**
 * Staff authentication. Self-hosted (no external service). Public sign-up is disabled:
 * accounts are created by a Super Admin (Settings → Users) or `pnpm admin:create`.
 */
export const auth = betterAuth({
  database: prismaAdapter(db, { provider: "postgresql" }),
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 10, maxPasswordLength: 128 },
  session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 60 }, // 12h working session, refreshed hourly
  rateLimit: { enabled: process.env.NODE_ENV === "production", window: 60, max: 30, storage: "memory" },
  advanced: { useSecureCookies: process.env.NODE_ENV === "production" },
  plugins: [nextCookies()],
});
