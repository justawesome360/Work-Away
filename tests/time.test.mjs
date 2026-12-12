import test from "node:test";
import assert from "node:assert/strict";
import { advance, localDay } from "../extension/tracking.js";
import { offlineEntries, offlineReminderDue, resetOfflineReminder, startOfflineClock } from "../extension/offline-clock.js";
import { visibleSessions } from "../extension/sessions.js";
import { summarize } from "../extension/analytics.js";
import { readTotalsWeeks, shiftDate, totalsWeek } from "../extension/totals-weeks.js";
import { workProgress, finishEstimate } from "../extension/work-goals.js";
import { changePreferences, readPreferences } from "../extension/preferences.js";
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

function tracker(sample, browser = "browser") {
  const saved = new Map();
  let state;
  function observe(status, when, extra = {}, browserId = browser) {
    const result = advance(state, { ...sample, status, at: when, ...extra }, browserId);
    for (const row of result.changes) {
      const key = `${row.day}/${row.id}`;
      if (row.end > row.start) saved.set(key, row);
      else saved.delete(key);
    }
    state = result.state;
    return result;
  }
  return { observe, rows: () => [...saved.values()], state: () => state };
}

function idleScenario(milliseconds, limits = {}) {
  const sample = { site, tabTitle: "Documentation", labels: { project: "Work" },
    idleGraceMinutes: 1, pauseMinutes: 5, idleMaxMinutes: 15, ...limits };
  const current = tracker(sample);
  const gapStart = at + 5 * minute;
  current.observe("tracking", at);
  current.observe("tracking", gapStart);
  current.observe("idle", gapStart + 15_000, { quietSince: gapStart });
  if (milliseconds > 15_000) {
    current.observe("idle", gapStart + Math.min(milliseconds - 1, 6 * minute));
  }
  const pending = current.rows();
  current.observe("tracking", gapStart + milliseconds);
  return { ...current, pending, gapStart, end: gapStart + milliseconds };
}

function gapTotals(rows, start, end) {
  const totals = { work: 0, pause: 0, idle: 0 };
  for (const row of rows) {
    const overlap = Math.max(0, Math.min(row.end, end) - Math.max(row.start, start));
    totals[row.kind ?? "work"] += overlap;
  }
  return totals;
}

test("whole idle gaps use one category at the user's 1, 5 and 15 minute limits", () => {
  const cases = [
    [52_000, "work"], [112_000, "pause"], [352_000, "idle"], [952_000, null],
    [59_999, "work"], [60_000, "pause"], [299_999, "pause"], [300_000, "idle"],
    [899_999, "idle"], [900_000, "idle"], [900_001, null],
  ];
  for (const [length, kind] of cases) {
    const result = idleScenario(length);
    assert.deepEqual(gapTotals(result.pending, result.gapStart, result.end), { work: 0, pause: 0, idle: 0 },
      `open gap ${length}`);
    const expected = { work: 0, pause: 0, idle: 0 };
    if (kind) expected[kind] = length;
    assert.deepEqual(gapTotals(result.rows(), result.gapStart, result.end), expected, `closed gap ${length}`);
    assert.equal(gapTotals(result.rows(), at, result.gapStart).work, 5 * minute, "prior work remains intact");
  }
});

test("zero disables individual idle categories and zero long limit leaves idle unlimited", () => {
  for (const [limits, length, expected] of [
    [{ idleGraceMinutes: 0, pauseMinutes: 5 }, 52_000, "pause"],
    [{ idleGraceMinutes: 1, pauseMinutes: 0 }, 112_000, "idle"],
    [{ idleGraceMinutes: 0, pauseMinutes: 0, idleMaxMinutes: 0 }, 20 * minute, "idle"],
    [{ idleGraceMinutes: 1, pauseMinutes: 5, idleMaxMinutes: 0 }, 20 * minute, "idle"],
    [{ idleGraceMinutes: 1, pauseMinutes: 1 }, 60_000, "idle"],
    [{ idleGraceMinutes: 1, pauseMinutes: 5, idleMaxMinutes: 5 }, 5 * minute, "idle"],
    [{ idleGraceMinutes: 1, pauseMinutes: 5, idleMaxMinutes: 5 }, 5 * minute + 1, null],
  ]) {
    const result = idleScenario(length, limits);
    const totals = { work: 0, pause: 0, idle: 0 };
    if (expected) totals[expected] = length;
    assert.deepEqual(gapTotals(result.rows(), result.gapStart, result.end), totals, JSON.stringify(limits));
  }
});

test("named breaks use the full gap duration", () => {
  const result = idleScenario(352_000, { breakTiers: [{ minutes: 5, name: "Meeting" }] });
  const idle = result.rows().find(row => row.kind === "idle");
  assert.equal(idle.breakType, "Meeting");
  assert.equal(idle.end - idle.start, 352_000);
});

test("the whole gap changes classification at a two-minute short idle limit", () => {
  for (const [length, expected] of [[119_999, "pause"], [120_000, "idle"], [300_000, "idle"]]) {
    const result = idleScenario(length, { idleGraceMinutes: 0, pauseMinutes: 2 });
    const totals = { work: 0, pause: 0, idle: 0 };
    totals[expected] = length;
    assert.deepEqual(gapTotals(result.rows(), result.gapStart, result.end), totals);
  }
});

test("active idle restores tab changes and labels backdated across an idle detection", () => {
  const sample = { site, idleGraceMinutes: 1, pauseMinutes: 5, idleMaxMinutes: 15 };
  const current = tracker(sample);
  const start = at + 5 * minute;
  current.observe("tracking", at, { tabTitle: "Original", labels: { project: "First" } });
  current.observe("tracking", start + 10_000, { tabTitle: "New title", labels: { project: "Second" } });
  current.observe("idle", start + 15_000, { quietSince: start });
  assert.equal(gapTotals(current.rows(), start, start + 52_000).work, 0);
  current.observe("tracking", start + 52_000, { tabTitle: "New title", labels: { project: "Second" } });
  const rows = current.rows().sort((a, b) => a.start - b.start);
  assert.deepEqual(rows.map(({ tabTitle, project }) => [tabTitle, project]), [["Original", "First"], ["New title", "Second"]]);
  assert.equal(rows[0].end, start + 10_000);
  assert.equal(rows[1].end, start + 52_000);
  assert.equal(gapTotals(rows, start, start + 52_000).work, 52_000);
});

test("an open gap keeps its limits across a worker restart or settings change", () => {
  const sample = { site, idleGraceMinutes: 1, pauseMinutes: 5, idleMaxMinutes: 15 };
  const work = advance(null, { ...sample, status: "tracking", at }, "browser");
  const start = at + minute;
  const gap = advance(work.state, { ...sample, status: "idle", at: start + 15_000, quietSince: start }, "browser");
  const restored = structuredClone(gap.state);
  const back = advance(restored, { ...sample, pauseMinutes: 2, status: "tracking", at: start + 150_000 }, "browser");
  assert.deepEqual(gapTotals(back.changes, start, start + 150_000), { work: 0, pause: 150_000, idle: 0 });
});

test("a browser restart finalizes an open gap at its last observed time", () => {
  const sample = { site, idleGraceMinutes: 1, pauseMinutes: 5, idleMaxMinutes: 15 };
  const current = tracker(sample);
  const start = at + minute;
  current.observe("tracking", at);
  current.observe("idle", start + 15_000, { quietSince: start });
  current.observe("idle", start + 112_000);
  current.observe("tracking", start + 30 * minute, {}, "restarted-browser");
  assert.deepEqual(gapTotals(current.rows(), start, start + 112_000), { work: 0, pause: 112_000, idle: 0 });
  assert.deepEqual(gapTotals(current.rows(), start + 112_000, start + 30 * minute), { work: 0, pause: 0, idle: 0 });
});

test("active idle and long idle are split by date without splitting their classification", () => {
  const midnight = Date.parse(`${day}T00:00:00`);
  for (const [length, kind] of [[52_000, "work"], [352_000, "idle"]]) {
    const current = tracker({ site, tabTitle: "Night shift", idleGraceMinutes: 1, pauseMinutes: 5, idleMaxMinutes: 15 });
    const start = midnight - 30_000;
    current.observe("tracking", start - 5 * minute);
    current.observe("tracking", start);
    current.observe("idle", start + 15_000, { quietSince: start });
    current.observe("tracking", start + length);
    const rows = current.rows();
    const totals = { work: 0, pause: 0, idle: 0 };
    totals[kind] = length;
    assert.deepEqual(gapTotals(rows, start, start + length), totals);
    assert.ok(rows.some(row => row.day === day && row.kind === kind));
  }
});

test("saved limits are total gap lengths and validation preserves old values", () => {
  const saved = readPreferences({ idleGraceMinutes: 1, idleMinutes: 5, idleMaxMinutes: 5 });
  assert.equal(saved.idleMaxMinutes, 5);
  assert.equal(changePreferences(saved, { idleGraceMinutes: 1, idleMinutes: 5, idleMaxMinutes: 15 }).idleMaxMinutes, 15);
  assert.throws(() => changePreferences(saved, { idleGraceMinutes: 6, idleMinutes: 5, idleMaxMinutes: 15 }), /Active idle maximum/);
  assert.throws(() => changePreferences(saved, { idleGraceMinutes: 1, idleMinutes: 5, idleMaxMinutes: 4 }), /Long idle maximum/);
  assert.equal(changePreferences(saved, { idleGraceMinutes: 1, idleMinutes: 0, idleMaxMinutes: 15 }).idleMinutes, 0);
  const old = readPreferences({ idleGraceMinutes: 10, idleMinutes: 5, idleMaxMinutes: 20 });
  assert.equal(old.idleGraceMinutes, 10);
  assert.equal(old.idleMinutes, 5);
  assert.equal(changePreferences(old, { paused: true }).idleGraceMinutes, 10);
});

test("a gap exceeding the maximum with grace off is skipped in full", () => {
  const sample = { site, pauseMinutes: 5, idleMaxMinutes: 37 };
  const work = advance(null, { ...sample, at, status: "tracking" }, "browser");
  const gap = advance(work.state, { ...sample, status: "unfocused", at: at + minute }, "browser");
  const back = advance(gap.state, { ...sample, status: "tracking", at: at + 38 * minute + 1 }, "browser");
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
