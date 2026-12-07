import type { Metadata } from "next";
import { getLang } from "@/i18n/server";
import "./globals.css";

// Every page is per-user and per-request (auth, permissions, live balances); no static shell to validate.
export const instant = false;

export const metadata: Metadata = { title: "School ERP" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} className="h-full">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
