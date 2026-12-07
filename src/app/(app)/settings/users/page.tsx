import Link from "next/link";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { listUsers } from "@/modules/users/users";
import { getDict } from "@/i18n/server";
import { Badge, LinkButton, Table } from "@/components/ui";
import { yangonDateString } from "@/lib/dates";

export default async function UsersPage() {
  const actor = await requireActor("user.manage");
  const { t, lang } = await getDict();
  const users = await listUsers(db, actor);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">{t.users.title}</h1>
        <LinkButton href="/settings/users/new">{t.users.new}</LinkButton>
      </div>
      <Table head={[t.users.name, t.users.email, t.users.roles, t.student.status, t.users.lastSeen, ""]}>
        {users.map((u) => (
          <tr key={u.id}>
            <td className="px-3 py-2">{u.name}</td>
            <td className="px-3 py-2">{u.email}</td>
            <td className="px-3 py-2">{u.roles.map((r) => (lang === "en" ? r.role.nameEn : r.role.nameMy)).join("၊ ")}</td>
            <td className="px-3 py-2">
              <Badge tone={u.isActive ? "green" : "red"}>{u.isActive ? t.users.active : t.users.inactive}</Badge>{" "}
              {u.mustChangePassword && <Badge tone="amber">{t.users.mustChange}</Badge>}
            </td>
            <td className="num px-3 py-2">{u.sessions[0] ? yangonDateString(u.sessions[0].updatedAt) : "—"}</td>
            <td className="px-3 py-2"><Link className="text-brand underline" href={`/settings/users/${u.id}`}>{t.users.edit}</Link></td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
