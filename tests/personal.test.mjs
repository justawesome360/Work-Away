import test from "node:test";
import assert from "node:assert/strict";
import { activityCsv } from "../extension/activity-export.js";
import { activityBuckets, summarize, workByCategory } from "../extension/analytics.js";
import { makeBackup, readBackup } from "../extension/backup.js";
import { labelsFor, minutes } from "../extension/organize.js";
import { changePreferences, readPreferences } from "../extension/preferences.js";
import { scopedGoalProgress } from "../extension/scoped-goals.js";
import { readEdit, visibleSessions } from "../extension/sessions.js";
import { filterSessions, timelineTotals } from "../extension/timeline-filter.js";
import { combineTimelineSessions } from "../extension/timeline-grouping.js";
import { advance, localDay } from "../extension/tracking.js";
import { workProgress } from "../extension/work-goals.js";

const site = "video.example";
const at = Date.parse("2026-12-09T10:00:00");
const day = localDay(at);
const work = { id: "work", day, site, kind: "work", start: at, end: at + minutes };
const personal = { ...work, id: "fun", start: work.end, end: at + 4 * minutes, personal: true };

test("purpose rules support work exceptions on a personal site and coexist with other labels", () => {
  const { rules } = changePreferences(readPreferences(), { rules: [
    { site, category: "Video" },
    { site, title: "Tutorial", purpose: "work" },
    { site, purpose: "personal" },
    { site, tags: ["screen"] },
  ] });
  const common = { category: "Video", tags: ["screen"] };
  assert.deepEqual(labelsFor({ site, tabTitle: "Code tutorial" }, rules), common);
  assert.deepEqual(labelsFor({ site: "www." + site }, rules), { ...common, personal: true });
  assert.deepEqual(labelsFor({ site: "elsewhere.example" }, rules), {});
  assert.deepEqual(readPreferences({ rules }).rules, rules);
});

test("personal idle stays separate across midnight, worker restarts and a late title change", () => {
  const midnight = Date.parse(day + "T00:00:00");
  const start = midnight - 30_000;
  const track = (previous, status, when, extra = {}) => advance(previous,
    { site, status, at: when, pauseMinutes: 5, idleGraceMinutes: 1, ...extra }, "browser");
  const visit = track(null, "tracking", start - minutes, { labels: { personal: true } });
  const changed = track(visit.state, "tracking", start + 5_000, { tabTitle: "Autoplay" });
  const gap = track(changed.state, "idle", start + 15_000, { quietSince: start });
  assert.ok(gap.state.quiet.personal);
  for (const [length, kind] of [[2, "pause"], [6, "idle"]]) {
    const { changes, state } = track(structuredClone(gap.state), "tracking", start + length * minutes);
    assert.equal(changes.length, 2);
    assert.ok(changes.every(row => row.personal && row.kind === kind));
    assert.equal(timelineTotals(changes).personalIdle, length * minutes);
    assert.equal(summarize(changes).totals[kind], 0);
    assert.ok(!state.visit.personal);
  }
});

test("a personal correction replaces work, survives a history round trip and can be undone", () => {
  const edit = readEdit({ ...work, personal: true, origin: work, id: "edit", updatedAt: at + 5 * minutes });
  const backup = readBackup(makeBackup([work, personal], [edit], []));
  const rows = visibleSessions(backup.sessions, backup.edits, day, day);
  assert.equal(timelineTotals(rows).personal, 4 * minutes);
  assert.equal(timelineTotals(rows).work, 0);
  const undone = visibleSessions(backup.sessions, [{ ...edit, deleted: true }], day, day);
  assert.equal(timelineTotals(undone).work, minutes);
  assert.equal(timelineTotals(undone).personal, 3 * minutes);
  assert.ok(!readEdit({ ...edit, personal: false }).personal);
});

test("an active work session on another device wins over simultaneous personal browsing", () => {
  const sessions = visibleSessions([personal, { ...work, site: "", end: personal.end }], [], day, day);
  assert.equal(timelineTotals(sessions).work, 4 * minutes);
  assert.equal(timelineTotals(sessions).personal, 0);
});

test("Timeline separates mixed-purpose visits while charts, goals and timesheets count only work", () => {
  const pause = { ...personal, id: "away", kind: "pause", start: personal.end, end: personal.end + minutes };
  const rows = [work, personal, pause];
  const prefs = readPreferences({ goalShortIdle: true, scopedGoals: [{ scope: "site", name: site, minutes: 2 }] });
  const filters = { phase: "all", search: "video" };
  assert.deepEqual(filterSessions(rows, prefs, { ...filters, purpose: "personal" }), [personal, pause]);
  assert.deepEqual(filterSessions(rows, prefs, { ...filters, purpose: "work" }), [work]);
  assert.deepEqual(filterSessions(rows, prefs, { ...filters, chart: { matches: () => true } }), [work]);
  assert.equal(combineTimelineSessions(rows, false).length, 3);
  assert.equal(summarize(rows).sites[0].elapsed, minutes);
  assert.equal(workByCategory(rows, [])[0].elapsed, minutes);
  assert.deepEqual(activityBuckets(rows, day, day)[10], { hour: 10, work: minutes, pause: 0, idle: 0 });
  assert.deepEqual(workProgress(at, rows, prefs), { daily: minutes, weekly: minutes });
  assert.equal(scopedGoalProgress(at, rows, prefs)[0].elapsed, minutes);
  const options = { from: day, to: day, detail: "full" };
  assert.equal(activityCsv(rows, options), activityCsv([work], options));
});
