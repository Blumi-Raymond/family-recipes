// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPasswordForm, passwordMode, RESET_WINDOW_SECONDS } from "../lib/auth/password-mode";

const now = 1_800_000_000;

test("no password yet -> add, whatever the login", () => {
  assert.equal(passwordMode(false, [{ method: "oauth", timestamp: now - 10 }], now), "add");
  assert.equal(passwordMode(false, [{ method: "recovery", timestamp: now - 10 }], now), "add");
  assert.equal(passwordMode(false, undefined, now), "add");
});

test("forgot-password link in the last hour -> reset", () => {
  assert.equal(passwordMode(true, [{ method: "recovery", timestamp: now - 60 }], now), "reset");
  assert.equal(passwordMode(true, [{ method: "otp", timestamp: now - 60 }], now), "reset");
  assert.equal(passwordMode(true, [{ method: "recovery", timestamp: now - RESET_WINDOW_SECONDS }], now), "reset");
});

test("old link, normal login, or a later login -> change (needs the current password)", () => {
  assert.equal(passwordMode(true, [{ method: "recovery", timestamp: now - RESET_WINDOW_SECONDS - 1 }], now), "change");
  assert.equal(passwordMode(true, [{ method: "password", timestamp: now - 5 }], now), "change");
  assert.equal(passwordMode(true, [{ method: "oauth", timestamp: now - 5 }], now), "change");
  // the newest entry counts, in any order
  assert.equal(
    passwordMode(true, [{ method: "password", timestamp: now - 5 }, { method: "recovery", timestamp: now - 100 }], now),
    "change",
  );
  assert.equal(
    passwordMode(true, [{ method: "password", timestamp: now - 500 }, { method: "recovery", timestamp: now - 100 }], now),
    "reset",
  );
});

test("missing or odd session data -> change (the safe side)", () => {
  for (const amr of [undefined, null, [], "recovery", [{ method: "recovery" }], [{ timestamp: now }], [null]]) {
    assert.equal(passwordMode(true, amr, now), "change", JSON.stringify(amr));
  }
  // a time in the future is not trusted
  assert.equal(passwordMode(true, [{ method: "recovery", timestamp: now + 600 }], now), "change");
});

test("form checks", () => {
  const ok = { current: "", password: "12345678", confirm: "12345678" };
  assert.equal(checkPasswordForm("add", ok, 8), null);
  assert.equal(checkPasswordForm("reset", ok, 8), null);
  assert.equal(checkPasswordForm("change", ok, 8), "missingCurrent");
  assert.equal(checkPasswordForm("change", { ...ok, current: "old-pass" }, 8), null);
  assert.equal(checkPasswordForm("add", { ...ok, password: "" }, 8), "missingPassword");
  assert.equal(checkPasswordForm("add", { current: "", password: "1234567", confirm: "1234567" }, 8), "passwordTooShort");
  assert.equal(checkPasswordForm("add", { ...ok, confirm: "12345679" }, 8), "passwordsDontMatch");
  // spaces count as characters (not trimmed) — the same as Supabase
  assert.equal(checkPasswordForm("add", { current: "", password: "1234567 ", confirm: "1234567 " }, 8), null);
});
