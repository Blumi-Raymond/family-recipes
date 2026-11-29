import { buttonClass } from "@/components/ui";
import { signOut } from "@/lib/auth/actions";
import type { Locale } from "@/lib/i18n/config";

export function SignOutButton({ locale, label }: { locale: Locale; label: string }) {
  return (
    <form action={signOut}>
      <input type="hidden" name="lang" value={locale} />
      <button
        type="submit"
        className={buttonClass("secondary", "sm", false, "px-4")}
      >
        {label}
      </button>
    </form>
  );
}
