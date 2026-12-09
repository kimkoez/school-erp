import Link from "next/link";
import { logoUrl } from "@/components/school-logo";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { LanguageSwitcher } from "@/components/language-switcher";
import { logout } from "@/app/actions";
import { db } from "@/lib/db";

/** App shell. Sidebar lists only modules that are built and that this user may use (spec §36). */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  const { t, lang } = await getDict();
  const school = await db.school.findFirst();
  const nav = [
    { href: "/", label: t.nav.home, show: can(actor, "dashboard.home") },
    { href: "/students", label: t.nav.students, show: can(actor, "student.read") },
    { href: "/tasks", label: t.tasks.nav, show: true },
    { href: "/payments", label: t.pay.nav, show: can(actor, "payment.create") || can(actor, "payment.confirm") },
    { href: "/reports/monthly", label: t.report.nav, show: can(actor, "report.finance") },
    { href: "/imports/students", label: t.roster.nav, show: can(actor, "student.import") },
    { href: "/imports/opening", label: t.imports.nav, show: can(actor, "student.import") || can(actor, "import.approve") },
    { href: "/settings/school", label: t.school.nav, show: can(actor, "settings.manage") || can(actor, "account.manage") },
    { href: "/settings/users", label: t.nav.users, show: can(actor, "user.manage") },
  ].filter((n) => n.show);
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-56 shrink-0 flex-col bg-brand text-brand-fg md:flex print:hidden">
        <div className="flex items-center gap-2 px-4 py-4 text-sm font-semibold">
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route */}
          {logoUrl(school) && <img src={logoUrl(school)!} alt="" className="h-10 w-10 shrink-0 rounded bg-white object-contain p-0.5" data-testid="sidebar-logo" />}
          <span>{(lang === "en" ? school?.nameEn : school?.nameMy) ?? t.appName}</span>
        </div>
        <nav className="flex-1 space-y-1 px-2">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className="block rounded px-3 py-2 text-sm hover:bg-white/10">
              {n.label}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2 print:hidden">
          <nav className="flex gap-3 text-sm md:hidden">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className="text-brand">
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <a href="/account/password" className="text-slate-600 hover:underline" title={t.nav.myPassword}>{actor.name}</a>
            <LanguageSwitcher lang={lang} />
            <form action={logout}>
              <button className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100">{t.nav.logout}</button>
            </form>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-6 print:p-0">{children}</main>
      </div>
    </div>
  );
}
