import { setLanguage } from "@/app/actions";

export function LanguageSwitcher({ lang }: { lang: "my" | "en" }) {
  return (
    <form action={setLanguage}>
      <input type="hidden" name="lang" value={lang === "my" ? "en" : "my"} />
      <button type="submit" className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100">
        {lang === "my" ? "English" : "မြန်မာ"}
      </button>
    </form>
  );
}
