// "Forgot password": she types her email and gets a link to choose a new
// password. Open to everyone (also logged in: she may have forgotten the
// current one). The part that reads the URL (?email=, ?error=) is inside
// <Suspense>, as Cache Components requires.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth-shell";
import { getI18n } from "@/lib/i18n/server";
import { ForgotForm } from "./forgot-form";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.forgot.metaTitle };
}

async function ForgotPanel({ searchParams }: PageProps<"/[lang]/forgot-password">) {
  const params = await searchParams;
  const email = typeof params.email === "string" ? params.email : "";
  return <ForgotForm initialEmail={email} badLink={params.error === "link"} />;
}

export default async function ForgotPasswordPage(props: PageProps<"/[lang]/forgot-password">) {
  const { t } = await getI18n();
  return (
    <AuthShell title={t.forgot.title} subtitle={t.forgot.subtitle}>
      <Suspense fallback={<div className="h-[220px]" />}>
        <ForgotPanel {...props} />
      </Suspense>
    </AuthShell>
  );
}
