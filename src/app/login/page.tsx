import { redirect } from "next/navigation";
import { getDict } from "@/i18n/server";
import { getActor } from "@/modules/auth/session";
import { LoginForm } from "./login-form";
import { LanguageSwitcher } from "@/components/language-switcher";

export default async function LoginPage() {
  if (await getActor()) redirect("/");
  const { t, lang } = await getDict();
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-lg font-semibold">{t.login.title}</h1>
          <LanguageSwitcher lang={lang} />
        </div>
        <LoginForm t={t.login} />
      </div>
    </main>
  );
}
