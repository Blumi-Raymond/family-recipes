"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Alert, Button } from "@/components/ui";
import { acceptInvite } from "@/lib/actions/family";
import type { FamilyErrorKey } from "@/lib/family/errors";
import { useI18n } from "@/lib/i18n/client";
import { localePath } from "@/lib/i18n/config";

// auto: she just logged in / signed up from the invite -> join right away
// (no second "join" click). Once only; on an error the button stays to retry.
export function JoinButton({ token, auto = false }: { token: string; auto?: boolean }) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [error, setError] = useState<FamilyErrorKey | null>(null);
  const [joined, setJoined] = useState(false);
  const [pending, startTransition] = useTransition();
  const started = useRef(false);

  const join = useCallback(
    () =>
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
      }),
    [token, locale, router],
  );

  useEffect(() => {
    if (!auto || started.current) return;
    started.current = true;
    join();
  }, [auto, join]);

  return (
    <div className="flex flex-col gap-4">
      <Button
        disabled={pending || joined}
        onClick={join}
      >
        {pending || joined ? t.join.joining : t.join.join}
      </Button>
      {error && <Alert>{t.family.errors[error]}</Alert>}
    </div>
  );
}
