// Admin page data. Every function here is checked again in the database
// (admin_* functions refuse anyone not in app_admins) — the page hiding
// itself is only so others don't see an empty page.
import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { fail } from "./common";

type Fn = Database["public"]["Functions"];
export type AdminUser = Fn["admin_users"]["Returns"][number];
export type AdminTag = Fn["admin_tags"]["Returns"][number];
export type AdminFamily = Fn["admin_families"]["Returns"][number];

export type AdminUsage = {
  totals: { kind: "scan" | "translate"; status: "succeeded" | "failed" | "pending"; count: number; input_tokens: number; output_tokens: number; cost_usd: number }[];
  by_user: { user_id: string; email: string | null; scans: number; translations: number; cost_usd: number }[];
  failures: { kind: "scan" | "translate"; created_at: string; email: string | null; model: string; error_code: string | null }[];
};

export type AdminStorage = {
  files: number;
  bytes: number;
  unused_files: number;
  unused_bytes: number;
  by_kind: { kind: string; files: number; bytes: number; unused_files: number }[];
};

// false also before the admin migration runs (the function is missing)
export const isAdmin = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("is_admin");
  if (error) {
    if (error.code !== "PGRST202") console.error("isAdmin:", error.code, error.message);
    return false;
  }
  return data === true;
});

export async function adminUsers(): Promise<AdminUser[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_users");
  if (error) fail("adminUsers", error);
  return data;
}

export async function adminUsage(from: string, to: string): Promise<AdminUsage> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_usage", { p_from: from, p_to: to });
  if (error) fail("adminUsage", error);
  const u = data as unknown as AdminUsage;
  // numeric arrives as a number or a string: make them numbers
  return {
    totals: u.totals.map((t) => ({ ...t, cost_usd: Number(t.cost_usd), input_tokens: Number(t.input_tokens), output_tokens: Number(t.output_tokens) })),
    by_user: u.by_user.map((b) => ({ ...b, cost_usd: Number(b.cost_usd) })),
    failures: u.failures,
  };
}

export async function adminTags(): Promise<AdminTag[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_tags");
  if (error) fail("adminTags", error);
  return data;
}

export async function adminStorage(): Promise<AdminStorage> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_storage");
  if (error) fail("adminStorage", error);
  const s = data as unknown as AdminStorage;
  return {
    files: Number(s.files),
    bytes: Number(s.bytes),
    unused_files: Number(s.unused_files),
    unused_bytes: Number(s.unused_bytes),
    by_kind: s.by_kind.map((k) => ({ ...k, bytes: Number(k.bytes) })),
  };
}

// What the server is set up with (names only — never the key itself)
export function adminSetup() {
  return {
    scanKey: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    scanModel: process.env.SCAN_MODEL?.trim() || null,
    translateModel: process.env.TRANSLATE_MODEL?.trim() || null,
  };
}

// Families (numbers only). [] before the family migration runs.
export async function adminFamilies(): Promise<AdminFamily[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_families");
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return [];
    fail("adminFamilies", error);
  }
  return data;
}
