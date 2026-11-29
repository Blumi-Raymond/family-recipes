"use client";
import Link from "next/link";
import { useActionState } from "react";
import { Alert, Button, Field, textAction } from "@/components/ui";
import { requestPasswordReset, type ResetRequestState } from "@/lib/auth/password-actions";
import { useI18n } from "@/lib/i18n/client";
import { fmt, localePath } from "@/lib/i18n/config";

export function ForgotForm({ initialEmail, badLink }: { initialEmail: string; badLink: boolean }) {
  const { locale, t } = useI18n();
  const [state, action, pending] = useActionState<ResetRequestState, FormData>(requestPasswordReset, {
    email: initialEmail,
  });
  const emailQuery = state.email ? `?email=${encodeURIComponent(state.email)}` : "";
  const loginHref = localePath(locale, "/login") + emailQuery;
  const ltrField = locale === "he" ? "text-right" : "";

  return (
    <div className="flex flex-col gap-7 short:gap-5">
      {/* Shown until she asks again, so it doesn't sit above "we sent you a link" */}
      {badLink && !state.sent && !state.error && <Alert>{t.forgot.noticeLink}</Alert>}

      <form action={action} className="flex flex-col gap-[18px] short:gap-3.5">
        <input type="hidden" name="lang" value={locale} />
        <Field
          id="email"
          name="email"
          type="email"
          label={t.auth.email}
          dir="ltr"
          autoComplete="email"
          placeholder="name@gmail.com"
          required
          defaultValue={state.email}
          invalid={state.notRegistered}
          className={ltrField}
        />

        {state.sent && <Alert tone="success">{fmt(t.forgot.sent, { email: state.email ?? "" })}</Alert>}
        {state.error && (
          <Alert>
            {t.authErrors[state.error]}{" "}
            {state.notRegistered && (
              <Link href={localePath(locale, "/signup") + emailQuery} className="font-medium underline underline-offset-4">
                {t.login.toSignup}
              </Link>
            )}
          </Alert>
        )}

        <Button type="submit" disabled={pending} className="mt-1">
          {pending ? t.forgot.submitting : state.sent ? t.forgot.sendAgain : t.forgot.submit}
        </Button>
      </form>

      <Link href={loginHref} className={textAction("soft", "self-center")}>
        {t.forgot.backToLogin}
      </Link>
    </div>
  );
}
