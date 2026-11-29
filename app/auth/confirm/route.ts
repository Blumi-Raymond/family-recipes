// The "forgot password" email link, when the Supabase email template points
// here (docs/password-reset-setup.md): ?token_hash=...&type=recovery.
// Unlike /auth/callback (?code=), this works even when the email is opened
// on another device or browser than the one that asked for it.
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  // The template passes where the request came from; only its language is used
  const lang = (searchParams.get("next") ?? "").includes("/en/") ? "en" : "he";

  if (tokenHash && type === "recovery") {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
    if (!error) return NextResponse.redirect(`${origin}/${lang}/password`);
    console.error("Auth confirm error:", error.code, error.message);
  }
  return NextResponse.redirect(`${origin}/${lang}/forgot-password?error=link`);
}
