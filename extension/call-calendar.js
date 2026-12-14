import { overlaps } from "./sessions.js";

export function automaticBreak(row) {
  return !row.personal && row.entryStart === undefined && (row.kind === "idle" || row.kind === "pause")
    && row.end > row.start;
}

export function callCorrection(row, start, end, label = "") {
  if (!automaticBreak(row) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
    || start < row.start || end > row.end || start >= end) throw new Error("Choose a time within this idle period.");
  // An origin masks the original time even outside the new entry. Limit both
  // to the call so the rest stays automatic, including when the call is undone.
  return {
    origin: { day: row.day, id: row.id, start, end },
    entry: { start, end, kind: "work", site: "", breakType: "", label: label.trim() || "Call" },
  };
}

const day = 86_400_000;
const weekdays = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const clocks = new Map();

// Keep a meeting's wall clock separate from its instant. A 9 am weekly
// meeting stays at 9 am in its own time zone across daylight saving changes.
function instant(wall, zone) {
  if (zone === "UTC") return wall;
  if (!zone) return Date.parse(new Date(wall).toISOString().slice(0, -1));
  if (!clocks.has(zone)) {
    const clock = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    });
    if (clocks.size >= 32) clocks.clear();
    clocks.set(zone, clock);
  }
  let at = wall;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(clocks.get(zone).formatToParts(at).map(p => [p.type, +p.value]));
    const diff = wall - Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    if (!diff) return at;
    at += diff;
  }
  return NaN;
}

function readTime({ value, zone = "" }) {
  const parts = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)?(Z?)$/.exec(value);
  if (!parts) throw new Error("Expected a timed event.");
  const [, y, m, d, h, min, s = "00", utc] = parts;
  if (utc) zone = "UTC";
  const wall = Date.parse(`${y}-${m}-${d}T${h}:${min}:${s}Z`);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 10) !== `${y}-${m}-${d}`) {
    throw new Error("Invalid calendar date.");
  }
  const time = instant(wall, zone);
  if (!Number.isFinite(time)) throw new Error("Invalid calendar time.");
  return { wall, zone, time };
}

function durationMs(value) {
  const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value);
  if (!parts) return 0;
  const [, days = 0, hours = 0, minutes = 0, seconds = 0] = parts;
  return days * day + hours * 3_600_000 + minutes * 60_000 + seconds * 1000;
}

function ruleFor(field, start, exceptions) {
  const rule = Object.fromEntries(field.value.toUpperCase().split(";").map(pair => pair.split("=")));
  const interval = Number(rule.INTERVAL ?? 1);
  const count = Number(rule.COUNT ?? Number.MAX_SAFE_INTEGER);
  const weekly = rule.FREQ === "WEEKLY";
  const weekStart = weekdays.indexOf(rule.WKST ?? "MO");
  if ((!weekly && rule.FREQ !== "DAILY") || weekStart < 0
    || !Number.isSafeInteger(interval) || interval < 1 || !Number.isSafeInteger(count) || count < 1
    || Object.keys(rule).some(key => !["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "WKST"].includes(key))) {
    throw new Error("Unsupported recurrence.");
  }
  const until = rule.UNTIL ? readTime({ value: rule.UNTIL, zone: start.zone }).time : null;
  const weekday = new Date(start.wall).getUTCDay();
  const days = (rule.BYDAY ?? weekdays[weekday]).split(",").map(d => weekdays.indexOf(d));
  if (days.includes(-1) || !days.includes(weekday) || (!weekly && rule.BYDAY && interval !== 1)) {
    throw new Error("Unsupported weekdays.");
  }
  // Offsets are relative to DTSTART, so ignore negative offsets in week zero.
  const index = d => (d + 7 - weekStart) % 7;
  const offsets = [...new Set(days.map(d => index(d) - index(weekday)))].sort((a, b) => a - b);
  const period = weekly || rule.BYDAY ? 7 * interval : interval;
  return { wall: start.wall, zone: start.zone, offsets, period, count, until, exceptions };
}

function eventFields(text) {
  const events = [];
  let fields;
  let nested = 0;
  for (const line of text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const [raw, ...params] = line.slice(0, colon).split(";");
    const key = raw.toUpperCase();
    const value = line.slice(colon + 1);
    if (key === "BEGIN") {
      if (fields) nested++;
      else if (value.toUpperCase() === "VEVENT") fields = new Map();
    } else if (fields && key === "END") {
      if (nested) nested--;
      else if (value.toUpperCase() === "VEVENT") {
        events.push(fields);
        fields = null;
      }
    } else if (fields && !nested) {
      const zone = params.find(p => /^TZID=/i.test(p))?.slice(5).replace(/^"|"$/g, "");
      if (!fields.has(key)) fields.set(key, []);
      fields.get(key).push({ value, zone });
    }
  }
  if (fields || !events.length || !/^BEGIN:VCALENDAR\s*$/im.test(text)) throw new Error("Choose a complete .ics calendar file.");
  return events;
}

/** Read only timed events. Never retain the source file, invitees, links or descriptions. */
export function readCalendar(text) {
  const records = eventFields(text);
  const overrides = new Map();
  const events = [];
  for (const fields of records) {
    const uid = fields.get("UID")?.[0].value;
    if (uid && fields.has("RECURRENCE-ID")) {
      if (!overrides.has(uid)) overrides.set(uid, []);
      overrides.get(uid).push(fields.get("RECURRENCE-ID")[0]);
    }
  }
  for (const fields of records) {
    const field = key => fields.get(key)?.[0];
    const value = key => field(key)?.value ?? "";
    if (value("STATUS").toUpperCase() === "CANCELLED" || value("TRANSP").toUpperCase() === "TRANSPARENT") continue;
    try {
      const start = readTime(field("DTSTART"));
      const end = fields.has("DTEND") ? readTime(field("DTEND")).time : start.time + durationMs(value("DURATION"));
      if (!Number.isSafeInteger(end) || end <= start.time || fields.has("RDATE") || fields.has("EXRULE")) continue;
      const title = value("SUMMARY").replace(/\\([nN,;\\])/g, (_, c) => /[nN]/.test(c) ? " " : c).trim().slice(0, 100);
      const event = { start: start.time, end, title: title || "Meeting" };
      if (fields.has("RRULE")) {
        const exceptions = [...(fields.get("EXDATE") ?? []), ...(overrides.get(value("UID")) ?? [])]
          .flatMap(field => field.value.split(",").map(value => readTime({ value, zone: field.zone ?? start.zone }).time));
        event.rule = ruleFor(field("RRULE"), start, exceptions);
      }
      events.push(event);
    } catch {
      // Skip malformed dates and unsupported time zones or recurrence rules.
    }
  }
  if (!events.length) throw new Error("No supported timed meetings found. Your calendar hasn’t changed.");
  return { events, skipped: records.length - events.length };
}

function* meetings(event, from, to) {
  const { start, end, title, rule } = event;
  if (start >= to) return;
  if (!rule) {
    if (end > from) yield event;
    return;
  }
  const duration = end - start;
  const exceptions = new Set(rule.exceptions);
  // Jump to the first relevant week, allowing for local UTC offsets.
  const step = rule.period * day;
  const first = Math.max(0, Math.floor((from - duration - day - rule.wall) / step) - 1);
  let count = first * rule.offsets.length - rule.offsets.filter(n => n < 0).length;
  for (let base = rule.wall + first * step; base < to + 8 * day; base += step) {
    for (const offset of rule.offsets) {
      if (++count <= 0) continue;
      if (count > rule.count) return;
      const time = instant(base + offset * day, rule.zone);
      if (time >= to || (rule.until !== null && time > rule.until)) return;
      if (time + duration > from && !exceptions.has(time)) yield { start: time, end: time + duration, title };
    }
  }
}

export function suggestCalls(rows, events) {
  const gaps = rows.filter(automaticBreak).sort((a, b) => a.start - b.start);
  if (!gaps.length) return [];
  const occurrences = [];
  for (const event of events) {
    for (const meeting of meetings(event, gaps[0].start, gaps.at(-1).end)) {
      occurrences.push(meeting);
    }
  }
  occurrences.sort((a, b) => a.start - b.start);
  let next = 0;
  let active = [];
  return gaps.map(row => {
    while (next < occurrences.length && occurrences[next].start < row.end) active.push(occurrences[next++]);
    active = active.filter(meeting => overlaps(meeting, row));
    const matches = active.map(meeting => ({
      title: meeting.title, start: Math.max(row.start, meeting.start), end: Math.min(row.end, meeting.end),
    }));
    return { row, matches };
  }).reverse();
}
