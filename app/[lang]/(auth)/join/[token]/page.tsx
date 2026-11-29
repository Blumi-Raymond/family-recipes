// Invite link: /join/<code>. Opens before logging in too (the code is the
// secret): she sees which family invited her, logs in or signs up, comes back
// here, and joins with one click. The database checks the code again.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth-shell";
import { Alert, LinkButton } from "@/components/ui";
import { getInvitePreview } from "@/lib/data/kitchens";
import { fmt, localePath } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { JoinButton } from "./join-button";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.join.metaTitle };
}

async function Invite({ params }: PageProps<"/[lang]/join/[token]">) {
  const [{ token }, { locale, t }, supabase] = await Promise.all([params, getI18n(), createClient()]);
  const [preview, { data: auth }] = await Promise.all([getInvitePreview(token), supabase.auth.getClaims()]);
  const loggedIn = Boolean(auth?.claims?.sub);
  const here = localePath(locale, `/join/${token}`);
  const home = localePath(locale);

  if (preview.status === "member") {
    return (
      <div className="flex flex-col gap-5">
        <Alert tone="success">{fmt(t.join.alreadyMember, { family: preview.family })}</Alert>
        <LinkButton href={home} size="md" block>
          {t.join.toRecipes}
        </LinkButton>
      </div>
    );
  }

  if (preview.status !== "ok") {
    return (
      <div className="flex flex-col gap-5">
        <Alert>{t.join.problems[preview.status]}</Alert>
        <p className="text-sm leading-relaxed text-ink-soft">{t.join.askNewLink}</p>
        <LinkButton href={loggedIn ? home : localePath(locale, "/login")} variant="secondary" size="md" block>
          {loggedIn ? t.join.toRecipes : t.join.toLogin}
        </LinkButton>
      </div>
    );
  }

  const invitation = preview.invitedBy
    ? fmt(t.join.invitedBy, { name: preview.invitedBy, family: preview.family })
    : fmt(t.join.invited, { family: preview.family });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p dir="auto" className="font-serif text-[26px] font-normal leading-tight">
          {preview.family}
        </p>
        <p className="text-[15px] leading-relaxed text-ink-soft">{invitation}</p>
        <p className="text-sm leading-relaxed text-ink-faint">{t.join.whatItMeans}</p>
      </div>
      {loggedIn ? (
        <JoinButton token={token} />
      ) : (
        <div className="flex flex-col gap-3">
          <LinkButton href={`${localePath(locale, "/login")}?next=${encodeURIComponent(here)}`} size="md" block>
            {t.join.login}
          </LinkButton>
          <LinkButton
            href={`${localePath(locale, "/signup")}?next=${encodeURIComponent(here)}`}
            variant="secondary"
            size="md"
            block
          >
            {t.join.signup}
          </LinkButton>
        </div>
      )}
    </div>
  );
}

export default async function JoinPage(props: PageProps<"/[lang]/join/[token]">) {
  const { t } = await getI18n();
  return (
    <AuthShell title={t.join.title} subtitle={t.join.subtitle}>
      <Suspense fallback={<div className="h-[260px]" />}>
        <Invite {...props} />
      </Suspense>
    </AuthShell>
  );
}
