import assert from "node:assert/strict";
import test from "node:test";
import {
  checkCode, createCode, defaultOptions, matchesRule, MINUTE, permissionsFor, readCodeLength, readLock, readOptions,
  readRule, readTargets, readTestUrl, restoreCodeOptions, scheduleAt, webUrl,
} from "../extension/blocking/rules.js";
import { codeChangeGate, mayConfirmCodeLength, waitUntil } from "../extension/blocking/code-length.js";
import { CHIME_INTERVAL, chimeNames, completionChime, currentChime, defaultChime, readChime } from "../extension/blocking/alert-options.js";
import { makeBlockingBackup, readBlockingBackup } from "../extension/blocking/backup.js";
import { chimeNotice, planNotice } from "../extension/blocking/notices.js";
import { sendPage } from "../extension/blocking/service.js";
import { emergencyUnlocked, individualUnlock, nextUnlockEvent, unlockDeadline } from "../extension/blocking/unlock.js";
import {
  advanceBlocking, blockingStatuses, blocksFor, createState, launchSignal, locksFor, nextBlockingEvent,
  pausedCycle, ruleStatus,
} from "../extension/blocking/engine.js";

const start = Date.parse("2026-12-18T10:00:00");
const allowed = state => new Set(state.rules.map(rule => rule.id));
const withRules = (...rules) => ({ ...createState(), rules });

function rule(overrides = {}) {
  return readRule({
    name: "Social", targets: "example.com\nhttps://videos.test/feed?q=1#top", enabled: true,
    trigger: { kind: "time", minutes: 1 }, blockMinutes: 15,
    onActive: "default", editLock: { mode: "none" }, ...overrides,
  }, null, start);
}

function observe(state, at, extra = {}) {
  return advanceBlocking(state, { at, foreground: "https://example.com", session: "browser", allowed: allowed(state), ...extra });
}

function status(state, at, blocker = state.rules[0]) {
  return ruleStatus(blocker, state.cycles[blocker.id], at);
}

test("a notice receiver without an overlay reply still triggers overlay injection", async t => {
  const previous = globalThis.chrome;
  const messages = [];
  const injections = [];
  globalThis.chrome = {
    tabs: { sendMessage: async (id, message, options) => {
      messages.push({ id, message, options });
      if (injections.length) return { ok: true };
    } },
    scripting: { executeScript: async options => { injections.push(options); } },
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.chrome;
    else globalThis.chrome = previous;
  });

  const curtain = { type: "blocking-curtain", until: start + MINUTE };
  assert.equal(await sendPage(9, curtain, "blocking/page.js", false), false);
  assert.deepEqual(injections, []);
  messages.length = 0;
  assert.equal(await sendPage(9, curtain, "blocking/page.js", true), true);
  assert.deepEqual(injections, [{ target: { tabId: 9 }, files: ["blocking/page.js"] }]);
  assert.deepEqual(messages, Array(2).fill({ id: 9, message: curtain, options: { frameId: 0 } }));
});

test("idle detection preserves an all-at-once visit while other timers can keep counting", () => {
  const pausing = rule({ trigger: { kind: "time", minutes: 1, countMode: "continuous", resetMinutes: 0, pauseWhileIdle: true } });
  const running = rule({ trigger: { kind: "time", minutes: 5 } });
  let state = observe(withRules(pausing, running), start);
  state = observe(state, start + 20_000, { idle: true });
  state = observe(state, start + 90_000, { idle: true });
  assert.equal(status(state, start + 90_000).used, 20_000);
  assert.equal(status(state, start + 90_000, running).used, 90_000);
  assert.deepEqual(state.last.idle, [pausing.id]);
  state = observe(state, start + 100_000);
  assert.equal(status(state, start + 100_000).used, 20_000);
  state = observe(state, start + 140_000);
  assert.equal(status(state, start + 140_000).mode, "blocked");
});

test("dismissed advance warnings keep their own countdown and never replace an active block", () => {
  const blocker = rule();
  const tab = { url: "https://example.com" };
  let state = withRules(blocker);
  state.options.notice = { ...state.options.notice, warning: true, warningSeconds: 20, countdown: true, countdownSeconds: 5 };
  const at = (offset, dismissed = []) => {
    const timestamp = start + offset;
    state = observe(state, timestamp);
    return planNotice(state, blockingStatuses(state, timestamp), allowed(state), tab, dismissed, timestamp);
  };
  assert.deepEqual(at(0), { notice: null, nextAt: start + 40_000 });
  const warning = at(40_000).notice;
  assert.ok(warning.warning);
  assert.equal(warning.countdown, false);
  assert.equal(at(41_000, warning.keys).notice, null);
  const countdown = at(55_000, warning.keys).notice;
  assert.equal(countdown.warning, false);
  assert.ok(countdown.countdown);
  assert.equal(countdown.deadline, start + MINUTE);
  assert.deepEqual(at(55_500, [...warning.keys, ...countdown.keys]), { notice: null, nextAt: start + MINUTE });
  assert.equal(at(60_000), null);
});

test("launch limits can warn on the last allowed launch and scheduled countdowns use the window start", () => {
  const tab = { url: "https://example.com" };
  const launcher = rule({ trigger: { kind: "launches", count: 2, minutes: 60 } });
  const scheduled = rule({ trigger: { kind: "schedule", schedule: { days: [new Date(start).getDay()], start: "10:01", end: "10:10" } } });
  let state = withRules(launcher, scheduled);
  state.options.notice = { ...state.options.notice, warning: true, warningSeconds: 5, countdown: true, countdownSeconds: 10 };
  state = observe(state, start, { launch: tab.url });
  const plan = at => planNotice(state, blockingStatuses(state, at), allowed(state), tab, [], at);
  assert.equal(plan(start).notice.kind, "launches");
  assert.equal(plan(start).notice.countdown, false);
  assert.equal(plan(start + 50_000).notice.kind, "schedule");
  assert.equal(plan(start + 50_000).notice.deadline, start + MINUTE);
});

test("timed unlocks expire independently and only opted-in rules can use their own grants", () => {
  const scoped = rule({ allowIndividualUnlock: true });
  const locked = rule();
  const session = { unlocked: true, unlockUntil: unlockDeadline(15, start),
    ruleUnlocks: { [scoped.id]: unlockDeadline(30, start), [locked.id]: 0 } };
  assert.equal(unlockDeadline(null, start), 0);
  assert.throws(() => unlockDeadline(0, start), /unlock period/);
  assert.equal(nextUnlockEvent(session, start), start + 15_000);
  assert.equal(emergencyUnlocked(session, start + 15_000), false);
  assert.equal(individualUnlock(session, locked, start), null);
  assert.ok(individualUnlock(session, scoped, start + 29_999));
  assert.equal(individualUnlock(session, scoped, start + 30_000), null);
  assert.deepEqual(individualUnlock({ ruleUnlocks: { [scoped.id]: 0 } }, scoped, start), { until: 0 });
});

test("chime settings validate ten sounds and set finite or dismiss-only playback", () => {
  const defaults = defaultChime();
  const rules = [rule()];
  assert.equal(Object.keys(chimeNames).length, 10);
  const fixed = readChime({ ...defaults, enabled: true, sound: "retro", count: 3 }, defaults);
  assert.equal(completionChime(rules, fixed, start).until, start + 3 * CHIME_INTERVAL);
  const duration = readChime({ ...fixed, repeat: "duration", seconds: 60 }, defaults);
  assert.equal(completionChime(rules, duration, start).until, start + MINUTE);
  const dismissed = readChime({ ...fixed, repeat: "until-dismissed" }, defaults);
  assert.equal(completionChime(rules, dismissed, start).until, 0);
  assert.throws(() => readChime({ ...defaults, sound: "unknown" }, defaults), /chime sound/);
});

test("block-end volume defaults for older settings and supports silent notices", () => {
  const state = withRules(rule());
  const defaults = defaultChime();
  const legacy = { ...defaults };
  delete legacy.volume;
  assert.equal(readChime(legacy, defaults, true).volume, 100);
  assert.equal(restoreCodeOptions({ ...state.options, chime: legacy }).chime.volume, 100);
  assert.throws(() => readChime({ ...defaults, volume: 501 }, defaults), /chime volume/);
  assert.throws(() => readChime({ ...defaults, volume: 0.5 }, defaults), /chime volume/);
  const audible = readChime({ ...defaults, volume: 35 }, defaults);
  assert.equal(completionChime(state.rules, audible, start).volume, 35);
  const boosted = readChime({ ...defaults, volume: 500 }, defaults);
  assert.equal(completionChime(state.rules, boosted, start).volume, 500);
  const silent = readChime({ ...defaults, volume: 0, dismissal: "automatic" }, defaults);
  const job = completionChime(state.rules, silent, start);
  assert.equal(job.volume, 0);
  assert.equal(job.until, 0);
  assert.equal(currentChime(job, start + 9999), job);
  assert.equal(currentChime(job, start + 10_000), null);
  assert.equal(completionChime(state.rules, { ...silent, showNotice: false }, start), null);
});

test("end-of-block pop-ups stay until OK or expire and stop the chime at the selected time", () => {
  const blocker = rule();
  const options = defaultOptions();
  const state = withRules(blocker);
  const statuses = blockingStatuses(state, start);
  const manual = completionChime([blocker], defaultChime(), start);
  assert.equal(manual.until, start + CHIME_INTERVAL);
  assert.equal(currentChime(manual, manual.until), manual);
  const tab = { url: "https://example.com/path" };
  const plan = chimeNotice(manual, statuses, allowed(state), tab, options.notice);
  assert.equal(plan.kind, "chime");
  assert.equal(plan.dismissal, "button");
  assert.equal(chimeNotice(manual, statuses, allowed(state), { url: "https://unrelated.test" }, options.notice), null);

  const automatic = readChime({ ...defaultChime(), repeat: "until-dismissed", dismissal: "automatic", dismissSeconds: 8 }, defaultChime());
  const job = completionChime([blocker], automatic, start);
  assert.equal(job.until, start + 8000);
  assert.equal(job.notice.dismissAt, job.until);
  assert.equal(currentChime(job, job.until - 1), job);
  assert.equal(currentChime(job, job.until), null);
  const audioOnly = completionChime([blocker], { ...defaultChime(), showNotice: false }, start);
  assert.equal(currentChime(audioOnly, audioOnly.until), null);
  const older = { enabled: true, sound: "glass", repeat: "count", count: 1, seconds: 10 };
  assert.equal(restoreCodeOptions({ ...options, chime: older }).chime.showNotice, true);
  assert.equal(readChime(older, defaultChime(), true).dismissal, "button");
});

test("domain and exact URL rules scope matches and permission grants", () => {
  const social = rule();
  delete social.exceptions; // Rules saved before exceptions were introduced.
  for (const url of ["http://www.example.com", "https://example.com/v", "https://videos.test/feed?q=1#top"]) {
    assert.ok(matchesRule(social, webUrl(url)));
  }
  for (const url of ["https://a-example.com", "https://example.com.other.net", "http://videos.test/feed?q=1#top",
    "https://videos.test/feed?q=1", "https://videos.test/feed?q=2#top", "chrome://settings"]) {
    assert.equal(matchesRule(social, webUrl(url)), false);
  }
  assert.deepEqual(permissionsFor(social.targets), {
    permissions: ["scripting"],
    origins: ["http://*.example.com/*", "https://*.example.com/*", "https://videos.test/*"],
  });
  for (const value of ["", "*", "file:///tmp/a", "/a", "http://user:test@example.com", "chrome://settings"]) {
    assert.throws(() => readTargets(value));
  }
  assert.deepEqual(readTargets("EXAMPLE.COM\nexample.com."), [{ type: "domain", value: "example.com" }]);
});

test("path targets apply generically and cover query and fragment variants within their host and path", () => {
  const blocker = rule({ targets: ["www.google.com/search", "*.example.net/media", "path:https://example.org/inbox?sort=new#top",
    "bücher.example/angebote", "localhost:3000/dev", "[::1]:443/dev", "example.com/feed?view=short#today",
    "https://literal.test/*"].join("\n") });
  for (const url of ["www.google.com/search?q=hello#top", "http://www.google.com/search/images?q=dog", "https://example.net/media",
    "https://dev.example.net/media/clip", "https://example.org/inbox/updates?sort=old#last", "https://bücher.example/angebote",
    "http://localhost:3000/dev/room", "https://[::1]/dev", "http://example.com/feed?view=short#today", "https://literal.test/*"]) {
    assert.ok(matchesRule(blocker, readTestUrl(url)), url);
  }
  for (const url of ["www.google.com", "www.google.com/searching?q=hello", "mail.google.com/search", "https://example.net.evil.test/media",
    "http://example.org/inbox", "https://example.org/inboxes", "http://localhost:3001/dev/room", "http://[::1]/dev",
    "https://example.com/feed?view=short#yesterday", "https://example.com/feed/child?view=short#today", "https://literal.test/elsewhere"]) {
    assert.equal(matchesRule(blocker, readTestUrl(url)), false, url);
  }
  assert.deepEqual(permissionsFor(blocker.targets), {
    permissions: ["scripting"],
    origins: ["http://www.google.com/*", "https://www.google.com/*", "http://*.example.net/*", "https://*.example.net/*",
      "https://example.org/*", "http://xn--bcher-kva.example/*", "https://xn--bcher-kva.example/*", "http://localhost/*",
      "https://localhost/*", "http://[::1]/*", "https://[::1]/*", "http://example.com/*", "https://example.com/*", "https://literal.test/*"],
  });
  assert.deepEqual(readTargets(blocker.targets.map(target => target.value).join("\n")), blocker.targets);
  const emptyQuery = rule({ targets: "example.com/filtered?#" });
  assert.ok(matchesRule(emptyQuery, webUrl("https://example.com/filtered?#")));
  assert.equal(matchesRule(emptyQuery, webUrl("https://example.com/filtered?q=one#")), false);
  assert.throws(() => readTargets("example.com\n\nfile:///tmp/test"), /line 3/);
  assert.throws(() => readTestUrl("*.example.net/feed"), /address to test/);
});

test("a copied full URL matches in the tester and keeps its exact query and fragment", () => {
  const exact = "https://www.google.com/search?q=test&udm=50#top";
  const blocker = rule({ targets: exact });
  assert.ok(matchesRule(blocker, readTestUrl(exact)));
  assert.ok(matchesRule(blocker, webUrl(exact)));
  assert.equal(matchesRule(blocker, readTestUrl("https://www.google.com/search?udm=50&q=test#top")), false);
  assert.equal(matchesRule(blocker, webUrl("https://www.google.com/search?q=test&udm=50")), false);
  assert.equal(matchesRule(blocker, readTestUrl(exact.replace("#top", "&start=10#top"))), false);
});

test("query rules match the specified parameter on its host and path regardless of query order", () => {
  const blocker = rule({ targets: "query:https://www.google.com/search?udm=50" });
  for (const url of [
    "https://www.google.com/search?q=test&udm=50",
    "https://www.google.com/search?udm=50&q=test",
    "https://www.google.com/search?q=test&udm=50&start=10#top",
    "https://www.google.com/search?udm=14&udm=50",
    "https://www.google.com/search?%75dm=%35%30",
  ]) {
    assert.ok(matchesRule(blocker, webUrl(url)), url);
    assert.ok(matchesRule(blocker, readTestUrl(url)), url);
  }
  for (const url of [
    "https://www.google.com/search?q=test",
    "https://www.google.com/search?q=udm%3D50",
    "https://www.google.com/search?udm=500",
    "https://www.google.com/search?notudm=50",
    "https://www.google.com/search?UDM=50",
    "https://www.google.com/search#udm=50",
    "https://www.google.com/search/advanced?udm=50",
    "https://mail.google.com/search?udm=50",
    "https://www.google.com.example.net/search?udm=50",
    "http://www.google.com/search?udm=50",
  ]) {
    assert.equal(matchesRule(blocker, webUrl(url)), false, url);
  }
  assert.deepEqual(permissionsFor(blocker.targets), {
    permissions: ["scripting"], origins: ["https://www.google.com/*"],
  });
});

test("query rules require every listed pair and preserve exceptions, fragments and backups", () => {
  const blocker = rule({
    targets: "query:*.example.net/feed?view=deep%20work&tag=a&tag=b#top",
    exceptions: "query:https://lab.example.net/feed?mode=study",
  });
  const active = "https://lab.example.net/feed?tag=b&view=deep+work&tag=a";
  assert.ok(matchesRule(blocker, webUrl(active + "#top")));
  assert.ok(matchesRule(blocker, webUrl("http://example.net/feed?tag=b&tag=a&view=deep%20work#top")));
  assert.equal(matchesRule(blocker, webUrl(active + "&mode=study&extra=1#top")), false);
  assert.equal(matchesRule(blocker, webUrl(active + "#end")), false);
  assert.equal(matchesRule(blocker, webUrl(active.replace("&tag=a", "") + "#top")), false);
  assert.throws(() => readTargets("example.net/feed\nquery:example.net/feed"), /line 2.*named query parameter/);
  assert.throws(() => readTargets("query:example.net/feed?=bad"), /named query parameter/);

  const backup = JSON.parse(JSON.stringify(makeBlockingBackup(withRules(blocker), new Map())));
  const [restored] = readBlockingBackup(backup, start).rules;
  assert.deepEqual(restored.targets, blocker.targets);
  assert.deepEqual(restored.exceptions, blocker.exceptions);
});

test("exceptions leave pages available without widening grants or affecting a separate blocker", () => {
  const group = rule({ targets: "example.com\nanother.test/library", exceptions: "example.com/study\nhttps://another.test/library?q=one\nelsewhere.test" });
  const other = rule({ targets: "example.com/study" });
  const safe = webUrl("https://example.com/study/chapter?tag=biology");
  assert.equal(matchesRule(group, safe), false);
  assert.ok(matchesRule(other, safe));
  assert.ok(matchesRule(group, webUrl("https://example.com/studying")));
  assert.equal(matchesRule(group, webUrl("https://another.test/library?q=one")), false);
  assert.ok(matchesRule(group, webUrl("https://another.test/library?q=two")));
  assert.ok(!permissionsFor(group.targets).origins.some(origin => origin.includes("elsewhere.test")));
  assert.deepEqual(readTargets(" \n", { optional: true }), []);
});

test("one browsing budget follows a group, survives a tab switch and covers every member", () => {
  let state = withRules(rule());
  state = observe(state, start);
  assert.equal(nextBlockingEvent(state, blockingStatuses(state, start), start), start + MINUTE);
  state = observe(state, start + 25_000, { foreground: "https://other.test" });
  assert.equal(status(state, start + 25_000).used, 25_000);
  state = observe(state, start + 70_000, { foreground: "https://videos.test/feed?q=1#top" });
  state = observe(state, start + 105_000, { foreground: "https://videos.test/feed?q=1#top" });
  const statuses = blockingStatuses(state, start + 105_000);
  assert.equal(statuses[0].mode, "blocked");
  assert.equal(statuses[0].until, start + 105_000 + 15 * MINUTE);
  assert.equal(blocksFor(webUrl("https://example.com/new"), statuses, allowed(state)).length, 1);
  assert.equal(blocksFor(webUrl("https://videos.test/feed?q=1"), statuses, allowed(state)).length, 0);
  assert.equal(state.last, null);
});

test("all-at-once rules reset on leaving, but switching directly within a group counts as one visit", () => {
  const one = rule({ trigger: { kind: "time", minutes: 5, countMode: "continuous", resetMinutes: 0 } });
  let state = observe(withRules(one), start);
  state = observe(state, start + 20_000, { foreground: "https://videos.test/feed?q=1#top" });
  assert.equal(status(state, start + 20_000).used, 20_000);
  state = observe(state, start + 30_000, { foreground: "https://other.test" });
  assert.equal(status(state, start + 30_000).used, 0);
  state = observe(state, start + 31_000);
  state = observe(state, start + 33_000);
  assert.equal(status(state, start + 33_000).used, 2_000);
});

test("a short absence preserves the visit, and leaving for the full grace period resets it", () => {
  const one = rule({ trigger: { kind: "time", minutes: 5, countMode: "continuous", resetMinutes: 2 } });
  let state = observe(withRules(one), start);
  const left = start + 40_000;
  const away = observe(state, left, { foreground: "https://other.test" });
  const reset = left + 2 * MINUTE;
  assert.equal(status(away, left).used, 40_000);
  assert.equal(status(away, left).resetAt, reset);
  assert.equal(nextBlockingEvent(away, blockingStatuses(away, left), left), reset);
  state = observe(away, left + MINUTE);
  assert.equal(status(state, left + MINUTE).used, 40_000);
  assert.equal(status(state, left + MINUTE).resetAt, undefined);
  state = observe(away, reset);
  assert.equal(status(state, reset).used, 0);
  state = observe(state, reset + 2_000);
  assert.equal(status(state, reset + 2_000).used, 2_000);
});

test("an interrupted browser session is time away for all-at-once rules", () => {
  const one = rule({ trigger: { kind: "time", minutes: 5, countMode: "continuous", resetMinutes: 2 } });
  const ready = observe(observe(withRules(one), start), start + 30_000);
  assert.equal(status(ready, start + 30_000).used, 30_000);
  const beganAgain = start + 3 * MINUTE;
  const reopened = observe(ready, beganAgain, { session: "reopened" });
  assert.equal(status(reopened, beganAgain).used, 0);
  const cumulative = observe(observe(withRules(rule()), start), start + 30_000);
  assert.equal(status(observe(cumulative, beganAgain, { session: "reopened" }), beganAgain).used, 30_000);
});

test("pause clears a running block and gives the browsing counter a fresh start", () => {
  const blocker = rule();
  let state = observe(withRules(blocker), start);
  state = observe(state, start + MINUTE);
  assert.equal(status(state, start + MINUTE).mode, "blocked");
  const until = start + 6 * MINUTE;
  state.cycles[blocker.id] = pausedCycle(blocker, until);
  state = observe(state, until - 10_000);
  assert.equal(status(state, until - 10_000).mode, "paused");
  state = observe(state, until);
  assert.deepEqual(status(state, until), { mode: "ready", used: 0, launches: 0 });
  state = observe(state, until + 30_000);
  assert.equal(status(state, until + 30_000).used, 30_000);
  state = observe(state, until + MINUTE);
  assert.equal(status(state, until + MINUTE).mode, "blocked");
});

test("clock does not charge sleep, browser restarts or missing site grants", () => {
  const ruleOne = rule();
  let state = observe(withRules(ruleOne), start);
  state = observe(state, start + 30_000);
  state = observe(state, start + 60_000, { session: "reopened" });
  assert.equal(status(state, start + 60_000).used, 30_000);
  state = observe(state, start + 15 * MINUTE, { session: "reopened" });
  assert.equal(status(state, start + 15 * MINUTE).used, 30_000);
  state = observe(state, start + 15 * MINUTE + 10_000, { allowed: new Set() });
  assert.equal(status(state, start + 15 * MINUTE + 10_000).used, 30_000);
});

test("launch thresholds use a rolling window and reset after pause", () => {
  const blocker = rule({ trigger: { kind: "launches", count: 3, minutes: 5 } });
  let state = withRules(blocker);
  const launch = (at, url = "https://example.com", sameDocumentFrom) =>
    state = observe(state, at, { launch: url, sameDocumentFrom });
  launch(start);
  launch(start + 2 * MINUTE, "https://videos.test/feed?q=1#top");
  launch(start + 5 * MINUTE);
  assert.equal(status(state, start + 5 * MINUTE).launches, 2);
  launch(start + 5 * MINUTE + 1, "https://example.com/#anchor", "https://example.com/");
  assert.equal(status(state, start + 5 * MINUTE + 1).launches, 2);
  launch(start + 5 * MINUTE + 2, "https://videos.test/feed?q=1#top", "https://videos.test/feed?q=1");
  assert.equal(status(state, start + 5 * MINUTE + 2).mode, "blocked");
  const until = start + 10 * MINUTE;
  state.cycles[blocker.id] = pausedCycle(blocker, until);
  launch(until - 1);
  launch(until);
  assert.equal(status(state, until).launches, 1);
});

test("launch events count one committed load and recognize precise same-document URL changes", () => {
  const url = "https://example.com/feed";
  const loading = launchSignal(undefined, { status: "loading" }, { url, status: "loading" });
  assert.equal(loading.launch, undefined);
  const committed = launchSignal(loading.state, { status: "complete" }, { url, status: "complete" });
  assert.equal(committed.launch, url);
  assert.equal(launchSignal(committed.state, { status: "complete" }, { url, status: "complete" }).launch, undefined);
  const updated = launchSignal(committed.state, { url: url + "#a" }, { url: url + "#a", status: "complete" });
  assert.equal(updated.launch, url + "#a");
  assert.equal(updated.sameDocumentFrom, url);
});

test("same-document navigation counts entry into a path but skips changes within it and exceptions", () => {
  const blocker = rule({ targets: "example.com/search", exceptions: "example.com/search/help",
    trigger: { kind: "launches", count: 3, minutes: 10 } });
  let state = withRules(blocker);
  let navigation;
  function navigate(url, offset, reload = false) {
    const tab = { url, status: "complete" };
    if (reload) navigation = launchSignal(navigation, { status: "loading" }, { ...tab, status: "loading" }).state;
    const { state: next, ...signal } = launchSignal(navigation, reload ? { status: "complete" } : { url }, tab);
    navigation = next;
    state = observe(state, start + offset, signal);
    return status(state, start + offset);
  }
  assert.equal(navigate("https://example.com/", 0).launches, 0);
  assert.equal(navigate("https://example.com/search?q=one", 1000).launches, 1);
  assert.equal(navigate("https://example.com/search?q=two#top", 2000).launches, 1);
  assert.equal(navigate("https://example.com/search/help", 3000).launches, 1);
  assert.equal(navigate("https://example.com/search/images", 4000).launches, 2);
  assert.equal(navigate("https://example.com/search/images", 5000, true).mode, "blocked");
});

test("same-document entry into a query rule counts a launch and keeps other queries available", () => {
  const blocker = rule({ targets: "query:https://www.google.com/search?udm=50",
    trigger: { kind: "launches", count: 2, minutes: 10 } });
  const search = "https://www.google.com/search?q=test";
  const mode = search + "&udm=50";
  const reordered = "https://www.google.com/search?udm=50&q=other";
  let state = withRules(blocker);
  state = observe(state, start, { foreground: search, launch: search });
  assert.equal(status(state, start).launches, 0);
  state = observe(state, start + 1000, { foreground: mode, launch: mode, sameDocumentFrom: search });
  assert.equal(status(state, start + 1000).launches, 1);
  state = observe(state, start + 2000, { foreground: reordered, launch: reordered, sameDocumentFrom: mode });
  assert.equal(status(state, start + 2000).launches, 1);
  state = observe(state, start + 3000, { foreground: mode, launch: mode });
  const statuses = blockingStatuses(state, start + 3000);
  assert.equal(blocksFor(webUrl(reordered), statuses, allowed(state)).length, 1);
  assert.equal(blocksFor(webUrl(search), statuses, allowed(state)).length, 0);
});

test("overnight schedules belong to the day the window starts, and a pause skips only that occurrence", () => {
  const nights = { days: [5], start: "22:00", end: "02:00" };
  const trigger = { kind: "schedule", schedule: nights };
  const blocker = rule({ trigger });
  let state = withRules(blocker);
  assert.deepEqual(scheduleAt(nights, start), { next: Date.parse("2026-12-18T22:00:00") });
  const saturday = Date.parse("2026-12-19T01:00:00");
  const ends = Date.parse("2026-12-19T02:00:00");
  assert.deepEqual(status(state, saturday), { mode: "blocked", until: ends });
  state.cycles[blocker.id] = pausedCycle(blocker, saturday + 5 * MINUTE);
  state = observe(state, saturday + 5 * MINUTE);
  assert.deepEqual(status(state, saturday + 5 * MINUTE), { mode: "skipped", until: ends });
  assert.equal(status(state, ends).mode, "waiting");
  assert.equal(status(state, Date.parse("2026-12-26T00:30:00")).mode, "blocked");
});

test("active, timed, scheduled and emergency locks compose and reapply after override", () => {
  const one = rule({ onActive: "self" });
  const two = rule({ name: "Evening", onActive: "all", targets: "evening.test", editLock: { mode: "emergency" } });
  const state = withRules(one, two);
  state.cycles[one.id] = { blockUntil: start + 5 * MINUTE };
  let locks = locksFor(state, blockingStatuses(state, start), start, false);
  assert.equal(locks.global, null);
  assert.equal(locks.individual[one.id].mode, "active");
  assert.equal(locks.individual[two.id].mode, "emergency");
  state.cycles[two.id] = { blockUntil: start + 10 * MINUTE };
  locks = locksFor(state, blockingStatuses(state, start), start, false);
  assert.equal(locks.global.name, "Evening");
  assert.deepEqual(locksFor(state, blockingStatuses(state, start), start, true), { global: null, individual: {} });
  assert.equal(locksFor(state, blockingStatuses(state, start), start, false).global.name, "Evening");
  state.cycles = {};
  state.options = { ...defaultOptions(), editLock: readLock({ mode: "timer", minutes: 60 }, null, start) };
  const now = start + 10 * MINUTE;
  assert.equal(locksFor(state, blockingStatuses(state, now), now, false).global.until, start + 60 * MINUTE);
  assert.equal(readLock({ mode: "timer", minutes: 60 }, state.options.editLock, now).until, start + 60 * MINUTE);
  state.options.editLock = readLock({ mode: "schedule", schedule: { days: [5], start: "09:00", end: "11:00" } }, null, start);
  assert.equal(locksFor(state, blockingStatuses(state, now), now, false).global.mode, "schedule");
});

test("a pre-block editing lock starts at the scheduled lead time and hands off to the active policy", () => {
  const scheduled = rule({ name: "Scheduled", trigger: { kind: "schedule",
    schedule: { days: [new Date(start).getDay()], start: "10:01", end: "10:02" } }, onActive: "self" });
  const other = rule();
  const state = withRules(scheduled, other);
  state.options.preBlockLock = { scope: "all", seconds: 15 };
  const locks = (at, unlocked = false, grants = allowed(state)) =>
    locksFor(state, blockingStatuses(state, at), at, unlocked, grants);
  assert.equal(locks(start + 44_999).global, null);
  const before = start + 45_000;
  assert.deepEqual(locks(before).global, { mode: "upcoming", name: "Scheduled" });
  assert.equal(locks(before, false, new Set([other.id])).global, null);
  assert.equal(locks(before, true).global, null);
  assert.equal(locks(start + MINUTE).global, null);
  assert.equal(locks(start + MINUTE).individual[scheduled.id].mode, "active");
  state.cycles[scheduled.id] = pausedCycle(scheduled, start + 2 * MINUTE);
  assert.equal(locks(before).global, null);
});

test("pre-block editing locks use remaining browsing time and stay in effect when the countdown stops", () => {
  const timer = rule({ name: "Timer", trigger: { kind: "time", minutes: 1 } });
  const other = rule({ targets: "other.test" });
  let state = withRules(timer, other);
  state.options.preBlockLock = { scope: "self", seconds: 15 };
  const locks = at => locksFor(state, blockingStatuses(state, at), at, false, allowed(state));
  assert.deepEqual(locks(start).individual, {});
  state = observe(state, start);
  state = observe(state, start + 44_999);
  assert.deepEqual(locks(start + 44_999).individual, {});
  state = observe(state, start + 45_000, { foreground: "https://elsewhere.test" });
  assert.equal(state.last, null);
  assert.deepEqual(locks(start + 45_000).individual, { [timer.id]: { mode: "upcoming", name: "Timer" } });
  assert.equal(locks(start + 80_000).individual[timer.id].mode, "upcoming");
  state = observe(state, start + 80_000);
  state = observe(state, start + 95_000);
  assert.equal(status(state, start + 95_000).mode, "blocked");
  assert.deepEqual(locks(start + 95_000).individual, {});

  const continuous = rule({ trigger: { kind: "time", minutes: 1, countMode: "continuous", resetMinutes: 0 } });
  state = { ...withRules(continuous), options: state.options };
  state = observe(state, start);
  state = observe(state, start + 45_000);
  assert.equal(locks(start + 45_000).individual[continuous.id].mode, "upcoming");
  state = observe(state, start + 46_000, { foreground: "https://elsewhere.test" });
  assert.deepEqual(locks(start + 46_000).individual, {});
});

test("each blocker can inherit the pre-block policy or override the scope and lead time", () => {
  const scheduled = (name, from, preBlockLock) => rule({ name, preBlockLock, trigger: { kind: "schedule",
    schedule: { days: [new Date(start).getDay()], start: from, end: "10:05" } } });
  const scoped = scheduled("Scope just this rule", "10:02", { scope: "self", seconds: 60 });
  const editable = scheduled("Keep editable", "10:02", { scope: "none" });
  const inherited = scheduled("Default policy", "10:03");
  const global = scheduled("Scope every rule", "10:04", { scope: "all", seconds: 30 });
  const state = withRules(scoped, editable, inherited, global);
  state.options.preBlockLock = { scope: "all", seconds: 15 };
  const locks = offset => locksFor(state, blockingStatuses(state, start + offset), start + offset, false, allowed(state));
  assert.deepEqual(locks(59_999), { global: null, individual: {} });
  assert.equal(locks(60_000).individual[scoped.id].mode, "upcoming");
  assert.deepEqual(locks(105_000), { global: null, individual: { [scoped.id]: { mode: "upcoming", name: scoped.name } } });
  assert.equal(locks(165_000).global.name, inherited.name);
  state.options.preBlockLock = { scope: "none", seconds: 15 };
  assert.equal(locks(210_000).global.name, global.name);
});

test("the pre-block editing policy validates lead seconds and survives backup restore", () => {
  const state = withRules(rule());
  const { preBlockLock, ...older } = state.options;
  assert.deepEqual(preBlockLock, { scope: "none", seconds: 60 });
  assert.deepEqual(restoreCodeOptions(older).preBlockLock, preBlockLock);
  assert.throws(() => readOptions({ ...state.options, preBlockLock: { scope: "all", seconds: 0 } }, state.options, start),
    /time before a block/);
  assert.throws(() => readOptions({ ...state.options, preBlockLock: { scope: "invalid", seconds: 60 } }, state.options, start),
    /which blockers/);
  const options = readOptions({ ...older, preBlockLock: { scope: "self", seconds: 15 } }, state.options, start);
  const backup = makeBlockingBackup({ ...state, options }, new Map());
  assert.deepEqual(readBlockingBackup(backup, start).options.preBlockLock, { scope: "self", seconds: 15 });
  const disabled = readOptions({ ...options, preBlockLock: { scope: "none" } }, options, start);
  assert.deepEqual(disabled.preBlockLock, { scope: "none", seconds: 15 });
});

test("editing a rule can keep or clear its saved pre-block override", () => {
  const blocker = rule({ preBlockLock: { scope: "self", seconds: 17 } });
  const edit = { ...blocker, targets: "example.com", preBlockLock: undefined };
  assert.deepEqual(readRule(edit, blocker, start).preBlockLock, blocker.preBlockLock);
  assert.equal(readRule({ ...edit, preBlockLock: null }, blocker, start).preBlockLock, undefined);
  assert.throws(() => readRule({ ...edit, preBlockLock: { scope: "self", seconds: 0 } }, blocker, start), /time before a block/);
});

test("modification locks preserve second precision and survive unrelated edits", () => {
  const lock = readLock({ mode: "timer", seconds: 18 }, undefined, start);
  assert.deepEqual(lock, { mode: "timer", seconds: 18, until: start + 18_000 });
  const blocker = rule({ editLock: { mode: "timer", seconds: 18 } });
  const state = withRules(blocker);
  const at = start + 4000;
  const renamed = readRule({ ...blocker, name: "Renamed", targets: "example.com", editLock: undefined }, blocker, at);
  assert.deepEqual(renamed.editLock, lock);
  assert.equal(locksFor(state, blockingStatuses(state, at), at, false).individual[blocker.id].until, lock.until);
  assert.equal(locksFor(state, blockingStatuses(state, lock.until), lock.until, false).individual[blocker.id], undefined);
  const legacy = { mode: "timer", minutes: 5, until: start + 5 * MINUTE };
  assert.deepEqual(readLock({ mode: "timer", seconds: 300 }, legacy, at), legacy);
  assert.equal(readLock({ mode: "timer", seconds: 18, restart: true }, lock, at).until, at + 18_000);
  assert.throws(() => readLock({ mode: "timer", seconds: 0 }, undefined, at), /duration in seconds/);
});

test("emergency challenge length is honored and answers must match the current unexpired challenge", () => {
  const code = createCode(32);
  assert.match(code, /^[A-HJ-NP-Z2-9]{32}$/);
  const challenge = { id: "one", expires: start + MINUTE, code };
  assert.equal(checkCode(challenge, { id: "one", code: code.toLowerCase() }, start), true);
  assert.equal(checkCode(challenge, { id: "two", code }, start), false);
  assert.equal(checkCode(challenge, { id: "one", code }, start + MINUTE), false);
});

test("the unlock code length caps at 50 and cannot be changed by saving general options", () => {
  const defaults = defaultOptions();
  assert.equal(readCodeLength(50), 50);
  assert.throws(() => readCodeLength(51), /4 to 50/);
  assert.equal(restoreCodeOptions({ ...defaults, codeLength: 64 }).codeLength, 50);
  assert.equal(readOptions({ ...defaults, codeLength: 4 }, defaults, start).codeLength, defaults.codeLength);
});

test("active code length changes can require waiting, a current code, or either", () => {
  const policy = { whenIdle: true, whileActive: true, confirmation: "wait", waitMinutes: 2 };
  const change = { id: "pending", length: 8, since: start, challenge: { id: "pending", code: "H4ABCD23", expires: start + 5 * MINUTE } };
  assert.equal(codeChangeGate(policy, true, false), "wait");
  assert.equal(codeChangeGate(policy, false, false), "immediate");
  assert.equal(codeChangeGate({ ...policy, whenIdle: false }, false, false), "closed");
  assert.equal(codeChangeGate({ ...policy, whileActive: false }, true, false), "closed");
  assert.equal(codeChangeGate({ ...policy, whileActive: false }, true, true), "immediate");
  const after = waitUntil(change, policy);
  assert.equal(mayConfirmCodeLength("wait", change, policy, change.challenge.code, after - 1), false);
  assert.equal(mayConfirmCodeLength("wait", change, policy, "", after), true);
  assert.equal(mayConfirmCodeLength("code", change, policy, "wrong", after), false);
  assert.equal(mayConfirmCodeLength("code", change, policy, change.challenge.code, start + 1), true);
  assert.equal(mayConfirmCodeLength("code", change, policy, change.challenge.code, change.challenge.expires), false);
  assert.equal(mayConfirmCodeLength("either", change, policy, change.challenge.code, start + 1), true);
  assert.equal(mayConfirmCodeLength("either", change, policy, "", after), true);
  assert.equal(mayConfirmCodeLength("closed", change, policy, change.challenge.code, after), false);
});

test("second-based confirmation delays enforce the exact deadline and survive backup restore", () => {
  const state = withRules(rule());
  const legacy = { ...state.options.codeLengthPolicy, whileActive: true, confirmation: "wait", waitMinutes: 2 };
  const minutes = readOptions({ ...state.options, codeLengthPolicy: { ...legacy, waitSeconds: 120 } }, state.options, start);
  assert.deepEqual(minutes.codeLengthPolicy, legacy);
  assert.equal(waitUntil({ since: start }, legacy), start + 2 * MINUTE);
  assert.throws(() => readOptions({ ...state.options, codeLengthPolicy: { ...legacy, waitSeconds: 0 } }, state.options, start),
    /wait in seconds/);
  const options = readOptions({ ...state.options, codeLengthPolicy: { ...legacy, waitSeconds: 17 },
    chime: { ...defaultChime(), volume: 500 } }, state.options, start);
  const backup = JSON.parse(JSON.stringify(makeBlockingBackup({ ...state, options }, new Map())));
  const restored = readBlockingBackup(backup, start);
  assert.deepEqual(restored.options.codeLengthPolicy, {
    whenIdle: true, whileActive: true, confirmation: "wait", waitSeconds: 17,
  });
  assert.equal(restored.options.chime.volume, 500);
  assert.equal(restored.rules[0].id, state.rules[0].id);
  const policy = restored.options.codeLengthPolicy;
  const change = { since: start };
  assert.equal(waitUntil(change, policy), start + 17_000);
  assert.equal(mayConfirmCodeLength("wait", change, policy, "", start + 16_999), false);
  assert.equal(mayConfirmCodeLength("wait", change, policy, "", start + 17_000), true);
});
