import { readLabels } from "./organize.js";
import { categoryName, hostFromInput } from "./preferences.js";
import { hasTimes, isDay, localDay, offsetDay, readTabTitle, throughDay } from "./tracking.js";

export const validId = value => typeof value === "string" && /^[a-z0-9_-]{1,128}$/i.test(value);
const validTime = time => Number.isSafeInteger(time) && isDay(localDay(time));
const validPeriod = ({ start, end }) => validTime(start) && validTime(end) && end > start;
export const overlaps = (a, b) => a.start < b.end && b.start < a.end;
const sessionKey = ({ id }) => id;
const textField = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";

export function readOrigin(value) {
  if (!value || !validId(value.id) || !isDay(value.day) || !validPeriod(value)) {
    throw new Error("This original session is unavailable. Refresh the timeline and try again.");
  }
  const { day, id, start, end } = value;
  return { day, id, start, end };
}

export function readEdit(value) {
  if (!value || !validId(value.id) || !validTime(value.updatedAt)) throw new Error("Invalid entry.");
  const { id, updatedAt } = value;
  if (value.deleted === true) return { id, updatedAt, deleted: true };

  const { start, end, kind } = value;
  if (!validPeriod(value)) throw new Error("The end time must be after the start time.");
  if (!["work", "pause", "idle"].includes(kind)) throw new Error("Choose an activity type.");
  const site = hostFromInput(value.site);
  if (value.site != null && (typeof value.site !== "string" || (value.site.trim() && !site))) {
    throw new Error("Enter a website such as example.com or leave it blank.");
  }
  const tabTitle = kind === "work" ? readTabTitle(value.tabTitle) : undefined;
  return {
    id, updatedAt, start, end, kind, site,
    ...readLabels(value),
    label: textField(value.label, 100),
    note: textField(value.note, 1000),
    category: categoryName(value.category),
    ...(value.origin ? { origin: readOrigin(value.origin) } : {}),
    ...(tabTitle ? { tabTitle } : {}),
  };
}

export function removeRanges(row, ranges) {
  const fragments = [];
  let start = row.start;
  for (const range of ranges) {
    if (range.end <= start) continue;
    if (range.start >= row.end) break;
    if (range.start > start) fragments.push({ ...row, start, end: range.start });
    start = range.end;
  }
  if (start < row.end) fragments.push({ ...row, start });
  return fragments;
}

export function partsByDay(entry, from, to) {
  const parts = [];
  const firstDay = localDay(entry.start);
  const lastDay = localDay(entry.end - 1);
  const last = lastDay < to ? lastDay : to;
  for (let day = firstDay > from ? firstDay : from; day <= last; day = offsetDay(day, 1)) {
    const start = Math.max(entry.start, new Date(day + "T00:00:00").getTime());
    const end = day === lastDay ? entry.end
      : Math.min(entry.end, new Date(offsetDay(day, 1) + "T00:00:00").getTime());
    if (start < end) parts.push({ ...entry, day, start, end, entryStart: entry.start, entryEnd: entry.end });
    if (day === last) break;
  }
  return parts;
}

export function editConflict(entry, others) {
  return others.some(other => other.id !== entry.id && !other.deleted && (
    overlaps(entry, other) || (entry.origin && other.origin
      && sessionKey(entry.origin) === sessionKey(other.origin) && overlaps(entry.origin, other.origin))
  ));
}

export function mergeEdits(saved, incoming) {
  const current = new Map(saved.map(entry => [entry.id, entry]));
  const changes = [];
  let skipped = 0;
  for (const entry of [...incoming].sort((a, b) => a.updatedAt - b.updatedAt)) {
    const previous = current.get(entry.id);
    if (previous && entry.updatedAt <= previous.updatedAt) continue;
    if (!entry.deleted && editConflict(entry, [...current.values()])) {
      skipped += 1;
      continue;
    }
    current.set(entry.id, entry);
    changes.push(entry);
  }
  return { changes, skipped };
}

export function visibleSessions(raw, edits, from, to) {
  const summaries = raw.filter(row => !hasTimes(row) && row.day >= from && throughDay(row) <= to);
  return [...timedSessions(raw.filter(hasTimes), edits, from, to), ...summaries];
}

function timedSessions(raw, edits, from, to) {
  const entries = edits.filter(entry => !entry.deleted);
  if (!entries.length) return collapseOverlaps(raw);
  const replacements = new Map();
  const byDay = new Map();
  const rows = [];

  for (const entry of entries) {
    if (entry.origin) {
      const key = sessionKey(entry.origin);
      const ranges = replacements.get(key) ?? [];
      ranges.push(entry.origin);
      replacements.set(key, ranges);
    }
    for (const part of partsByDay(entry, from, to)) {
      const ranges = byDay.get(part.day) ?? [];
      ranges.push(part);
      byDay.set(part.day, ranges);
      rows.push(part);
    }
  }

  for (const ranges of byDay.values()) ranges.sort((a, b) => a.start - b.start);
  for (const row of raw) {
    const entriesOnDay = byDay.get(row.day) ?? [];
    const replaced = replacements.get(sessionKey(row));
    const ranges = replaced ? [...entriesOnDay, ...replaced].sort((a, b) => a.start - b.start) : entriesOnDay;
    rows.push(...removeRanges(row, ranges));
  }
  return collapseOverlaps(rows);
}

export function readSummary(value) {
  const { id, day, through, start, end, durationMs, noDuration, kind, site = "" } = value ?? {};
  const timing = noDuration === true
    ? durationMs === undefined && end === undefined && (start === undefined || validTime(start))
    : Number.isSafeInteger(durationMs) && durationMs > 0 && start === undefined && end === undefined;
  if (!validId(id) || !isDay(day) || (through !== undefined && (!isDay(through) || through < day))
      || !timing || !["work", "pause", "idle"].includes(kind)
      || typeof site !== "string" || (site && hostFromInput(site) !== site)) {
    throw new Error("Invalid reduced history entry.");
  }
  const tabTitle = kind === "work" ? readTabTitle(value.tabTitle) : undefined;
  const recorded = noDuration === true ? { noDuration: true, ...(start !== undefined ? { start } : {}) } : { durationMs };
  return { id, day, ...(through && through !== day ? { through } : {}), ...recorded, kind, site,
    ...readLabels(value), label: textField(value.label, 100), note: textField(value.note, 1000),
    ...(tabTitle ? { tabTitle } : {}), ...(validId(value.syncSource) ? { syncSource: value.syncSource } : {}) };
}

// Keep manual corrections first. Active work wins over simultaneous personal
// browsing on another device, and either active session wins over a break.
export function collapseOverlaps(rows) {
  const sorted = [...rows].sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));
  if (!sorted.some((row, index) => index > 0 && sorted[index - 1].end > row.start)) return sorted;
  const rank = row => {
    if (row.entryStart !== undefined) return 7;
    if (row.kind === "idle") return row.personal ? 0 : 1;
    if (row.kind === "pause") return row.personal ? 2 : 3;
    return row.personal ? 4 : row.site ? 6 : 5;
  };
  const result = [];
  let active = [];
  let index = 0;
  let at = sorted[0].start;
  let previousSource;
  while (index < sorted.length || active.length) {
    active = active.filter(row => row.end > at);
    while (index < sorted.length && sorted[index].start <= at) active.push(sorted[index++]);
    const nextStart = sorted[index]?.start ?? Infinity;
    if (!active.length) {
      at = nextStart;
      continue;
    }
    const next = active.reduce((until, row) => Math.min(until, row.end), nextStart);
    const winner = active.reduce((best, row) => {
      if (rank(row) !== rank(best)) return rank(row) > rank(best) ? row : best;
      return row.id < best.id ? row : best;
    });
    if (previousSource === winner && result.at(-1).end === at) result.at(-1).end = next;
    else result.push({ ...winner, start: at, end: next });
    previousSource = winner;
    at = next;
  }
  return result;
}
