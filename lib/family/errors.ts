// Database error codes of family sharing (20261130100000_family_sharing.sql)
// -> a key in t.family.errors. Safe to import anywhere.
export const FAMILY_ERRORS = {
  FA001: "notAllowed",
  FA002: "badName",
  FA003: "notAllowed",
  FA004: "lastManager",
  FA005: "lastMember",
  FA006: "tooManyFamilies",
  FA007: "notEmpty",
  FA008: "noSuchMember",
  FA009: "tooManyInvites",
  FA010: "inviteInvalid",
  FA011: "inviteExpired",
  FA012: "inviteUsed",
  FA013: "inviteRevoked",
  FA014: "familyFull",
  FA020: "cantMove",
  FA021: "bookHasOthers",
  FA022: "moveFiles",
} as const;

// bookExists: found by the app before moving a book (not a database code)
export type FamilyErrorKey = (typeof FAMILY_ERRORS)[keyof typeof FAMILY_ERRORS] | "bookExists" | "generic";

export function familyErrorKey(error: { code?: string } | null | undefined): FamilyErrorKey {
  const code = error?.code ?? "";
  return code in FAMILY_ERRORS ? FAMILY_ERRORS[code as keyof typeof FAMILY_ERRORS] : "generic";
}

export type FamilyResult<T = undefined> = { ok: true; value: T } | { ok: false; error: FamilyErrorKey };
