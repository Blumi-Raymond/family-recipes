// Which kind of password page to show, from facts the server checked:
//   "add"    — no password yet (signed up with Google): just choose one
//   "reset"  — came from a "forgot password" email in the last hour: choose a
//              new one, no need to know the old one
//   "change" — has a password and logged in normally: type the current one
//              first (so someone at an open computer can't take the account)
// amr = the login session's "how did she log in" list (inside the signed
// session token, so it can't be faked from the browser). The newest entry
// counts; "recovery" is the forgot-password link, "otp" a one-time email code.
export type PasswordMode = "add" | "reset" | "change";

export const RESET_WINDOW_SECONDS = 60 * 60;

type AmrEntry = { method: string; timestamp: number };

function readAmr(amr: unknown): AmrEntry[] {
  if (!Array.isArray(amr)) return [];
  return amr.filter(
    (e): e is AmrEntry =>
      typeof e === "object" && e !== null && typeof e.method === "string" && typeof e.timestamp === "number",
  );
}

export function passwordMode(hasPassword: boolean, amr: unknown, nowSeconds: number): PasswordMode {
  if (!hasPassword) return "add";
  const entries = readAmr(amr);
  if (entries.length === 0) return "change";
  const newest = entries.reduce((a, b) => (b.timestamp > a.timestamp ? b : a));
  const fromEmailLink = newest.method === "recovery" || newest.method === "otp";
  const age = nowSeconds - newest.timestamp;
  return fromEmailLink && age >= 0 && age <= RESET_WINDOW_SECONDS ? "reset" : "change";
}

// The form's own checks (the server runs the same ones again)
export type PasswordFormError = "missingPassword" | "passwordTooShort" | "passwordsDontMatch" | "missingCurrent";

export function checkPasswordForm(
  mode: PasswordMode,
  values: { current: string; password: string; confirm: string },
  minLength: number,
): PasswordFormError | null {
  if (mode === "change" && !values.current) return "missingCurrent";
  if (!values.password) return "missingPassword";
  if (values.password.length < minLength) return "passwordTooShort";
  if (values.password !== values.confirm) return "passwordsDontMatch";
  return null;
}
