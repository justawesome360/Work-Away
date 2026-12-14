import test from "node:test";
import assert from "node:assert/strict";
import { atLocalTime, trackingWindow } from "../extension/schedule.js";
import { finishEstimate, workProgress, weeklyForecast } from "../extension/work-goals.js";
import { scopedGoalProgress } from "../extension/scoped-goals.js";

const minute = 60_000;
const thursday = "2026-12-10";
const friday = "2026-12-11";
const format = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const schedule = { windows: [
  { day: 4, start: "09:00", end: "17:00" },
  { day: 5, start: "09:00", end: "12:00" },
  { day: 5, start: "11:00", end: "12:00" },
  { day: 5, start: "13:00", end: "18:00" },
] };
const forecast = (minutesLeft, preferences = {}, data = {}) => weeklyForecast({
  observedAt: atLocalTime(thursday, "15:00"),
  preferences: { schedule, weeklyGoal: 2400, ...preferences },
  goals: { weekly: (2400 - minutesLeft) * minute },
  ...data,
});

test("weekly forecast consumes only available hours, skipping overlaps and lunch", () => {
  assert.equal(forecast(300), `Finish ${format.format(atLocalTime(friday, "12:00"))} · 5h to spare`);
  assert.equal(forecast(435), `Finish ${format.format(atLocalTime(friday, "15:15"))} · 2h 45m to spare`);
  assert.equal(forecast(600), `Finish ${format.format(atLocalTime(friday, "18:00"))}`);
  assert.match(forecast(660), /30m extra per day · 2 workdays/);
  assert.match(forecast(660.01), /31m extra per day/);
});

test("a scheduled resume drops time from today's capacity and respects a one-hour override", () => {
  const pausedUntil = atLocalTime(thursday, "16:00");
  assert.match(forecast(600, { paused: true, pausedUntil }), /30m extra per day/);
  assert.match(forecast(60, { paused: true }), /Resume/);
  const overrideUntil = atLocalTime(thursday, "18:00");
  assert.equal(forecast(150, { overrideUntil }),
    `Finish ${format.format(atLocalTime(thursday, "17:30"))} · 8h 30m to spare`);
  assert.deepEqual(trackingWindow(atLocalTime(thursday, "15:00"), schedule, overrideUntil),
    { open: true, until: overrideUntil, nextStart: atLocalTime(friday, "09:00") });
});

test("weekly estimate covers overnight shifts and never borrows hours after the reset", () => {
  const night = { days: [4, 5], start: "22:00", end: "02:00" };
  const data = { observedAt: atLocalTime(friday, "01:00") };
  assert.equal(forecast(150, { schedule: night }, data),
    `Finish ${format.format(atLocalTime(friday, "23:30"))} · 2h 30m to spare`);
  assert.match(forecast(210, { schedule: night, totalsWeeks: { weekday: 6 } }, data),
    /30m beyond scheduled hours/);
  const totalsWeeks = { mode: "month", monthDay: 11 };
  assert.match(forecast(180, { schedule: night, totalsWeeks }), /1h beyond scheduled hours/);
  assert.match(forecast(20, { totalsWeeks }, { observedAt: atLocalTime(thursday, "23:50") }),
    /Only 10m before reset/);
});

test("unscheduled estimates show an average pace, pending sessions wait for a final duration", () => {
  const saturday = weekday.format(atLocalTime("2026-12-12", "15:00"));
  assert.equal(forecast(360, { schedule: null, totalsWeeks: { weekday: 0 } }),
    `2h/day on average through ${saturday}`);
  assert.match(forecast(30, {}, { observedAt: atLocalTime(friday, "18:30") }), /No more shifts/);
  assert.match(forecast(30, {}, { status: "break" }), /after this break/);
  assert.match(forecast(30, {}, { personal: true }), /after personal time/);
  assert.equal(finishEstimate(minute, { preferences: {}, personal: true }), null);
  assert.match(forecast(30, {}, { offlineClock: {} }), /Clock out/);
  assert.equal(forecast(0), "Weekly goal reached");
  assert.equal(forecast(30, { weeklyGoal: 0 }), "");
});

test("all goals use the same custom week, ignore personal entries, and only work goals count paid breaks", () => {
  const at = atLocalTime(friday, "10:30");
  const site = "calendar.example.com";
  const rows = [
    { day: "2026-12-08", kind: "work" }, { day: thursday, kind: "work" },
    { day: friday, kind: "work" }, { day: friday, kind: "pause" },
    { day: friday, kind: "work", personal: true }, { day: friday, kind: "pause", personal: true },
  ].map(row => ({ ...row, site, start: 0, end: minute }));
  const scopedGoals = [{ scope: "site", name: site, minutes: 2, period: "week" }];
  for (const [totalsWeeks, first, count] of [
    [{ weekday: 4 }, thursday, 2],
    [{ mode: "month", monthDay: 11 }, friday, 1],
  ]) {
    const preferences = { totalsWeeks, scopedGoals, goalShortIdle: true };
    assert.deepEqual(workProgress(at, rows, preferences), { daily: 2 * minute, weekly: (count + 1) * minute });
    const [siteGoal] = scopedGoalProgress(at, rows, preferences);
    assert.equal(siteGoal.elapsed, count * minute);
    assert.equal(siteGoal.key.split("/")[0], first);
    assert.equal(siteGoal.reached, count === 2);
  }
});
