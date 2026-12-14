import test from "node:test";
import assert from "node:assert/strict";
import { callCorrection, readCalendar, suggestCalls } from "../extension/call-calendar.js";
import { readEdit, visibleSessions } from "../extension/sessions.js";
import { localDay } from "../extension/tracking.js";

const minute = 60_000;
const at = Date.parse("2026-03-04T10:00:00");
function gap(start, length = 38, kind = "idle") {
  return { day: localDay(start), id: "auto", kind, site: "example.test", start, end: start + length * minute };
}

function calendar(...events) {
  return ["BEGIN:VCALENDAR", ...events.flatMap(event => ["BEGIN:VEVENT", event, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
}

test("a partial call keeps the automatic time at either end and can be undone", () => {
  const row = gap(at);
  const { origin, entry } = callCorrection(row, at + 3 * minute, at + 33 * minute);
  const edit = readEdit({ ...row, ...entry, origin, id: "call", updatedAt: row.end });
  const visible = changes => visibleSessions([row], changes, row.day, row.day);
  assert.deepEqual(visible([edit]).map(r => [r.kind, (r.end - r.start) / minute, r.site]), [
    ["idle", 3, row.site], ["work", 30, ""], ["idle", 5, row.site],
  ]);
  assert.deepEqual(visible([{ ...edit, deleted: true }]), [row]);
  assert.throws(() => callCorrection(row, row.start - 1, row.end), /within/);
  assert.throws(() => callCorrection(row, row.end, row.end), /within/);
});

test("calendar suggestions only cover the automatic idle portion of meetings", () => {
  const row = gap(at, 10, "pause");
  const { events } = readCalendar(calendar(
    "DTSTART:20260304T090000\nDTEND:20260304T100000\nSUMMARY:Before",
    "DTSTART:20260304T095800\nDURATION:PT10M\nSUMMARY:Team\\, check-\r\n in\nDESCRIPTION:private\nBEGIN:VALARM\nSUMMARY:alarm\nEND:VALARM",
    "DTSTART:20260304T100800\nDTEND:20260304T110000\nSUMMARY:Next",
  ));
  assert.equal(JSON.stringify(events).includes("private"), false);
  const rows = [row, { ...row, personal: true }, { ...row, kind: "work" }, { ...row, entryStart: at }];
  assert.deepEqual(suggestCalls(rows, events), [{ row, matches: [
    { start: at, end: at + 8 * minute, title: "Team, check-in" },
    { start: at + 8 * minute, end: row.end, title: "Next" },
  ] }]);
});

test("weekly meetings keep the organizer's local hour across DST and honor exceptions and count", () => {
  const { events } = readCalendar(calendar(
    "UID:series\nDTSTART;TZID=America/New_York:20260304T090000\nDURATION:PT30M\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=5\nEXDATE;TZID=America/New_York:20260311T090000",
    "UID:series\nRECURRENCE-ID;TZID=America/New_York:20260316T090000\nSTATUS:CANCELLED",
  ));
  const days = ["04", "09", "11", "16", "18", "23"].map(d => gap(Date.parse(`2026-03-${d}T12:00:00Z`), 180));
  const starts = suggestCalls(days, events).flatMap(item => item.matches).map(m => new Date(m.start).toISOString());
  assert.deepEqual(starts, ["2026-03-18T13:00:00.000Z", "2026-03-09T13:00:00.000Z", "2026-03-04T14:00:00.000Z"]);
});

test("daily rules jump to the selected dates, honor UNTIL, and skip unsupported entries", () => {
  const { events, skipped } = readCalendar(calendar(
    "DTSTART:20200304T100000\nDURATION:PT1H\nRRULE:FREQ=DAILY;UNTIL=20260304T100000",
    "DTSTART;VALUE=DATE:20260304\nDTEND;VALUE=DATE:20260305",
    "DTSTART:20260304T100000\nDURATION:PT1H\nTRANSP:TRANSPARENT",
    "DTSTART;TZID=Invalid:20260304T100000\nDURATION:PT1H",
    "DTSTART:20260304T100000\nDURATION:PT1H\nRRULE:FREQ=MONTHLY",
  ));
  assert.equal(skipped, 4);
  assert.deepEqual(suggestCalls([gap(at), gap(at + 86_400_000)], events).map(g => g.matches.length), [0, 1]);
  assert.throws(() => readCalendar("BEGIN:VCALENDAR"), /complete/);
});
