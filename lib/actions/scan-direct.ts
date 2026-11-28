"use server";
// "Scan automatically" (stage 2D): the server sends the page photos to Claude
// and returns the checked answer — the same answer the free path gets by
// pasting. Off until ANTHROPIC_API_KEY is set (no code change needed).
// The steps (and why in this order): lib/scan/run-direct.ts
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getTags } from "@/lib/data/common";
import { actionLocale } from "@/lib/i18n/action-locale";
import { hasLocale } from "@/lib/i18n/config";
import { IMAGE_BUCKET } from "@/lib/images/paths";
import { scanWithClaude } from "@/lib/scan/anthropic";
import { directScanKey, scanApiBaseUrl, scanModel } from "@/lib/scan/direct";
import { runDirectScan, type DirectScanResult } from "@/lib/scan/run-direct";
import { isUuid } from "@/lib/validation";
import type { Json } from "@/lib/supabase/database.types";

export async function scanAutomatically(pageIds: string[], lang?: string): Promise<DirectScanResult> {
  const apiKey = directScanKey();
  if (!apiKey) return { ok: false, error: "notConfigured" };
  if (!Array.isArray(pageIds) || !pageIds.every((id) => typeof id === "string" && isUuid(id))) {
    return { ok: false, error: "pages" };
  }
  const locale = hasLocale(lang) ? lang : await actionLocale();
  const supabase = await createClient();

  return runDirectScan(pageIds, {
    apiKey,
    baseUrl: scanApiBaseUrl(),
    model: scanModel(),
    locale,
    pages: async (ids) => {
      const { data, error } = await supabase.from("source_pages").select("id, image_path").in("id", ids);
      if (error) {
        console.error("scanAutomatically pages error:", error.code, error.message);
        return null;
      }
      return data;
    },
    download: async (path) => {
      const { data, error } = await supabase.storage.from(IMAGE_BUCKET).download(path);
      if (error || !data) {
        console.error("scanAutomatically download error:", path, error?.message);
        return null;
      }
      return { bytes: new Uint8Array(await data.arrayBuffer()) };
    },
    tags: getTags,
    startScan: async (ids, model) => {
      const { data, error } = await supabase.rpc("start_scan", { p_page_ids: ids, p_model: model });
      if (error || !data) {
        if (error && !["SC001", "SC002", "SC003"].includes(error.code)) {
          console.error("start_scan error:", error.code, error.message);
        }
        return { ok: false, code: error?.code ?? null };
      }
      return { ok: true, id: data };
    },
    finishScan: async (id, f) => {
      const { error } = await supabase.rpc("finish_scan", {
        p_scan_id: id,
        p_status: f.status,
        p_error_code: f.errorCode,
        p_stop_reason: f.stopReason,
        p_input_tokens: f.inputTokens,
        p_output_tokens: f.outputTokens,
        p_cost_usd: f.costUsd,
        p_duration_ms: f.durationMs,
        p_result: f.result as Json,
      });
      if (error) console.error("finish_scan error:", error.code, error.message);
    },
    saveDraft: async (ids, answer) => {
      const { data, error } = await supabase.rpc("save_scan_draft", { p_page_ids: ids, p_answer: answer });
      if (error) {
        console.error("save_scan_draft (direct) error:", error.code, error.message);
        return null;
      }
      revalidatePath("/[lang]", "layout"); // the "waiting" number in the menu
      return data;
    },
    call: scanWithClaude,
  });
}
