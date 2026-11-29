"use client";
// Below the book form: move the whole book (with its recipes) to another kitchen
import { useRouter } from "next/navigation";
import { MoveControl } from "@/components/move-control";
import { moveCookbook } from "@/lib/actions/move";
import type { Kitchen } from "@/lib/family/kitchens";
import { useI18n } from "@/lib/i18n/client";
import { localePath } from "@/lib/i18n/config";

export function MoveBook({ bookId, targets }: { bookId: string; targets: Kitchen[] }) {
  const { locale, t } = useI18n();
  const router = useRouter();
  if (targets.length === 0) return null;
  return (
    <div className="mt-6 border-t border-line pt-6">
      <MoveControl
        label={t.family.moveBook}
        note={t.family.moveBookNote}
        targets={targets}
        onMove={(target) => moveCookbook(bookId, target)}
        afterMove={() => router.push(localePath(locale, "/books"))}
      />
    </div>
  );
}
