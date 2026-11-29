"use client";
// The family pages' actions. The database checks every rule again
// (manager, last manager, member); here only the forms, windows and messages.
// Everything that asks something opens a window (components/dialog.tsx) —
// nothing opens inside the page and pushes it around.
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { ConfirmButton, ConfirmDialog, TEXT_ACTION } from "@/components/confirm-button";
import { DIALOG_ACTIONS, Dialog } from "@/components/dialog";
import { MoreMenu } from "@/components/menu";
import { Alert, Button, Field } from "@/components/ui";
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
import type { FamilyResult } from "@/lib/family/errors";
import { useI18n } from "@/lib/i18n/client";
import { fmt, localePath } from "@/lib/i18n/config";

const MAX_NAME = 60;
const noSubscribe = () => () => {};

// Runs an action; returns the message to show, or null when it worked
function useFamilyAction() {
  const { t } = useI18n();
  return async (run: () => Promise<FamilyResult<unknown>>): Promise<string | null> => {
    let result: FamilyResult<unknown>;
    try {
      result = await run();
    } catch {
      result = { ok: false, error: "generic" };
    }
    return result.ok ? null : t.family.errors[result.error];
  };
}

// ---------------------------------------------------------------------
// The name form: a new family (empty page / window) or a new name (window)
// ---------------------------------------------------------------------
function NameForm({
  id,
  label,
  hint,
  initial = "",
  submitLabel,
  onSubmit,
  onCancel,
}: {
  id: string;
  label: string;
  hint?: string;
  initial?: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<string | null>; // error message, or null
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!name.trim()) {
      setError(t.family.errors.badName);
      return;
    }
    startTransition(async () => {
      setError(await onSubmit(name));
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex w-full flex-col gap-5">
      <Field
        id={id}
        label={label}
        placeholder={t.family.namePlaceholder}
        hint={hint}
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={MAX_NAME}
        dir="auto"
        data-autofocus
        error={error ?? undefined}
      />
      {/* With "cancel" it sits in a window -> the window's buttons row */}
      <div className={onCancel ? DIALOG_ACTIONS : "flex flex-wrap gap-2"}>
        <Button type="submit" size="sm" block={false} disabled={pending}>
          {pending ? t.common.saving : submitLabel}
        </Button>
        {onCancel && (
          <Button variant="secondary" size="sm" block={false} disabled={pending} onClick={onCancel}>
            {t.common.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}

// A new family -> its own page
function useCreateFamily() {
  const { locale, t } = useI18n();
  const router = useRouter();
  return async (name: string) => {
    let result;
    try {
      result = await createFamily(name);
    } catch {
      return t.family.errors.generic;
    }
    if (!result.ok) return t.family.errors[result.error];
    router.push(localePath(locale, `/family/${result.value}`));
    return null;
  };
}

// No family yet: the form sits in the empty box itself
export function CreateFamily() {
  const { t } = useI18n();
  const create = useCreateFamily();
  return (
    <div className="w-full max-w-md">
      <NameForm id="family-name" label={t.family.createLabel} hint={t.family.nameHint} submitLabel={t.family.create} onSubmit={create} />
    </div>
  );
}

// "New family" in the title row -> a window
export function NewFamilyButton() {
  const { t } = useI18n();
  const create = useCreateFamily();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" block={false} onClick={() => setOpen(true)}>
        {t.family.newFamily}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t.family.newFamily} description={t.family.newFamilyText}>
        {open && (
          <NameForm
            id="new-family-name"
            label={t.family.createAnotherLabel}
            hint={t.family.nameHint}
            submitLabel={t.family.create}
            onSubmit={create}
            onCancel={() => setOpen(false)}
          />
        )}
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------------
// "⋯" beside the family's name: rename (managers), leave, delete (managers)
// ---------------------------------------------------------------------
type Member = { id: string; name: string; isMe: boolean; isManager: boolean };

export function FamilyMenu({
  groupId,
  name,
  label,
  manager,
  managers,
  members,
  recipes,
}: {
  groupId: string;
  name: string; // as saved ("כהן")
  label: string; // as shown ("משפחת כהן")
  manager: boolean;
  managers: number;
  members: Member[];
  recipes: number;
}) {
  const { t } = useI18n();
  const [dialog, setDialog] = useState<"rename" | "leave" | "delete" | null>(null);
  const close = () => setDialog(null);

  const items = [
    ...(manager ? [{ label: t.family.rename, onSelect: () => setDialog("rename") }] : []),
    { label: t.family.leave, onSelect: () => setDialog("leave"), danger: !manager },
    ...(manager ? [{ label: t.family.delete, onSelect: () => setDialog("delete"), danger: true }] : []),
  ];

  return (
    <>
      <MoreMenu label={t.family.menu} items={items} />
      {manager && <RenameDialog open={dialog === "rename"} onClose={close} groupId={groupId} name={name} />}
      <LeaveDialog
        open={dialog === "leave"}
        onClose={close}
        onDelete={() => setDialog("delete")}
        groupId={groupId}
        label={label}
        manager={manager}
        managers={managers}
        members={members}
      />
      {manager && <DeleteDialog open={dialog === "delete"} onClose={close} groupId={groupId} label={label} recipes={recipes} />}
    </>
  );
}

function RenameDialog({ open, onClose, groupId, name }: { open: boolean; onClose: () => void; groupId: string; name: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const run = useFamilyAction();
  return (
    <Dialog open={open} onClose={onClose} title={t.family.renameTitle}>
      {open && (
        <NameForm
          id={`rename-${groupId}`}
          label={t.family.nameLabel}
          hint={t.family.nameHint}
          initial={name}
          submitLabel={t.common.save}
          onCancel={onClose}
          onSubmit={async (value) => {
            const message = await run(() => renameFamily(groupId, value));
            if (!message) {
              onClose();
              router.refresh();
            }
            return message;
          }}
        />
      )}
    </Dialog>
  );
}

// Leaving. Three cases, each said up front (no error after the click):
// - someone else manages too (or she isn't a manager): just "are you sure?"
// - she's the only manager: she picks who will manage, then leaves
// - she's the only member: she can't leave — deleting is offered instead
function LeaveDialog({
  open,
  onClose,
  onDelete,
  groupId,
  label,
  manager,
  managers,
  members,
}: {
  open: boolean;
  onClose: () => void;
  onDelete: () => void;
  groupId: string;
  label: string;
  manager: boolean;
  managers: number;
  members: Member[];
}) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const run = useFamilyAction();
  const others = members.filter((m) => !m.isMe);
  const question = fmt(t.family.leaveConfirm, { family: label });

  const leave = async (successor?: string) => {
    const message = await run(() => leaveFamily(groupId, successor));
    if (!message) router.push(localePath(locale, "/family"));
    return message;
  };

  if (others.length === 0) {
    return (
      <Dialog
        open={open}
        onClose={onClose}
        title={question}
        description={manager ? t.family.leaveOnlyMember : t.family.leaveOnlyMemberNoManager}
        actions={
          <>
            {manager && (
              <Button variant="danger" size="sm" block={false} onClick={onDelete}>
                {t.family.delete}
              </Button>
            )}
            <Button variant="secondary" size="sm" block={false} data-autofocus onClick={onClose}>
              {t.common.close}
            </Button>
          </>
        }
      />
    );
  }

  if (manager && managers <= 1) {
    return <SuccessorDialog open={open} onClose={onClose} question={question} others={others} onLeave={leave} />;
  }

  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      question={question}
      note={t.family.leaveNote}
      confirmLabel={t.family.leave}
      onConfirm={() => leave()}
    />
  );
}

function SuccessorDialog({
  open,
  onClose,
  question,
  others,
  onLeave,
}: {
  open: boolean;
  onClose: () => void;
  question: string;
  others: Member[];
  onLeave: (successor: string) => Promise<string | null>;
}) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const close = () => {
    setChosen(null);
    setError(null);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      busy={pending}
      title={question}
      description={
        <>
          {t.family.leaveOnlyManager} {t.family.leaveNote}
        </>
      }
      actions={
        <>
          <Button
            variant="danger"
            size="sm"
            block={false}
            disabled={pending || !chosen}
            onClick={() =>
              chosen &&
              startTransition(async () => {
                setError(null);
                const message = await onLeave(chosen);
                if (message) setError(message);
              })
            }
          >
            {pending ? t.confirm.working : t.family.leaveWithSuccessor}
          </Button>
          <Button variant="secondary" size="sm" block={false} disabled={pending} onClick={close}>
            {t.common.cancel}
          </Button>
        </>
      }
    >
      <fieldset className="flex flex-col gap-2" disabled={pending}>
        <legend className="mb-2 text-[13px] font-medium">{t.family.successorLabel}</legend>
        <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
          {others.map((m, i) => (
            <label
              key={m.id}
              className={
                "flex h-12 shrink-0 items-center gap-3 rounded-field border px-4 text-[15px] transition-colors " +
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand/40 " +
                (chosen === m.id ? "border-ink/40 bg-brand-tint" : "border-line hover:bg-brand-tint")
              }
            >
              <input
                type="radio"
                name="successor"
                value={m.id}
                checked={chosen === m.id}
                onChange={() => setChosen(m.id)}
                className="outline-none"
                data-autofocus={i === 0 ? true : undefined}
              />
              <span className="truncate">
                {m.name}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && <Alert>{error}</Alert>}
    </Dialog>
  );
}

function DeleteDialog({
  open,
  onClose,
  groupId,
  label,
  recipes,
}: {
  open: boolean;
  onClose: () => void;
  groupId: string;
  label: string;
  recipes: number;
}) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const run = useFamilyAction();
  // Recipes in it: say so now, not after the click
  if (recipes > 0) {
    return (
      <Dialog
        open={open}
        onClose={onClose}
        title={fmt(t.family.deleteConfirm, { family: label })}
        description={t.family.deleteHasRecipes}
        actions={
          <Button variant="secondary" size="sm" block={false} data-autofocus onClick={onClose}>
            {t.common.close}
          </Button>
        }
      />
    );
  }
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      question={fmt(t.family.deleteConfirm, { family: label })}
      note={t.family.deleteNote}
      confirmLabel={t.family.delete}
      onConfirm={async () => {
        const message = await run(() => deleteFamily(groupId));
        if (!message) router.push(localePath(locale, "/family"));
        return message;
      }}
    />
  );
}

// ---------------------------------------------------------------------
// Invite links (managers): a new link opens in a window (shown once there),
// the open ones are listed with "cancel"
// ---------------------------------------------------------------------
export function InvitePanel({
  groupId,
  familyName,
  open,
}: {
  groupId: string;
  familyName: string;
  open: { id: string; label: string; token: string | null }[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const run = useFamilyAction();
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [rowCopied, setRowCopied] = useState<string | null>(null); // an open link copied from the list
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
        setError(t.family.errors.generic);
        return;
      }
      if (!result.ok) {
        setError(t.family.errors[result.error]);
        return;
      }
      // No language in the link: she opens it in the language she uses
      setLink(linkOf(result.value.token));
      router.refresh(); // the list of open links
    });

  const linkOf = (token: string) => `${window.location.origin}/join/${token}`;

  // An open link from the list: straight to the clipboard; if the browser
  // won't allow it, the same window as a new link (select / share there)
  const copyOpen = async (id: string, token: string) => {
    try {
      await navigator.clipboard.writeText(linkOf(token));
      setRowCopied(id);
      window.setTimeout(() => setRowCopied((c) => (c === id ? null : c)), 2500);
    } catch {
      setCopied(false);
      setLink(linkOf(token));
    }
  };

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
    <section aria-labelledby={`invites-${groupId}`} className="flex flex-col gap-4 rounded-photo border border-line bg-surface/60 p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex max-w-md flex-col gap-1">
          <h2 id={`invites-${groupId}`} className="font-serif text-[24px] font-normal leading-tight">
            {t.family.invitesTitle}
          </h2>
          <p className="text-sm leading-relaxed text-ink-soft">{t.family.invitesText}</p>
        </div>
        <Button size="sm" block={false} disabled={pending} onClick={newLink}>
          {pending ? t.family.creatingLink : t.family.newLink}
        </Button>
      </div>
      {error && <Alert>{error}</Alert>}

      {open.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <p className="text-[13px] font-medium">{t.family.openLinks}</p>
          <ul className="flex flex-col gap-2">
            {open.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-ink-soft">
                <span>{i.label}</span>
                <span className="flex items-center gap-x-6">
                {i.token && (
                  <button type="button" className={TEXT_ACTION} onClick={() => copyOpen(i.id, i.token!)}>
                    <span aria-live="polite">{rowCopied === i.id ? t.family.copied : t.family.copy}</span>
                  </button>
                )}
                <ConfirmButton
                  trigger="text"
                  variant="secondary"
                  label={t.family.cancelLink}
                  cancelLabel={t.family.keepLink}
                  question={t.family.cancelLinkQuestion}
                  note={t.family.cancelLinkNote}
                  onConfirm={async () => {
                    const message = await run(() => revokeInvite(i.id));
                    if (!message) router.refresh();
                    return message;
                  }}
                />
                </span>
              </li>
            ))}
          </ul>
          {open.some((i) => !i.token) && <p className="text-[13px] text-ink-faint">{t.family.openLinksNote}</p>}
        </div>
      )}

      <Dialog
        open={link !== null}
        onClose={() => setLink(null)}
        title={t.family.linkReady}
        description={t.family.inviteLinkHint}
        actions={
          <>
            <Button size="sm" block={false} data-autofocus onClick={copy}>
              {copied ? t.family.copied : t.family.copy}
            </Button>
            {canShare && link && (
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
            <Button variant="secondary" size="sm" block={false} onClick={() => setLink(null)}>
              {t.common.close}
            </Button>
          </>
        }
      >
        {link && (
          <Field
            id={`invite-link-${groupId}`}
            label={t.family.inviteLink}
            value={link}
            readOnly
            dir="ltr"
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
      </Dialog>
    </section>
  );
}

// ---------------------------------------------------------------------
// A member's "⋯" (managers): manager on/off, remove
// ---------------------------------------------------------------------
export function MemberMenu({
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
  const router = useRouter();
  const run = useFamilyAction();
  const [dialog, setDialog] = useState<"role" | "remove" | null>(null);
  const close = () => setDialog(null);

  return (
    <>
      <MoreMenu
        label={fmt(t.family.memberMenu, { name })}
        items={[
          { label: isManager ? t.family.unmakeManager : t.family.makeManager, onSelect: () => setDialog("role") },
          { label: t.family.remove, onSelect: () => setDialog("remove"), danger: true },
        ]}
      />
      <ConfirmDialog
        open={dialog === "role"}
        onClose={close}
        variant="secondary"
        question={fmt(isManager ? t.family.unmakeManagerQuestion : t.family.makeManagerQuestion, { name })}
        note={isManager ? t.family.unmakeManagerNote : t.family.makeManagerNote}
        confirmLabel={isManager ? t.family.unmakeManager : t.family.makeManager}
        cancelLabel={isManager ? t.family.keepManager : undefined}
        onConfirm={async () => {
          const message = await run(() => setMemberRole(groupId, userId, !isManager));
          if (!message) router.refresh();
          return message;
        }}
      />
      <ConfirmDialog
        open={dialog === "remove"}
        onClose={close}
        question={fmt(t.family.removeConfirm, { name })}
        note={t.family.removeNote}
        confirmLabel={t.family.remove}
        onConfirm={async () => {
          const message = await run(() => removeMember(groupId, userId));
          if (!message) router.refresh();
          return message;
        }}
      />
    </>
  );
}
