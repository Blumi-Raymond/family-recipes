"use client";
// "Which book": every book she can use, grouped by kitchen when she has
// several (her kitchen, each family). Choosing a book of another kitchen
// moves the form to that kitchen — before, only the current kitchen's books
// were listed, so a book in "my kitchen" was missing while "family" was the
// default (Blumi, 29.11). Once photos were uploaded the kitchen is locked:
// then only its own books can be chosen, and the hint says why.
import { Select } from "@/components/ui";
import { kitchenName, type Kitchen } from "@/lib/family/kitchens";
import { useI18n } from "@/lib/i18n/client";

export type BookOption = { id: string; title: string; group_id: string };

export function BookSelect({
  id,
  label,
  noBook,
  books,
  kitchens,
  groupId,
  value,
  onChange,
  canSwitch,
  lockedHint,
}: {
  id: string;
  label: string;
  noBook: string;
  books: BookOption[]; // all her books (any kitchen)
  kitchens: Kitchen[];
  groupId: string; // the form's kitchen now
  value: string;
  onChange: (bookId: string, groupId: string) => void;
  canSwitch: boolean; // false = the kitchen is fixed (photos uploaded, editing, a scan)
  lockedHint?: string;
}) {
  const { t } = useI18n();
  const own = books.filter((b) => b.group_id === groupId);
  const others = books.length > own.length;
  // Kitchens (in her order) that have books
  const groups = kitchens
    .map((k) => ({ kitchen: k, books: books.filter((b) => b.group_id === k.id) }))
    .filter((g) => g.books.length > 0);
  // Books of another kitchen can be chosen: say which kitchen each is in
  // (also when all of them are in one other kitchen)
  const grouped = canSwitch && others;

  const option = (b: BookOption) => (
    <option key={b.id} value={b.id}>
      {b.title}
    </option>
  );

  return (
    <Select
      id={id}
      label={label}
      value={value}
      onChange={(e) => {
        const bookId = e.target.value;
        const book = books.find((b) => b.id === bookId);
        onChange(bookId, book && canSwitch ? book.group_id : groupId);
      }}
      hint={!canSwitch && others && lockedHint ? lockedHint : undefined}
    >
      <option value="">{noBook}</option>
      {grouped
        ? groups.map((g) => (
            <optgroup key={g.kitchen.id} label={kitchenName(g.kitchen, t.family)}>
              {g.books.map(option)}
            </optgroup>
          ))
        : own.map(option)}
    </Select>
  );
}
