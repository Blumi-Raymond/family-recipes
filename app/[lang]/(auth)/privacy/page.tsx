// Privacy policy — open to everyone, logged in or not (Google requires a
// public link to it before the Google login can be opened to all users).
// Static text only, from the dictionary.
import type { Metadata } from "next";
import Link from "next/link";
import { LanguageSwitch } from "@/components/language-switch";
import { Logo, textAction } from "@/components/ui";
import { fmt, localePath } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";

// Shown on the page and on Google's consent screen
const CONTACT_EMAIL = "blumi5807@gmail.com";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.privacy.metaTitle };
}

export default async function PrivacyPage() {
  const { locale, t } = await getI18n();
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-6 py-10 sm:px-12">
      <div className="flex items-center justify-between gap-4">
        <Logo name={t.meta.siteName} />
        <LanguageSwitch />
      </div>
      <div className="flex flex-col gap-2 pb-8 pt-12">
        <h1 className="font-serif text-[40px] font-normal leading-[1.1] tracking-tight">{t.privacy.title}</h1>
        <p className="text-sm text-ink-faint">{t.privacy.updated}</p>
      </div>
      <div className="flex flex-col gap-7">
        {t.privacy.sections.map((s) => (
          <section key={s.title} className="flex flex-col gap-2">
            <h2 className="font-serif text-xl">{s.title}</h2>
            <p className="text-[15px] leading-relaxed text-ink-soft">
              {s.body.includes("{email}") ? (
                <>
                  {fmt(s.body, { email: "" })}
                  <a href={`mailto:${CONTACT_EMAIL}`} dir="ltr" className={textAction("ink")}>
                    {CONTACT_EMAIL}
                  </a>
                </>
              ) : (
                s.body
              )}
            </p>
          </section>
        ))}
      </div>
      <div className="pt-10">
        <Link href={localePath(locale)} className={textAction("soft")}>
          {t.privacy.back}
        </Link>
      </div>
    </main>
  );
}
