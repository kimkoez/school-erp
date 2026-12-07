"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { APIError } from "better-auth/api";
import { auth } from "@/lib/auth";
import { hit, clear } from "@/lib/rate-limit";

export type LoginState = { error?: "failed" | "tooMany" };

/**
 * Server action login: works before/without client JS and never puts the password in a URL.
 * The nextCookies() plugin sets the session cookie on the response.
 */
export async function loginAction(_: LoginState, fd: FormData): Promise<LoginState> {
  const h = await headers();
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  // Brute-force protection: 10 attempts / 15 min per email+IP, 50 / 15 min per IP.
  const userKey = `login:${email}:${ip}`;
  if (!hit(userKey, 10, 15 * 60_000) || !hit(`login-ip:${ip}`, 50, 15 * 60_000)) return { error: "tooMany" };
  try {
    await auth.api.signInEmail({ body: { email, password: String(fd.get("password") ?? "") }, headers: h });
    clear(userKey);
  } catch (e) {
    if (e instanceof APIError) return { error: e.statusCode === 429 ? "tooMany" : "failed" };
    throw e;
  }
  redirect("/");
}
