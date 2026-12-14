import test from "node:test";
import assert from "node:assert/strict";
import { changePreferences, readPreferences } from "../extension/preferences.js";
import { pauseUntil, resumeDue, warningTime, syncTrackingAlerts, WARNING_ALARM, RESUME_ALARM } from "../extension/tracking-alerts.js";

const minute = 60_000;
const start = new Date(2026, 11, 31, 23, 40).getTime();
const quiet = { start, until: start + 20 * minute };

test("pause deadlines survive a restart, respect local midnight and can be cancelled", () => {
  assert.equal(pauseUntil("tomorrow", start), new Date(2027, 0, 1).getTime());
  for (const choice of ["15", "60"]) {
    const pausedUntil = pauseUntil(choice, start);
    const saved = changePreferences(readPreferences(), { paused: true, pausedUntil }, start);
    const loaded = readPreferences(JSON.parse(JSON.stringify(saved)));
    const expected = start + Number(choice) * minute;
    assert.equal(resumeDue(loaded, expected - 1), false);
    assert.equal(resumeDue(loaded, expected), true);
    assert.equal(resumeDue(loaded, expected + minute), true);
    assert.equal(changePreferences(loaded, { paused: false }, start).pausedUntil, 0);
    assert.equal(resumeDue(changePreferences(loaded, { paused: true }, start), expected), false);
  }
});

test("warn once before a qualifying short break ends, never after the cutoff or on personal time", () => {
  const expected = start + 18 * minute;
  assert.equal(warningTime(quiet, 2, start), expected);
  assert.equal(warningTime(quiet, 2, expected + 2000), expected);
  assert.equal(warningTime(quiet, 2, quiet.until), 0);
  for (const lead of [0, 20, 25]) assert.equal(warningTime(quiet, lead, start), 0);
  for (const override of [{ warned: true }, { personal: true }, { workUntil: quiet.until }]) {
    assert.equal(warningTime({ ...quiet, ...override }, 2, expected), 0);
  }
});

test("cancel the pending chime on return, then remove a timed resume on early unpause", async t => {
  const alarms = new Map();
  globalThis.chrome = { alarms: {
    create: (name, { when }) => alarms.set(name, when), clear: name => alarms.delete(name),
  } };
  t.after(() => delete globalThis.chrome);
  const settings = { breakWarningMinutes: 2 };
  await syncTrackingAlerts({ quiet }, settings, start);
  assert.equal(alarms.get(WARNING_ALARM), start + 18 * minute);
  await syncTrackingAlerts({}, { ...settings, pausedUntil: start + 60 * minute }, start);
  assert.equal(alarms.has(WARNING_ALARM), false);
  assert.equal(alarms.get(RESUME_ALARM), start + 60 * minute);
  await syncTrackingAlerts({}, settings, start);
  assert.equal(alarms.size, 0);
});
