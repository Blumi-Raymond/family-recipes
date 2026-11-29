// Server helpers shared by the auth actions and the password page.
// (Not a "use server" file on purpose: these must not be callable from the browser.)
import "server-only";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { passwordMode, type PasswordMode } from "./password-mode";

// The site's address as the browser sees it (local, preview or live)
export async function siteOrigin() {
  const h = await headers();
  return h.get("origin") ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
}

// Which ways can this email log in? ["email"] / ["google"] / both.
// null = not registered, undefined = unknown (the check itself failed).
// "email" means the account has a password (also one added after Google).
export async function loginMethods(email: string): Promise<string[] | null | undefined> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("login_methods", { p_email: email });
  if (error) {
    console.error("login_methods error:", error.message);
    return undefined;
  }
  return data;
}

export type PasswordContext = { email: string; mode: PasswordMode } | { email: null; mode: null };

// The logged-in user and which password form she gets. email null = not logged in.
// Throws if it can't tell whether she has a password (never guess here:
// guessing "no password" would skip asking for the current one).
export async function passwordContext(): Promise<PasswordContext> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub || !claims.email) return { email: null, mode: null };
  const methods = await loginMethods(claims.email);
  if (methods === undefined) throw new Error("login_methods failed");
  const hasPassword = methods?.includes("email") ?? false;
  return {
    email: claims.email,
    mode: passwordMode(hasPassword, claims.amr, Math.floor(Date.now() / 1000)),
  };
}
