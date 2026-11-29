// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { currentMonth, formatBytes, formatUsd, monthRange, readAllowance, shiftMonth } from "../lib/admin/format";

test("month range: first and last day, leap years, bad input", () => {
  assert.deepEqual(monthRange("2026-11"), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(monthRange("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(monthRange("2027-02"), { from: "2027-02-01", to: "2027-02-28" });
  assert.deepEqual(monthRange("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
  for (const bad of ["", "2026-13", "2026-00", "2026-1", "26-11", "2026-11-01", "abc", "1999-01"]) {
    assert.equal(monthRange(bad), null, bad);
  }
});

test("current month is Israel's (a night in UTC can already be tomorrow)", () => {
  // 30.11 23:30 UTC = 1.12 01:30 in Israel
  assert.equal(currentMonth(new Date("2026-11-30T23:30:00Z")), "2026-12");
  assert.equal(currentMonth(new Date("2026-11-30T12:00:00Z")), "2026-11");
});

test("shift month across years", () => {
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-06", 0), "2026-06");
});

test("bytes and dollars", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(250 * 1024 * 1024), "250 MB");
  assert.equal(formatBytes(3 * 1024 ** 3), "3.0 GB");
  assert.equal(formatUsd(0), "$0");
  assert.equal(formatUsd(0.004), "<$0.01");
  assert.equal(formatUsd(1.236), "$1.24");
});

test("scan allowance form", () => {
  assert.deepEqual(readAllowance("", ""), { dailyLimit: null, credits: 0 });
  assert.deepEqual(readAllowance(" 5 ", ""), { dailyLimit: 5, credits: 0 });
  assert.deepEqual(readAllowance("0", "20"), { dailyLimit: 0, credits: 20 });
  for (const [l, c] of [["501", ""], ["-1", ""], ["2.5", ""], ["x", ""], ["5", "-3"], ["5", "100001"]]) {
    assert.equal(readAllowance(l, c), null, `${l}/${c}`);
  }
});
