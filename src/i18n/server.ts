import "server-only";
import { cookies } from "next/headers";
import { my, en, type Dictionary } from "./dictionaries";

export type Lang = "my" | "en";

export async function getLang(): Promise<Lang> {
  return (await cookies()).get("lang")?.value === "en" ? "en" : "my";
}

export async function getDict(): Promise<{ lang: Lang; t: Dictionary }> {
  const lang = await getLang();
  return { lang, t: lang === "en" ? en : my };
}
