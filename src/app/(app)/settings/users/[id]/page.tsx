import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { getDict } from "@/i18n/server";
import { Badge } from "@/components/ui";
import { EditUserForms } from "../forms";

export default async function EditUserPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("user.manage");
  const { t, lang } = await getDict();
  const { id } = await params;
  const user = await db.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
  if (!user) notFound();
  const roles = await db.role.findMany({ orderBy: { nameEn: "asc" } });
  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-lg font-semibold">
        {user.name} <span className="text-sm font-normal text-slate-500">{user.email}</span>{" "}
        <Badge tone={user.isActive ? "green" : "red"}>{user.isActive ? t.users.active : t.users.inactive}</Badge>
      </h1>
      <EditUserForms
        t={t}
        roles={roles.map((r) => ({ code: r.code, label: lang === "en" ? r.nameEn : r.nameMy }))}
        userId={user.id}
        selected={user.roles.map((r) => r.role.code)}
        isActive={user.isActive}
        isSelf={user.id === actor.userId}
      />
    </div>
  );
}
