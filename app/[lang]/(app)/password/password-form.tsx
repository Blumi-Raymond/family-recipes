"use client";
import Link from "next/link";
import { useActionState } from "react";
import { Alert, Button, Field, LinkButton, textAction } from "@/components/ui";
import { MIN_PASSWORD } from "@/lib/auth/errors";
import { setPassword, type SetPasswordState } from "@/lib/auth/password-actions";
import type { PasswordMode } from "@/lib/auth/password-mode";
import { useI18n } from "@/lib/i18n/client";
import { fmt, localePath } from "@/lib/i18n/config";

export function PasswordForm({ mode: initialMode, email }: { mode: PasswordMode; email: string }) {
  const { locale, t } = useI18n();
  const [state, action, pending] = useActionState<SetPasswordState, FormData>(setPassword, {});
  // The server may answer with another form (e.g. the email link's hour ran out)
  const mode = state.mode ?? initialMode;
  const ltrField = locale === "he" ? "text-right" : "";

  if (state.done) {
    return (
      <div className="flex max-w-md flex-col items-start gap-6">
        <Alert tone="success">{mode === "add" ? t.password.doneAdd : t.password.doneOther}</Alert>
        <LinkButton href={localePath(locale)}>{t.password.toRecipes}</LinkButton>
      </div>
    );
  }

  return (
    <form action={action} className="flex max-w-md flex-col gap-[18px]">
      <input type="hidden" name="lang" value={locale} />
      {/* Lets the browser's password manager save the new password for this email */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />

      {mode === "change" && (
        <div className="flex flex-col gap-2">
          <Field
            id="current"
            name="current"
            type="password"
            label={t.password.current}
            dir="ltr"
            autoComplete="current-password"
            required
            invalid={state.error === "wrongCurrentPassword" || state.error === "missingCurrent"}
            className={ltrField}
          />
          <Link
            href={`${localePath(locale, "/forgot-password")}?email=${encodeURIComponent(email)}`}
            className={textAction("soft", "self-start text-[13px]")}
          >
            {t.password.forgotCurrent}
          </Link>
        </div>
      )}
      <Field
        id="password"
        name="password"
        type="password"
        label={t.password.newPassword}
        hint={fmt(t.auth.passwordHint, { min: MIN_PASSWORD })}
        dir="ltr"
        autoComplete="new-password"
        minLength={MIN_PASSWORD}
        required
        className={ltrField}
      />
      <Field
        id="confirm"
        name="confirm"
        type="password"
        label={t.password.confirm}
        dir="ltr"
        autoComplete="new-password"
        required
        invalid={state.error === "passwordsDontMatch"}
        className={ltrField}
      />

      {state.error && <Alert>{fmt(t.authErrors[state.error], { min: MIN_PASSWORD })}</Alert>}

      <Button type="submit" block={false} disabled={pending} className="mt-1 self-start">
        {pending ? t.password.submitting : t.password.submit}
      </Button>
    </form>
  );
}
