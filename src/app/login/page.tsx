import { redirect } from "next/navigation";
import { getDict } from "@/i18n/server";
import { getActor } from "@/modules/auth/session";
import { LoginForm } from "./login-form";
import { LanguageSwitcher } from "@/components/language-switcher";
import { db } from "@/lib/db";
import { logoUrl } from "@/components/school-logo";

export default async function LoginPage() {
  if (await getActor()) redirect("/");
  const { t, lang } = await getDict();
  const school = await db.school.findFirst({ select: { nameMy: true, nameEn: true, logoFileId: true } });
  const logo = logoUrl(school);
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6">
        {(logo || school) && (
          <div className="mb-4 flex flex-col items-center gap-2 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route */}
            {logo && <img src={logo} alt="" className="h-20 w-20 object-contain" data-testid="login-logo" />}
            {school && <div className="text-sm font-semibold">{lang === "en" ? school.nameEn : school.nameMy}</div>}
          </div>
        )}
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-lg font-semibold">{t.login.title}</h1>
          <LanguageSwitcher lang={lang} />
        </div>
        <LoginForm t={t.login} />
      </div>
    </main>
  );
}
