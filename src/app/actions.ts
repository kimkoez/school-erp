"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

export async function setLanguage(formData: FormData) {
  const lang = formData.get("lang") === "en" ? "en" : "my";
  (await cookies()).set("lang", lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}

export async function logout() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}
