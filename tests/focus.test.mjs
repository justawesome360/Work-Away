import test from "node:test";
import assert from "node:assert/strict";
import { changeFocus, tickFocus, FOCUS_ALARM } from "../extension/focus-timer.js";

const minute = 60_000;
const at = Date.parse("2026-12-11T09:00:00");
const start = { type: "start", work: 25, rest: 5, automatic: true };
const alarms = new Map();
const local = {};
globalThis.chrome = {
  storage: { local: { set: data => Object.assign(local, data), get: () => local } },
  alarms: {
    get: name => alarms.get(name),
    create: (name, { when }) => alarms.set(name, when),
    clear: name => alarms.delete(name),
  },
};
test.after(() => { delete globalThis.chrome; });
test.beforeEach(async () => {
  await changeFocus({ type: "stop" }, at);
  await changeFocus(start, at);
});

test("pause survives an alarm, resumption uses remaining time and can start a break", async () => {
  await changeFocus({ type: "pause" }, at + 15 * minute);
  assert.equal(alarms.size, 0);
  assert.equal(local.focusTimer.remaining, 10 * minute);
  assert.equal((await tickFocus(at + 26 * minute)).remaining, 10 * minute);
  await changeFocus({ type: "extend" }, at + 30 * minute);
  await changeFocus({ type: "resume" }, at + 31 * minute);
  assert.equal(alarms.get(FOCUS_ALARM), at + 46 * minute);
  const rest = await tickFocus(at + 46 * minute);
  assert.equal(rest.phase, "break");
  assert.equal(rest.end, at + 51 * minute);
});

test("extend replaces a running alarm and stopping clears paused time", async () => {
  await changeFocus({ type: "extend" }, at + 10 * minute);
  assert.equal(alarms.get(FOCUS_ALARM), at + 30 * minute);
  assert.equal((await tickFocus(at + 25 * minute)).phase, "work");
  await changeFocus({ type: "pause" }, at + 26 * minute);
  const result = await changeFocus({ type: "stop" }, at + 27 * minute);
  assert.equal(result.phase, "ready");
  assert.equal(result.remaining, undefined);
  assert.equal(alarms.size, 0);
});

test("a late pause click cannot pause a newly started break", async () => {
  const result = await changeFocus({ type: "pause", phase: "work" }, at + 26 * minute);
  assert.equal(result.phase, "break");
  assert.equal(result.end, at + 30 * minute);
});
