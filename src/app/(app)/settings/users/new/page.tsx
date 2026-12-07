import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { getDict } from "@/i18n/server";
import { NewUserForm } from "../forms";

export default async function NewUserPage() {
  await requireActor("user.manage");
  const { t, lang } = await getDict();
  const roles = await db.role.findMany({ orderBy: { nameEn: "asc" } });
  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-lg font-semibold">{t.users.new}</h1>
      <NewUserForm t={t} roles={roles.map((r) => ({ code: r.code, label: lang === "en" ? r.nameEn : r.nameMy }))} />
    </div>
  );
}
