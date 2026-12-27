import { daysInRange, elapsedOf, isDay, localDay, monthEnd, phaseOf } from "./tracking.js";
import { readTotalsWeeks, shiftDate, totalsWeek } from "./totals-weeks.js";

const hour = 3_600_000;
const periods = ["weekly", "biweekly", "semimonthly", "monthly", "custom"];
const currencies = new Set(Intl.supportedValuesOf("currency"));
const within = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
export const MAX_DATED_RATES = 100;

function readRateChanges(value) {
  const changes = new Map();
  if (Array.isArray(value)) {
    for (const entry of value.slice(0, MAX_DATED_RATES)) {
      if (isDay(entry?.day) && entry.day >= "0001-01-01" && within(entry.rate, 0.0001, 1_000_000_000)) {
        changes.set(entry.day, { day: entry.day, rate: entry.rate });
      }
    }
  }
  return [...changes.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export function readPay(value) {
  const rate = within(value?.rate, 0, 1_000_000_000) ? value.rate : 0;
  return {
    enabled: value?.enabled === true && rate > 0,
    rate,
    rateChanges: readRateChanges(value?.rateChanges),
    currency: currencies.has(value?.currency) ? value.currency : "USD",
    shortIdle: value?.shortIdle !== false,
    overtime: value?.overtime === true,
    threshold: within(value?.threshold, 0.01, 168) ? value.threshold : 40,
    multiplier: within(value?.multiplier, 1, 10) ? value.multiplier : 1.5,
    period: periods.includes(value?.period) ? value.period : "weekly",
    anchor: isDay(value?.anchor) ? value.anchor : "2024-01-01",
    length: Number.isInteger(value?.length) && within(value.length, 1, 366) ? value.length : 14,
  };
}

export function payPeriod(day, pay, weeks) {
  const first = day.slice(0, 8) + "01";
  if (pay.period === "weekly") return totalsWeek(day, weeks);
  if (pay.period === "monthly") return { from: first, to: monthEnd(day) };
  if (pay.period === "semimonthly") {
    const mid = day.slice(0, 8) + "15";
    return day <= mid ? { from: first, to: mid } : { from: shiftDate(mid, 1), to: monthEnd(day) };
  }
  // Calendar days, including periods before the anchor and clocks changing for DST.
  const length = pay.period === "biweekly" ? 14 : pay.length;
  const elapsed = daysInRange(pay.anchor, day) - 1;
  const from = shiftDate(pay.anchor, Math.floor(elapsed / length) * length);
  return { from, to: shiftDate(from, length - 1) };
}

// Include earlier days that can affect the first week's overtime. Those hours
// are counted toward the threshold, never toward the new period's earnings.
export function payRange(at, pay, weekSettings) {
  const to = localDay(at);
  if (!pay?.enabled) return { from: to, to };
  const weeks = readTotalsWeeks(weekSettings);
  const { from } = payPeriod(to, pay, weeks);
  const week = totalsWeek(to, weeks);
  return { from: pay.overtime ? totalsWeek(from, weeks).from : from < week.from ? from : week.from, to };
}

export function hourlyRateFor(pay, day) {
  return pay.rateChanges?.findLast(change => change.day <= day)?.rate ?? pay.rate;
}

function paidDays(rows, pay, weeks, through) {
  const paid = new Map();
  for (const row of rows) {
    const phase = phaseOf(row);
    if (row.personal || row.through || row.day > through || (phase !== "work" && !(phase === "pause" && pay.shortIdle))) continue;
    paid.set(row.day, (paid.get(row.day) || 0) + elapsedOf(row));
  }
  const days = [];
  const threshold = pay.overtime ? Math.round(pay.threshold * hour) : Infinity;
  let week, elapsed = 0;
  for (const day of [...paid.keys()].sort()) {
    if (!week || day > week.to) {
      week = totalsWeek(day, weeks);
      elapsed = 0;
    }
    const ms = paid.get(day);
    const otMs = Math.min(ms, Math.max(0, elapsed + ms - threshold));
    elapsed += ms;
    const rate = hourlyRateFor(pay, day);
    const amount = (ms + otMs * (pay.multiplier - 1)) * rate / hour;
    days.push({ day, ms, otMs, rate, amount });
  }
  return days;
}

function summarize(days, range) {
  let ms = 0, otMs = 0, amount = 0;
  for (const day of days) {
    if (day.day < range.from || day.day > range.to) continue;
    ms += day.ms;
    otMs += day.otMs;
    amount += day.amount;
  }
  return { ...range, ms, otMs, amount };
}

function timesheet(days, range) {
  return {
    period: summarize(days, range),
    days: days.filter(day => day.day >= range.from && day.day <= range.to),
  };
}

export function historicalPay(rows, range, pay, weeks) {
  return timesheet(paidDays(rows, readPay(pay), weeks, range.to), range);
}

export function calculatePay(at, rows, preferences) {
  const pay = readPay(preferences.pay);
  if (!pay.enabled) return { enabled: false, todayFormatted: "" };
  const weeks = readTotalsWeeks(preferences.totalsWeeks);
  const day = localDay(at);
  const days = paidDays(rows, pay, weeks, day);
  const today = summarize(days, { from: day, to: day });
  const money = new Intl.NumberFormat(undefined, { style: "currency", currency: pay.currency });
  return {
    enabled: true, todayFormatted: money.format(today.amount), today,
    week: summarize(days, totalsWeek(day, weeks)),
    ...timesheet(days, payPeriod(day, pay, weeks)),
  };
}

export function changedDays(saved, current) {
  const result = new Map();
  for (const { day, ms, otMs } of saved) result.set(day, { day, ms: -ms, otMs: 0 - otMs });
  for (const { day, ms, otMs } of current) {
    const old = result.get(day);
    result.set(day, { day, ms: ms + (old?.ms || 0), otMs: otMs + (old?.otMs || 0) });
  }
  return [...result.values()].filter(row => row.ms || row.otMs).sort((a, b) => a.day.localeCompare(b.day));
}
