// Pure helpers for the admin page (tested in tests/admin.test.ts).

// "2026-11" -> the month's first and last day ("YYYY-MM-DD"), Israel calendar.
// Anything else -> null (the page then uses the current month).
export function monthRange(month: string): { from: string; to: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const year = Number(m[1]);
  const mon = Number(m[2]);
  if (mon < 1 || mon > 12 || year < 2020 || year > 2100) return null;
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return { from: `${m[1]}-${m[2]}-01`, to: `${m[1]}-${m[2]}-${String(last).padStart(2, "0")}` };
}

// The current month in Israel, "YYYY-MM"
export function currentMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}`;
}

// "2026-11" -> "2026-10" / "2026-12"
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let n = bytes / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

// Costs are small: show cents precisely, and "<$0.01" instead of "$0.00"
export function formatUsd(usd: number): string {
  if (usd === 0) return "$0";
  if (usd < 0.01) return "<$0.01";
  return `$${usd.toFixed(2)}`;
}

// Scan allowance form: empty limit = no scanning. Returns null when invalid.
export function readAllowance(limit: string, credits: string): { dailyLimit: number | null; credits: number } | null {
  const l = limit.trim();
  const c = credits.trim();
  const int = (s: string, max: number) => (/^\d+$/.test(s) && Number(s) <= max ? Number(s) : NaN);
  const dailyLimit = l === "" ? null : int(l, 500);
  const cr = c === "" ? 0 : int(c, 100000);
  if (Number.isNaN(dailyLimit) || Number.isNaN(cr)) return null;
  return { dailyLimit, credits: cr };
}
