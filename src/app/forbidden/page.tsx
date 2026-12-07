import Link from "next/link";
import { getDict } from "@/i18n/server";

export default async function Forbidden() {
  const { t } = await getDict();
  return (
    <main className="p-8">
      <p className="mb-4">{t.common.forbidden}</p>
      <Link href="/" className="text-brand underline">{t.nav.home}</Link>
    </main>
  );
}
