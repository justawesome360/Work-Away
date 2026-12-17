import assert from "node:assert/strict";
import test from "node:test";
import {
  checkCode, createCode, defaultOptions, matchesRule, MINUTE, permissionsFor, readCodeLength, readLock, readOptions,
  readRule, readTargets, restoreCodeOptions, scheduleAt, webUrl,
} from "../extension/blocking/rules.js";
import { codeChangeGate, mayConfirmCodeLength, waitUntil } from "../extension/blocking/code-length.js";
import { CHIME_INTERVAL, chimeNames, completionChime, defaultChime, readChime } from "../extension/blocking/alert-options.js";
import { planNotice } from "../extension/blocking/notices.js";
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

test("domain and exact URL rules scope matches and permission grants", () => {
  const social = rule();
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
  for (const value of ["", "*", "file:///tmp/a", "example.com/a", "http://user:test@example.com", "chrome://settings"]) {
    assert.throws(() => readTargets(value));
  }
  assert.deepEqual(readTargets("EXAMPLE.COM\nexample.com."), [{ type: "domain", value: "example.com" }]);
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
  const launch = (at, url = "https://example.com", exactOnly = false) =>
    state = observe(state, at, { launch: url, exactOnly });
  launch(start);
  launch(start + 2 * MINUTE, "https://videos.test/feed?q=1#top");
  launch(start + 5 * MINUTE);
  assert.equal(status(state, start + 5 * MINUTE).launches, 2);
  launch(start + 5 * MINUTE + 1, "https://example.com/#anchor", true);
  assert.equal(status(state, start + 5 * MINUTE + 1).launches, 2);
  launch(start + 5 * MINUTE + 2, "https://videos.test/feed?q=1#top", true);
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
  assert.equal(updated.exactOnly, true);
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
