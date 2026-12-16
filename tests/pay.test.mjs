import test from "node:test";
import assert from "node:assert/strict";
import { calculatePay, changedDays, historicalPay, payPeriod, payRange, readPay } from "../extension/pay.js";
import { readTotalsWeeks } from "../extension/totals-weeks.js";

const hour = 3_600_000;
const at = day => Date.parse(day + "T18:00:00");
const row = (day, hours, kind = "work") => ({ day, kind, start: at(day) - hours * hour, end: at(day) });
const settings = { enabled: true, rate: 20 };
const monday = readTotalsWeeks();

test("estimates are opt-in and disabled without a valid hourly rate", () => {
  for (const pay of [undefined, { ...settings, rate: -10 }, { ...settings, rate: Infinity }, { rate: 15 }]) {
    assert.equal(calculatePay(Date.now(), [], { pay }).todayFormatted, "");
  }
  const pay = readPay({ ...settings, length: 1.5, anchor: "2024-02-31", currency: "invalid" });
  assert.equal(pay.length, 14);
  assert.equal(pay.currency, "USD");
  const empty = calculatePay(at("2024-02-01"), [], { pay });
  assert.equal(empty.period.amount, 0);
  assert.deepEqual(empty.days, []);
});

test("semimonthly and repeating periods handle leap months and dates before the cycle anchor", () => {
  const twice = readPay({ ...settings, period: "semimonthly" });
  assert.deepEqual(payPeriod("2024-02-15", twice, monday), { from: "2024-02-01", to: "2024-02-15" });
  assert.deepEqual(payPeriod("2024-02-16", twice, monday), { from: "2024-02-16", to: "2024-02-29" });
  const period = readPay({ ...settings, period: "biweekly", anchor: "2024-03-18" });
  assert.deepEqual(payPeriod("2024-03-10", period, monday), { from: "2024-03-04", to: "2024-03-17" });
  const custom = readPay({ ...settings, period: "custom", anchor: "2024-12-31", length: 10 });
  assert.deepEqual(payPeriod("2025-01-10", custom, monday), { from: "2025-01-10", to: "2025-01-19" });
});

test("paid time excludes personal work, long idle and future dates, with optional short idle", () => {
  const day = "2025-01-15";
  const rows = [row(day, 3), row(day, 0.25, "pause"), row(day, 1, "idle"),
    { ...row(day, 0.5), personal: true }, row(day, 1, "personal"), row("2025-01-16", 4)];
  const withBreaks = calculatePay(at(day), rows, { pay: settings });
  assert.equal(withBreaks.week.amount, 65);
  const noBreaks = calculatePay(at(day), rows, { pay: { ...settings, shortIdle: false } });
  assert.equal(noBreaks.today.amount, 60);
});

test("overtime carries from the previous pay period but its pay stays out of the new period", () => {
  const pay = readPay({ ...settings, period: "semimonthly", overtime: true, threshold: 20, multiplier: 1.5 });
  const end = at("2025-01-19");
  assert.deepEqual(payRange(end, pay, monday), { from: "2025-01-13", to: "2025-01-19" });
  const rows = [row("2025-01-16", 5), row("2025-01-13", 9), row("2025-01-15", 9), row("2025-01-19", 2)];
  const result = calculatePay(end, rows, { pay });
  assert.equal(result.week.amount, 550);
  assert.equal(result.period.amount, 190);
  assert.equal(result.today.amount, 60);
  assert.equal(result.period.otMs, 5 * hour);
  const sunday = readTotalsWeeks({ weekday: 0 });
  const shifted = calculatePay(end, rows, { pay, totalsWeeks: sunday });
  assert.equal(shifted.period.amount, 170);
  assert.equal(shifted.week.amount, 40);
  assert.equal(shifted.today.otMs, 0);
});

test("monthly week anchors reset overtime even for a short week", () => {
  const pay = readPay({ ...settings, period: "monthly", overtime: true, threshold: 4 });
  const weeks = readTotalsWeeks({ mode: "month", monthDay: 15 });
  const { period, week } = calculatePay(at("2025-02-15"), [row("2025-02-14", 5), row("2025-02-15", 1)],
    { pay, totalsWeeks: weeks });
  assert.equal(period.amount, 130);
  assert.equal(week.amount, 20);
});

test("submission comparisons catch deleted days, additions and changed overtime on an otherwise unchanged day", () => {
  const pay = readPay({ ...settings, overtime: true, threshold: 4 });
  const range = { from: "2025-01-13", to: "2025-01-19" };
  const old = historicalPay([row(range.from, 4), row("2025-01-14", 2)], range, pay, monday);
  const updated = historicalPay([row("2025-01-14", 2), row("2025-01-15", 1)], range, pay, monday);
  assert.deepEqual(changedDays(old.days, updated.days), [
    { day: "2025-01-13", ms: -4 * hour, otMs: 0 },
    { day: "2025-01-14", ms: 0, otMs: -2 * hour },
    { day: "2025-01-15", ms: hour, otMs: 0 },
  ]);
});

test("dated rates apply on local effective dates without changing earlier pay or overtime thresholds", () => {
  const pay = readPay({ ...settings, overtime: true, threshold: 4, period: "monthly", rateChanges: [
    { day: "2025-01-16", rate: 28 },
    { day: "2025-01-15", rate: 25 },
    { day: "2025-01-15", rate: -1 },
    { day: "2025-02-30", rate: 100 },
  ] });
  const rows = [row("2025-01-13", 4), row("2025-01-15", 3), row("2025-01-16", 2)];
  const report = calculatePay(at("2025-01-18"), rows, { pay });
  assert.deepEqual(report.days.map(({ rate, amount, otMs }) => [rate, amount, otMs]), [
    [20, 80, 0], [25, 112.5, 3 * hour], [28, 84, 2 * hour],
  ]);
  assert.equal(report.period.amount, 276.5);
  assert.equal(report.week.amount, 276.5);
  assert.equal(historicalPay(rows, report.period, settings, monday).period.amount, 180);
});
