import Link from "next/link";
import { requireActor } from "@/modules/auth/session";
import { getDict } from "@/i18n/server";
import { PasswordForm } from "./password-form";

export default async function ChangePasswordPage() {
  const actor = await requireActor(undefined, { allowPasswordChange: true });
  const { t } = await getDict();
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-4 rounded-lg border border-slate-200 bg-white p-6">
        <h1 className="text-lg font-semibold">{t.account.changePassword}</h1>
        <p className="text-sm text-slate-600">{actor.email}</p>
        {actor.mustChangePassword && <p className="text-sm text-amber-700">{t.account.mustChangeNotice}</p>}
        <PasswordForm t={t.account} submit={t.common.save} />
        {!actor.mustChangePassword && <Link href="/" className="text-sm text-brand underline">{t.common.back}</Link>}
      </div>
    </main>
  );
}
