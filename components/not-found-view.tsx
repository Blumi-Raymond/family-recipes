// "Not found", in the site's style (the same soft card as empty lists).
// Used inside the logged-in site (header stays) and for unknown addresses.
import { localePath } from "@/lib/i18n/config";
import { getI18n } from "@/lib/i18n/server";
import { EmptyState, LinkButton } from "./ui";

export async function NotFoundView() {
  const { locale, t } = await getI18n();
  return (
    <EmptyState
      title={t.notFound.title}
      text={t.notFound.text}
      action={<LinkButton href={localePath(locale)}>{t.notFound.home}</LinkButton>}
    />
  );
}
