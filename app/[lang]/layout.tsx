// Root layout. The language is the first part of the URL (/he/..., /en/...),
// so <html lang dir> is known while the page is built — no cookies needed.
import type { Metadata } from "next";
import localFont from "next/font/local";
import { I18nProvider } from "@/lib/i18n/client";
import { dirOf, locales } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import "../globals.css";

// Fonts live in the project (app/fonts, free licenses) — nothing is fetched from
// Google, and next/font preloads them with a size-matched fallback (no jump).
// Each family is two files: Hebrew letters + Latin letters; the browser takes
// each letter from the file that has it.
const sansHe = localFont({ src: "../fonts/heebo-hebrew-wght-normal.woff2", weight: "100 900", variable: "--font-sans-he" });
const sansEn = localFont({ src: "../fonts/heebo-latin-wght-normal.woff2", weight: "100 900", variable: "--font-sans-en" });
const serifHe = localFont({
  src: "../fonts/frank-ruhl-libre-hebrew-wght-normal.woff2",
  weight: "300 900",
  variable: "--font-serif-he",
});
const serifEn = localFont({
  src: "../fonts/frank-ruhl-libre-latin-wght-normal.woff2",
  weight: "300 900",
  variable: "--font-serif-en",
});
const fontVars = [sansHe, sansEn, serifHe, serifEn].map((f) => f.variable).join(" ");

// Required with Cache Components: the possible values of [lang]
export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: { default: t.meta.siteName, template: `%s · ${t.meta.siteName}` },
    description: t.meta.description,
  };
}

export default async function RootLayout({ children }: LayoutProps<"/[lang]">) {
  const { locale, t } = await getI18n();
  return (
    <html lang={locale} dir={dirOf(locale)} className={`${fontVars} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <I18nProvider locale={locale} dictionary={t}>
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
