"use server";
// "Forgot password" and "set / change password".
// Everything is decided here again (who she is, which form applies) —
// nothing from the browser is trusted except what she typed.
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { actionLocale } from "@/lib/i18n/action-locale";
import { localePath } from "@/lib/i18n/config";
import { MIN_PASSWORD, authErrorKey, type AuthErrorKey } from "./errors";
import { loginMethods, passwordContext, siteOrigin } from "./login-methods";
import { checkPasswordForm, type PasswordMode } from "./password-mode";

// ---------------------------------------------------------------------
// Forgot password: email her a link to choose a new one
// ---------------------------------------------------------------------
export type ResetRequestState = {
  error?: AuthErrorKey;
  notRegistered?: boolean; // show "go to sign-up"
  sent?: boolean;
  email?: string;
};

export async function requestPasswordReset(
  _prev: ResetRequestState,
  formData: FormData,
): Promise<ResetRequestState> {
  const locale = await actionLocale(formData);
  const raw = formData.get("email");
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!email) return { error: "missingEmail", email };

  // The login screen already says "not registered", so saying it here too
  // reveals nothing new — and saves her waiting for an email that won't come.
  // A Google-only account does get the email: that's how she adds a password.
  const methods = await loginMethods(email);
  if (methods === null) return { error: "notRegistered", notRegistered: true, email };

  const supabase = await createClient();
  const next = localePath(locale, "/password");
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${await siteOrigin()}/auth/callback?next=${encodeURIComponent(next)}`,
  });
  if (error) return { error: authErrorKey(error), email };
  return { sent: true, email };
}

// ---------------------------------------------------------------------
// Choose a password (add / after the email link / change)
// ---------------------------------------------------------------------
export type SetPasswordState = {
  error?: AuthErrorKey;
  mode?: PasswordMode; // the form to show now (the server may have changed it)
  done?: boolean;
};

export async function setPassword(_prev: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  const locale = await actionLocale(formData);
  const value = (key: string) => {
    const v = formData.get(key);
    return typeof v === "string" ? v : ""; // passwords are not trimmed
  };

  let context;
  try {
    context = await passwordContext();
  } catch {
    return { error: "unknown" };
  }
  if (!context.email) redirect(localePath(locale, "/login"));
  const { email, mode } = context;

  const values = { current: value("current"), password: value("password"), confirm: value("confirm") };
  const formError = checkPasswordForm(mode, values, MIN_PASSWORD);
  if (formError) return { error: formError, mode };

  const supabase = await createClient();

  if (mode === "change") {
    // Prove she knows the current password (logging in again as herself)
    const { error } = await supabase.auth.signInWithPassword({ email, password: values.current });
    if (error) {
      return { error: error.code === "invalid_credentials" ? "wrongCurrentPassword" : authErrorKey(error), mode };
    }
  }

  // current_password too, in case "require current password" is ever turned on in Supabase
  const { error } = await supabase.auth.updateUser(
    mode === "change" ? { password: values.password, current_password: values.current } : { password: values.password },
  );
  if (error) {
    if (error.code === "session_not_found" || error.code === "session_expired") {
      redirect(localePath(locale, "/login"));
    }
    return { error: authErrorKey(error), mode };
  }
  return { done: true, mode };
}
