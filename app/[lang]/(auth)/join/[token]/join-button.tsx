"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert, Button } from "@/components/ui";
import { acceptInvite } from "@/lib/actions/family";
import type { FamilyErrorKey } from "@/lib/family/errors";
import { useI18n } from "@/lib/i18n/client";
import { localePath } from "@/lib/i18n/config";

export function JoinButton({ token }: { token: string }) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [error, setError] = useState<FamilyErrorKey | null>(null);
  const [joined, setJoined] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex flex-col gap-4">
      <Button
        disabled={pending || joined}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            let result;
            try {
              result = await acceptInvite(token);
            } catch {
              setError("generic");
              return;
            }
            if (!result.ok) {
              setError(result.error);
              return;
            }
            setJoined(true); // locked until the recipes show
            router.push(`${localePath(locale)}?kitchen=${result.value}`);
          })
        }
      >
        {pending || joined ? t.join.joining : t.join.join}
      </Button>
      {error && <Alert>{t.family.errors[error]}</Alert>}
    </div>
  );
}
