"use client";
// The family page's actions. The database checks every rule again
// (manager, last manager, member); here only the forms and their messages.
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { ConfirmButton, TEXT_ACTION } from "@/components/confirm-button";
import { Alert, Button, Field, LinkButton } from "@/components/ui";
import {
  createFamily,
  createInvite,
  deleteFamily,
  leaveFamily,
  removeMember,
  renameFamily,
  revokeInvite,
  setMemberRole,
} from "@/lib/actions/family";
import type { FamilyErrorKey, FamilyResult } from "@/lib/family/errors";
import { useI18n } from "@/lib/i18n/client";
import { fmt, localePath } from "@/lib/i18n/config";

const MAX_NAME = 60;
const noSubscribe = () => () => {};

// Runs an action; returns the message to show, or null when it worked
function useFamilyAction() {
  const { t } = useI18n();
  const router = useRouter();
  return async (run: () => Promise<FamilyResult<unknown>>): Promise<string | null> => {
    let result: FamilyResult<unknown>;
    try {
      result = await run();
    } catch {
      result = { ok: false, error: "generic" };
    }
    if (!result.ok) return t.family.errors[result.error];
    router.refresh();
    return null;
  };
}

// ---------------------------------------------------------------------
// Create a family. first: in the "no family yet" box. Otherwise it opens at
// the top of the page from "New family" (?new=1); Cancel / done closes it.
// ---------------------------------------------------------------------
export function CreateFamily({ first, focus = false }: { first: boolean; focus?: boolean }) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const familyPage = localePath(locale, "/family");

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!name.trim()) {
      setError(t.family.errors.badName);
      return;
    }
    startTransition(async () => {
      let result;
      try {
        result = await createFamily(name);
      } catch {
        result = { ok: false as const, error: "generic" as const };
      }
      if (!result.ok) {
        setError(t.family.errors[result.error]);
        return;
      }
      setError(null);
      setName("");
      // Shows the new family and closes the form (drops ?new=1)
      router.replace(familyPage, { scroll: false });
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex w-full max-w-md flex-col gap-4">
      <Field
        id="family-name"
        label={first ? t.family.createLabel : t.family.createAnotherLabel}
        placeholder={t.family.namePlaceholder}
        hint={t.family.nameHint}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={MAX_NAME}
        dir="auto"
        autoFocus={!first || focus}
        error={error ?? undefined}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" block={false} disabled={pending}>
          {pending ? t.common.saving : t.family.create}
        </Button>
        {!first && (
          <LinkButton href={familyPage} variant="secondary" scroll={false}>
            {t.common.cancel}
          </LinkButton>
        )}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------
// Rename (managers)
// ---------------------------------------------------------------------
export function RenameFamily({ groupId, name: current }: { groupId: string; name: string }) {
  const { t } = useI18n();
  const run = useFamilyAction();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button type="button" className={TEXT_ACTION} onClick={() => setOpen(true)}>
        {t.family.rename}
      </button>
    );
  }
  return (
    <form
      noValidate
      className="flex w-full max-w-md flex-col gap-3"
      onKeyDown={(e) => e.key === "Escape" && !pending && setOpen(false)}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        startTransition(async () => {
          const message = await run(() => renameFamily(groupId, name));
          setError(message);
          if (!message) setOpen(false);
        });
      }}
    >
      <Field
        id={`rename-${groupId}`}
        label={t.family.nameLabel}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={MAX_NAME}
        dir="auto"
        error={error ?? undefined}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" block={false} disabled={pending}>
          {pending ? t.common.saving : t.common.save}
        </Button>
        <Button variant="secondary" size="sm" block={false} disabled={pending} onClick={() => setOpen(false)}>
          {t.common.cancel}
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------
// Invite links (managers): a new link is shown once, then only its dates
// ---------------------------------------------------------------------
export function InvitePanel({
  groupId,
  familyName,
  open,
}: {
  groupId: string;
  familyName: string;
  open: { id: string; label: string }[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const run = useFamilyAction();
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<FamilyErrorKey | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  // The phone's "share" sheet, where the browser has one (the server: no)
  const canShare = useSyncExternalStore(
    noSubscribe,
    () => "share" in navigator,
    () => false,
  );

  const newLink = () =>
    startTransition(async () => {
      setError(null);
      setCopied(false);
      let result;
      try {
        result = await createInvite(groupId);
      } catch {
        setError("generic");
        return;
      }
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // No language in the link: she opens it in the language she uses
      setLink(`${window.location.origin}/join/${result.value.token}`);
      router.refresh(); // the list of open links
    });

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // No clipboard permission: the link is selected in the field, she can copy it
      document.getElementById(`invite-link-${groupId}`)?.focus();
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-photo border border-line bg-surface/60 p-5 sm:p-6">
      <div className="flex flex-col gap-1">
        <h3 className="font-serif text-[22px] font-normal leading-tight">{t.family.invitesTitle}</h3>
        <p className="text-sm leading-relaxed text-ink-soft">{t.family.invitesText}</p>
      </div>

      {link ? (
        <div className="flex flex-col gap-3">
          <Field
            id={`invite-link-${groupId}`}
            label={t.family.inviteLink}
            value={link}
            readOnly
            dir="ltr"
            onFocus={(e) => e.currentTarget.select()}
            hint={t.family.inviteLinkHint}
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" block={false} onClick={copy}>
              {copied ? t.family.copied : t.family.copy}
            </Button>
            {canShare && (
              <Button
                variant="secondary"
                size="sm"
                block={false}
                onClick={() =>
                  navigator
                    .share({ title: familyName, text: fmt(t.family.shareText, { family: familyName }), url: link })
                    .catch(() => undefined)
                }
              >
                {t.family.share}
              </Button>
            )}
            <Button variant="secondary" size="sm" block={false} disabled={pending} onClick={newLink}>
              {pending ? t.family.creatingLink : t.family.anotherLink}
            </Button>
          </div>
        </div>
      ) : (
        <div>
          <Button size="sm" block={false} disabled={pending} onClick={newLink}>
            {pending ? t.family.creatingLink : t.family.newLink}
          </Button>
        </div>
      )}
      {error && <Alert>{t.family.errors[error]}</Alert>}

      {open.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <p className="text-[13px] font-medium">{t.family.openLinks}</p>
          <ul className="flex flex-col gap-2">
            {open.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-ink-soft">
                <span>{i.label}</span>
                <ConfirmButton
                  trigger="text"
                  variant="secondary"
                  label={t.family.cancelLink}
                  question={t.family.cancelLinkConfirm}
                  onConfirm={() => run(() => revokeInvite(i.id))}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// A member's row (managers): manager on/off, remove
// ---------------------------------------------------------------------
export function MemberActions({
  groupId,
  userId,
  name,
  isManager,
}: {
  groupId: string;
  userId: string;
  name: string;
  isManager: boolean;
}) {
  const { t } = useI18n();
  const run = useFamilyAction();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-start justify-end gap-x-5 gap-y-2">
        <button
          type="button"
          className={TEXT_ACTION}
          disabled={pending}
          onClick={() =>
            startTransition(async () => setError(await run(() => setMemberRole(groupId, userId, !isManager))))
          }
        >
          {isManager ? t.family.unmakeManager : t.family.makeManager}
        </button>
        <ConfirmButton
          trigger="text"
          label={t.family.remove}
          question={fmt(t.family.removeConfirm, { name })}
          note={t.family.removeNote}
          onConfirm={() => run(() => removeMember(groupId, userId))}
        />
      </div>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

// ---------------------------------------------------------------------
// Leave / delete
// ---------------------------------------------------------------------
export function LeaveFamily({ groupId, name }: { groupId: string; name: string }) {
  const { t } = useI18n();
  const run = useFamilyAction();
  return (
    <ConfirmButton
      trigger="text"
      label={t.family.leave}
      question={fmt(t.family.leaveConfirm, { family: name })}
      note={t.family.leaveNote}
      onConfirm={() => run(() => leaveFamily(groupId))}
    />
  );
}

export function DeleteFamily({ groupId, name }: { groupId: string; name: string }) {
  const { t } = useI18n();
  const run = useFamilyAction();
  return (
    <ConfirmButton
      trigger="text"
      label={t.family.delete}
      question={fmt(t.family.deleteConfirm, { family: name })}
      note={t.family.deleteNote}
      onConfirm={() => run(() => deleteFamily(groupId))}
    />
  );
}
