import test from "node:test";
import assert from "node:assert/strict";
import { paymentDifference, paymentRecord, timesheetCsv } from "../extension/accounting.js";

test("payment comparisons use the currency's displayed precision", () => {
  const today = "2026-12-18";
  assert.deepEqual(paymentRecord(today, 125.015, "USD", today), { day: today, amount: 125.02 });
  assert.equal(paymentDifference(1.005, 1.01, "USD"), 0);
  assert.equal(paymentDifference(125.015, 125, "USD"), -0.02);
  assert.equal(paymentDifference(120.5, 124, "JPY"), 3);
  assert.equal(paymentDifference(100.0004, 100.001, "KWD"), 0.001);
  assert.throws(() => paymentRecord("2026-12-19", 125, "USD", today), /payment date/);
  assert.throws(() => paymentRecord(today, Infinity, "USD", today), /gross payment/);
});

test("downloaded timesheets include each day's rate and preserve older snapshots", () => {
  const hour = 3_600_000;
  const csv = timesheetCsv([
    { day: "2026-12-14", ms: 4 * hour, otMs: 0, amount: 80 },
    { day: "2026-12-15", ms: 3 * hour, otMs: hour, rate: 24, amount: 84 },
  ], { rate: 20, currency: "USD" });
  assert.equal(csv, "date,regular_hours,overtime_hours,paid_hours,hourly_rate,estimated_gross,currency\r\n"
    + "2026-12-14,4.0000,0.0000,4.0000,20,80.00,USD\r\n"
    + "2026-12-15,2.0000,1.0000,3.0000,24,84.00,USD\r\n");
});
