import assert from "node:assert/strict";
import test from "node:test";
import { summarize } from "../extension/analytics.js";
import { activityCsv } from "../extension/activity-export.js";
import { makeBackup, readBackup } from "../extension/backup.js";
import { changePreferences, readPreferences, sessionCategory, sitePrivacyFor } from "../extension/preferences.js";
import { privacyConfirmations } from "../extension/privacy-confirmation.js";
import { planPrivacy, sessionKey, sessionReference } from "../extension/privacy-history.js";
import { readPrivacyConfirmation } from "../extension/privacy-options.js";
import { readEdit, visibleSessions } from "../extension/sessions.js";
import { sortTimeline } from "../extension/timeline-grouping.js";

const day = "2026-12-25";
const at = Date.parse(day + "T09:00:00");
const minute = 60_000;
const prefs = readPreferences({ categories: [{ site: "example.com", name: "Reading" }] });
const row = (id, from, to, overrides = {}) => ({
  id, day, start: at + from * minute, end: at + to * minute, site: "example.com",
  kind: "work", tabTitle: "Sensitive search", ...overrides,
});
const scope = { from: day, to: day };

function apply(raw, edits, plan) {
  const removed = new Set(plan.removed.map(sessionKey));
  const saved = new Map(edits.map(edit => [edit.id, edit]));
  for (const edit of plan.edits) saved.set(edit.id, edit);
  return { sessions: raw.filter(entry => !removed.has(sessionKey(entry))).concat(plan.added), edits: [...saved.values()] };
}

test("site rules inherit through subdomains and preserve existing title exclusions", () => {
  const legacy = readPreferences({ titlePrivacy: ["example.com"] });
  const next = changePreferences(legacy, { setSitePrivacy: { site: "private.example.com", mode: "category", category: "Personal research" } });
  assert.equal(sitePrivacyFor("www.example.com", next.sitePrivacy).mode, "titles");
  assert.deepEqual(sitePrivacyFor("private.example.com", next.sitePrivacy), {
    site: "private.example.com", mode: "category", category: "Personal research",
  });
  assert.equal(sitePrivacyFor("notexample.com", next.sitePrivacy), undefined);
  assert.equal(sessionCategory({ site: "example.com", hideCategory: true }, prefs.categories), "");
  assert.equal(changePreferences(next, { privacyConfirmation: { enabled: false } }).privacyConfirmation.enabled, true);
});

test("daily totals retain elapsed time and erase original titles and timestamps from backups", () => {
  const raw = [row("one", 0, 22), row("two", 44, 80), row("video", 85, 92, { site: "video.test" })];
  const plan = planPrivacy(raw, [], prefs, { ...scope, operation: "reduce", sites: "example.com",
    group: true, removeTitles: true, identity: "category" }, at);
  const { sessions, edits } = apply(raw, [], plan);
  assert.equal(sessions.length, 2);
  const reduced = sessions.find(entry => !entry.site);
  assert.deepEqual({ ...reduced, id: "summary" }, { id: "summary", day, site: "", category: "Reading", kind: "work", durationMs: 58 * minute });
  assert.equal(summarize(sessions).totals.work, 65 * minute);
  assert.equal(sortTimeline(sessions, "longest").at(-1), reduced);
  const backup = JSON.parse(JSON.stringify(makeBackup(sessions, edits, prefs.categories)));
  assert.equal(backup.version, 4);
  assert.deepEqual(backup.categories, []);
  assert.equal(readBackup(backup).sessions.at(-1).start, undefined);
  assert.equal(readBackup(backup).sessions.at(-1).tabTitle, undefined);
  const sync = makeBackup(sessions, edits, prefs.categories, [], { sync: true });
  assert.equal(sync.version, 3);
  assert.deepEqual(sync.untimed, [reduced]);
  assert.equal(readBackup(sync).sessions.at(-1).durationMs, 58 * minute);
  const csv = activityCsv([reduced], { ...scope, detail: "full" });
  assert.match(csv, /"session","2026-12-25","Active work","","","","","",3480/);
  assert.doesNotMatch(csv, /Sensitive search|example\.com/);
});

test("deleting or reducing a moved correction also removes the original visit", () => {
  const source = row("original", 0, 22);
  const correction = readEdit({ ...row("correction", 60, 82), site: "other.test", updatedAt: at,
    origin: { id: source.id, day, start: source.start, end: source.end } });
  const remaining = row("remaining", 100, 110, { site: "keep.test" });
  const raw = [source, remaining];
  const [visible] = visibleSessions(raw, [correction], day, day);
  const plan = planPrivacy(raw, [correction], prefs, { ...scope, operation: "delete", refs: [sessionReference(visible)] }, at + 1);
  const cleaned = apply(raw, [correction], plan);
  assert.deepEqual(cleaned.sessions, [remaining]);
  assert.deepEqual(cleaned.edits, [{ id: correction.id, updatedAt: at + 1, deleted: true }]);
});

test("cleanup keeps the original time hidden by an unrelated moved correction", () => {
  const raw = [row("original", 0, 60)];
  const correction = readEdit({ ...row("correction", 80, 100), updatedAt: at,
    origin: { id: "original", day, start: at + 20 * minute, end: at + 40 * minute } });
  const [firstPart] = visibleSessions(raw, [correction], day, day);
  const plan = planPrivacy(raw, [correction], prefs, { ...scope, operation: "delete", refs: [sessionReference(firstPart)] }, at + 1);
  const saved = apply(raw, [correction], plan);
  const visible = visibleSessions(saved.sessions, saved.edits, day, day);
  assert.equal(summarize(visible).totals.work, 40 * minute);
  assert.equal(saved.edits[0].origin.id, saved.sessions[0].id);
});

test("a batch category or domain filter cleans matching hidden source records", () => {
  const raw = [row("original", 0, 22)];
  const correction = readEdit({ ...row("correction", 0, 22), site: "other.test", tabTitle: undefined, updatedAt: at });
  const plan = planPrivacy(raw, [correction], prefs, { ...scope, operation: "reduce", sites: "example.com", removeTitles: true }, at);
  assert.equal(plan.preview.count, 0);
  const saved = apply(raw, [correction], plan);
  assert.deepEqual(saved.sessions, []);
  assert.deepEqual(saved.edits, [correction]);
});

test("a custom summary combines selected entries and preserves an unrelated visit", () => {
  const raw = [row("one", 0, 22), row("two", 23, 44), row("three", 45, 50)];
  const plan = planPrivacy(raw, [], prefs, { ...scope, operation: "combine", label: "Research",
    kind: "work", refs: raw.slice(0, 2).map(sessionReference) }, at);
  const saved = apply(raw, [], plan);
  assert.deepEqual(saved.sessions[0], raw[2]);
  assert.deepEqual({ ...saved.sessions[1], id: "summary" }, { id: "summary", day, kind: "work",
    site: "", label: "Research", durationMs: 43 * minute });
  const month = planPrivacy(raw, [], prefs, { ...scope, operation: "reduce", period: "month",
    identity: "none", group: true }, at);
  assert.equal(month.added[0].day, "2026-12-01");
  assert.equal(month.added[0].durationMs, 48 * minute);
  assert.equal(visibleSessions(month.added, [], day, day).length, 0);
  assert.equal(visibleSessions(month.added, [], "2026-12-01", "2026-12-31").length, 1);
});

test("all saved dates includes older sessions and combines only the matching category", () => {
  const earlierDay = "2026-11-20";
  const earlierStart = Date.parse(earlierDay + "T09:00:00");
  const raw = [row("later", 0, 22), row("earlier", 0, 0, { day: earlierDay, start: earlierStart, end: earlierStart + 45 * minute }),
    row("unrelated", 23, 30, { site: "other.test" })];
  const plan = planPrivacy(raw, [], prefs, { all: true, operation: "combine", category: "reading", label: "Reading time" }, at);
  assert.equal(plan.preview.from, earlierDay);
  assert.equal(plan.preview.to, day);
  assert.equal(plan.preview.count, 2);
  assert.equal(plan.added[0].day, earlierDay);
  assert.equal(plan.added[0].through, day);
  assert.equal(plan.added[0].durationMs, 67 * minute);
  assert.deepEqual(apply(raw, [], plan).sessions[0], raw[2]);
});

test("privacy confirmation requires the current letter code and two full timed holds by default", t => {
  let now = at;
  t.mock.method(Date, "now", () => now);
  const config = readPrivacyConfirmation();
  const confirmations = privacyConfirmations();
  const challenge = confirmations.begin(config, "cleanup", { history: true });
  const { id, code } = challenge;
  assert.match(code, /^[A-Z]{12}$/);
  assert.throws(() => confirmations.consume(id, config, "cleanup"), /Complete/);
  assert.throws(() => confirmations.respond({ id, action: "code", code: "wrong" }, config), /letters/);
  confirmations.respond({ id, action: "code", code: code.toLowerCase() }, config);
  confirmations.respond({ id, action: "start", step: 0 }, config);
  now += 4999;
  assert.throws(() => confirmations.respond({ id, action: "finish", step: 0 }, config), /full time/);
  now++;
  assert.deepEqual(confirmations.respond({ id, action: "finish", step: 0 }, config), { step: 1, ready: false });
  confirmations.respond({ id, action: "start", step: 1 }, config);
  confirmations.respond({ id, action: "cancel", step: 1 }, config);
  now += 5000;
  assert.throws(() => confirmations.respond({ id, action: "finish", step: 1 }, config), /full time/);
  confirmations.respond({ id, action: "start", step: 1 }, config);
  now += 5000;
  assert.equal(confirmations.respond({ id, action: "finish", step: 1 }, config).ready, true);
  assert.deepEqual(confirmations.consume(id, config, "cleanup"), { history: true });
  assert.throws(() => confirmations.consume(id, config, "cleanup"), /expired/);
});
