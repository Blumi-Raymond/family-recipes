// Password page — three forms in one (lib/auth/password-mode.ts):
// add (signed up with Google), reset (came from the "forgot password" email),
// change (types the current password first). Opened from "Password" in the
// header, and the forgot-password email lands here.
import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { FormSkeleton } from "@/components/skeletons";
import { PageHeader } from "@/components/ui";
import { passwordContext } from "@/lib/auth/login-methods";
import { fmt, localePath } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import { PasswordForm } from "./password-form";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.password.metaTitle };
}

async function PasswordPanel() {
  const [{ locale, t }, context] = await Promise.all([getI18n(), passwordContext()]);
  if (!context.email) redirect(localePath(locale, "/login"));
  const { email, mode } = context;
  const title = mode === "add" ? t.password.titleAdd : mode === "reset" ? t.password.titleReset : t.password.titleChange;
  const subtitle =
    mode === "add" ? t.password.subtitleAdd : mode === "reset" ? t.password.subtitleReset : t.password.subtitleChange;
  return (
    <>
      <PageHeader title={title} subtitle={fmt(subtitle, { email })} />
      <PasswordForm mode={mode} email={email} />
    </>
  );
}

export default function PasswordPage() {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <PasswordPanel />
    </Suspense>
  );
}
