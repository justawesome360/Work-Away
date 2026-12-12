import test from "node:test";
import assert from "node:assert/strict";
import { advance, localDay } from "../extension/tracking.js";
import { offlineEntries, offlineReminderDue, resetOfflineReminder, startOfflineClock } from "../extension/offline-clock.js";
import { visibleSessions } from "../extension/sessions.js";
import { summarize } from "../extension/analytics.js";
import { readTotalsWeeks, shiftDate, totalsWeek } from "../extension/totals-weeks.js";
import { workProgress, finishEstimate } from "../extension/work-goals.js";
import { readPreferences } from "../extension/preferences.js";
import { scopedGoalProgress } from "../extension/scoped-goals.js";
import { activityCsv } from "../extension/activity-export.js";
import { filterSessions } from "../extension/timeline-filter.js";

const minute = 60_000;
const at = Date.parse("2026-12-11T15:00:00");
const day = localDay(at);
const site = "app.example.com";
const row = (kind, minutes, offset = 0) => ({
  id: kind, day, site, kind, start: at + offset * minute, end: at + (offset + minutes) * minute,
});
const sessions = [row("work", 90), row("pause", 15, 90), row("idle", 30, 105)];

test("an idle observation backdates the gap, counts grace once and caps long idle", () => {
  const sample = { site, pauseMinutes: 5, idleGraceMinutes: 2, idleMaxMinutes: 37 };
  const work = advance(null, { ...sample, at, status: "tracking" }, "browser");
  const start = at + 5 * minute;
  const gap = advance(work.state, { ...sample, status: "idle", at: start + 15_000, quietSince: start }, "browser");
  const back = advance(gap.state, { ...sample, status: "tracking", at: start + 157 * minute }, "browser");
  assert.deepEqual(summarize(back.changes).totals, { work: 7 * minute, pause: 5 * minute, idle: 30 * minute });
});

test("a gap reaching the maximum with grace off is skipped in full", () => {
  const sample = { site, pauseMinutes: 5, idleMaxMinutes: 37 };
  const work = advance(null, { ...sample, at, status: "tracking" }, "browser");
  const gap = advance(work.state, { ...sample, status: "unfocused", at: at + minute }, "browser");
  const back = advance(gap.state, { ...sample, status: "tracking", at: at + 38 * minute }, "browser");
  assert.deepEqual(back.changes, []);
});

test("overnight sessions split at local midnight", () => {
  const midnight = Date.parse(day + "T00:00:00");
  const start = advance(null, { at: midnight - minute, status: "tracking", site }, "browser");
  const result = advance(start.state, { at: midnight + minute, status: "tracking", site }, "browser");
  assert.deepEqual(result.changes.map(r => [r.day, r.end - r.start]), [["2026-12-10", minute], [day, minute]]);
});

test("offline reminder renewal preserves clock-in and existing edits take precedence", () => {
  const clock = startOfflineClock({ reminderMinutes: 10 }, at);
  assert.equal(offlineReminderDue(clock, at + 10 * minute), true);
  const renewed = resetOfflineReminder(clock, at + 12 * minute);
  assert.equal(renewed.start, at);
  assert.equal(renewed.reminderAt, at + 22 * minute);
  const edit = row("pause", 15, 30);
  const entries = offlineEntries(renewed, at + 60 * minute, [edit]);
  const rows = visibleSessions([row("idle", 60)], [edit, ...entries], day, day);
  assert.deepEqual(summarize(rows).totals, { work: 45 * minute, pause: 15 * minute, idle: 0 });
});

test("work goals exclude earlier weeks, future days and long idle", () => {
  const rows = [...sessions, ...["2026-12-06", "2026-12-07", "2026-12-12"].map(day => ({ ...row("work", 10), day }))];
  assert.deepEqual(workProgress(at, rows, readPreferences()), { daily: 90 * minute, weekly: 100 * minute });
  assert.deepEqual(workProgress(at, rows, readPreferences({ goalShortIdle: true })),
    { daily: 105 * minute, weekly: 115 * minute });
});

test("daily and weekly site reminders are independent even on Monday", () => {
  const monday = "2026-12-07";
  const scopedGoals = ["day", "week"].map(period => ({ scope: "site", name: "example.com", period, minutes: 100 }));
  const data = scopedGoalProgress(Date.parse(monday + "T20:00:00"), sessions.map(s => ({ ...s, day: monday })),
    { scopedGoals, goalShortIdle: true });
  assert.notEqual(data[0].key, data[1].key);
  assert.deepEqual(data.map(g => g.elapsed), [90 * minute, 90 * minute]);
});

test("daily estimates respect split shifts, paused tracking, offline work and midnight", () => {
  const schedule = { windows: [
    { day: 5, start: "09:00", end: "15:30" },
    { day: 5, start: "16:00", end: "17:00" },
  ] };
  const status = { observedAt: at, preferences: { schedule } };
  assert.equal(finishEstimate(30 * minute, status), at + 30 * minute);
  assert.equal(finishEstimate(31 * minute, status), null);
  assert.equal(finishEstimate(0, status), null);
  assert.equal(finishEstimate(minute, { ...status, preferences: { paused: true } }), null);
  assert.equal(finishEstimate(minute, { ...status, status: "break" }), null);
  assert.equal(finishEstimate(minute, { ...status, offlineClock: {} }), null);
  assert.equal(finishEstimate(9 * 60 * minute, { ...status, preferences: {} }), null);
});

test("week ranges support all seven starts and year boundaries", () => {
  for (let weekday = 0; weekday < 7; weekday++) {
    const span = totalsWeek("2027-01-01", readTotalsWeeks({ weekday }));
    assert.equal(new Date(span.from).getUTCDay(), weekday);
    assert.ok(span.from <= "2027-01-01" && span.to >= "2027-01-01");
    assert.equal(shiftDate(span.from, 6), span.to);
  }
});

test("monthly anchors handle leap days and a shortened final week", () => {
  const weeks = readTotalsWeeks({ mode: "month", monthDay: 31 });
  assert.deepEqual(totalsWeek("2024-02-28", weeks), { from: "2024-02-28", to: "2024-02-28" });
  assert.deepEqual(totalsWeek("2024-02-29", weeks), { from: "2024-02-29", to: "2024-03-06" });
  assert.deepEqual(totalsWeek("2025-02-28", weeks), { from: "2025-02-28", to: "2025-03-06" });
});

const searchRow = { ...sessions[0], tabTitle: "Bluebird plan", project: "Studio", app: "Editor",
  label: "Workshop", note: "Review", tags: ["Brief"], category: "Design" };
function matches(search, filters = {}, showTabTitles = true) {
  return filterSessions([searchRow], { showTabTitles }, { search, phase: "all", ...filters });
}

test("search respects title visibility and searches work metadata", () => {
  assert.equal(matches("  BLUEBird ").length, 1);
  assert.equal(matches("bluebird", {}, false).length, 0);
  for (const term of ["app.example", "studio", "editor", "workshop", "review", "brief", "design"]) {
    assert.equal(matches(term, {}, false).length, 1, term);
  }
});

test("exact site and combined filters restrict matching sessions", () => {
  assert.equal(matches("example.com", { site: "example.com" }).length, 0);
  assert.equal(matches(site, { site, phase: "work", project: "studio", tag: "brief", category: "category/design" }).length, 1);
  assert.equal(matches("", { chart: { matches: () => false } }).length, 0);
  assert.equal(matches("", { phase: "idle" }).length, 0);
});

test("spreadsheet export includes short idle in total and protects formula-like titles", () => {
  const range = { from: day, to: day };
  const simple = activityCsv(sessions, { ...range, detail: "simple" });
  assert.equal(simple.split("\r\n")[1], '"2026-12-11",1.5,0.25,0.5,1.75');
  const full = activityCsv([{ ...sessions[0], tabTitle: '=1+"test"' }], { ...range, detail: "full" });
  assert.ok(full.includes(`"'=1+""test"""`));
});
