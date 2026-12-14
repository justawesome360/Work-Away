import test from "node:test";
import assert from "node:assert/strict";
import { idlePreview, productivityPatterns } from "../extension/patterns-data.js";
import { minutes } from "../extension/organize.js";
import { localDay } from "../extension/tracking.js";

const day = "2026-12-11";
const midnight = Date.parse(day + "T00:00:00");
const limits = { idleGraceMinutes: 1, idleMinutes: 5, idleMaxMinutes: 15 };
function row(id, start, end, kind = "work", extra = {}) {
  const begin = midnight + start * minutes;
  return { day: localDay(begin), id, start: begin, end: midnight + end * minutes, kind, ...extra };
}

test("patterns combine adjacent active work, count only direct website switches and split local hours", () => {
  const site = name => ({ site: name + ".example" });
  const result = productivityPatterns([
    row("first", 45, 55, "work", site("a")),
    row("new-title", 55, 70, "work", site("a")),
    row("switch", 70, 85, "work", site("b")),
    row("app", 85, 95),
    row("back", 95, 105, "work", site("a")),
    row("break", 105, 110, "pause"),
    row("after", 110, 115, "work", site("b")),
    row("private", 115, 130, "work", { personal: true, ...site("a") }),
    row("resume", 130, 135, "work", site("b")),
    row("after-gap", 155, 165),
  ]);
  assert.equal(result.blocks, 4);
  assert.equal(result.longest, 60 * minutes);
  assert.equal(result.average, 20 * minutes);
  assert.deepEqual(result.hours.slice(0, 3), [15 * minutes, 50 * minutes, 15 * minutes]);
  assert.equal(result.switches, 1);
  assert.equal(result.perHour, 1);
});

test("preview respects the tracker’s exact threshold boundaries and preserves manual corrections", () => {
  const rows = [
    row("active", 0, 0.5, "pause"),
    row("short", 1, 2, "idle"),
    row("long", 2, 7, "pause"),
    row("maximum", 7, 22, "idle"),
    row("over", 22, 38, "idle"),
    row("corrected", 38, 58, "pause", { entryStart: midnight + 38 * minutes }),
    row("personal", 58, 60, "idle", { personal: true }),
  ];
  const original = structuredClone(rows);
  const { recorded, simulated, changed, reviewed } = idlePreview(rows, limits, day, day);
  assert.equal(recorded.total, 25.5 * minutes);
  assert.deepEqual(simulated, {
    work: 0.5 * minutes, pause: 21 * minutes, idle: 20 * minutes,
    skipped: 16 * minutes, total: 21.5 * minutes,
  });
  assert.equal(changed, 4);
  assert.equal(reviewed, 5);
  assert.deepEqual(rows, original);
});

test("an overnight gap uses both days for classification and only the selected day for totals", () => {
  const rows = [row("overnight", -4, 0, "pause"), row("overnight", 0, 2, "pause")];
  const result = idlePreview(rows, limits, day, day);
  assert.equal(result.reviewed, 1);
  assert.equal(result.recorded.total, 2 * minutes);
  assert.equal(result.simulated.idle, 2 * minutes);
  assert.equal(result.simulated.total, 0);
});

test("zero disables short idle and removes the long cap, split breaks remain unchanged", () => {
  const rows = [
    row("incomplete", 1, 10, "pause"), row("work", 10, 12),
    row("incomplete", 12, 19, "pause"), row("long", 19, 400, "pause"),
  ];
  const result = idlePreview(rows, { idleGraceMinutes: 0, idleMinutes: 0, idleMaxMinutes: 0 }, day, day);
  assert.equal(result.incomplete, 1);
  assert.equal(result.simulated.total, 18 * minutes);
  assert.equal(result.simulated.idle, 381 * minutes);
});
