"use client";
// "Where to save": her kitchen or one of her families. Shown only when she
// has more than one. Locked once photos were uploaded (the files are already
// in the chosen kitchen's folder) — the hint says how to change it.
import { Select } from "@/components/ui";
import { kitchenName, type Kitchen } from "@/lib/family/kitchens";
import { useI18n } from "@/lib/i18n/client";

export function KitchenSelect({
  id = "kitchen",
  kitchens,
  value,
  onChange,
  locked = false,
  lockedHint,
}: {
  id?: string;
  kitchens: Kitchen[];
  value: string;
  onChange: (id: string) => void;
  locked?: boolean;
  lockedHint?: string;
}) {
  const { t } = useI18n();
  if (kitchens.length < 2) return null;
  return (
    <Select
      id={id}
      label={t.family.saveTo}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={locked}
      hint={locked ? lockedHint : undefined}
    >
      {kitchens.map((k) => (
        <option key={k.id} value={k.id}>
          {kitchenName(k, t.family.personalKitchen)}
        </option>
      ))}
    </Select>
  );
}
