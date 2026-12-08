import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { getSetting } from "@/modules/setup/settings";
import { Badge, Card, Table } from "@/components/ui";
import { SchoolForm, AddAccountForm, ToggleAccount, LogoForm } from "./forms";
import { logoUrl } from "@/components/school-logo";

export default async function SchoolSettingsPage() {
  const actor = await requireActor();
  if (!can(actor, "settings.manage") && !can(actor, "account.manage")) redirect("/forbidden");
  const { t, lang } = await getDict();
  const school = await db.school.findFirstOrThrow();
  const selfConfirm = await db.$transaction((tx) => getSetting(tx, "payments.selfConfirm"));
  const accounts = await db.financialAccount.findMany({ orderBy: [{ type: "asc" }, { name: "asc" }], include: { defaultMethod: true, glAccount: true } });
  const methods = await db.paymentMethod.findMany({ where: { isActive: true, kind: { in: ["CASH", "WALLET", "BANK"] } }, orderBy: { code: "asc" } });
  const name = (m: { nameMy: string; nameEn: string }) => (lang === "en" ? m.nameEn : m.nameMy);
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">{t.school.title}</h1>
      {can(actor, "settings.manage") && <LogoForm t={t} logoUrl={logoUrl(school)} />}
      {can(actor, "settings.manage") && <SchoolForm t={t} school={school} selfConfirm={selfConfirm} />}
      <Card title={t.school.accounts}>
        <Table head={[t.school.accountName, t.school.accountMethod, t.school.last4, "GL", t.finance.statusLabel, ""]}>
          {accounts.map((a) => (
            <tr key={a.id}>
              <td className="px-3 py-2">{a.name}</td>
              <td className="px-3 py-2">{a.defaultMethod ? name(a.defaultMethod) : a.type}</td>
              <td className="num px-3 py-2">{a.identifierMasked ?? "—"}</td>
              <td className="num px-3 py-2">{a.glAccount.code}</td>
              <td className="px-3 py-2"><Badge tone={a.isActive ? "green" : "slate"}>{a.isActive ? t.school.active : t.school.inactive}</Badge></td>
              <td className="px-3 py-2">{can(actor, "account.manage") && <ToggleAccount t={t} id={a.id} active={a.isActive} />}</td>
            </tr>
          ))}
        </Table>
        {can(actor, "account.manage") && (
          <div className="mt-4">
            <AddAccountForm t={t} methods={methods.map((m) => ({ code: m.code, name: name(m) }))} />
          </div>
        )}
      </Card>
    </div>
  );
}
