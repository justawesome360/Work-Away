import { matchesHost, shortText } from "./organize.js";
import { hostFromInput, sessionCategory } from "./preferences.js";
import { readSummary, removeRanges, visibleSessions } from "./sessions.js";
import { elapsedOf, hasDuration, hasTimes, isDay, localDay, monthEnd, offsetDay, phaseOf, throughDay } from "./tracking.js";
import { totalsWeek } from "./totals-weeks.js";

const operations = ["reduce", "combine", "delete", "idle", "edit-summary"];
const periods = ["day", "week", "month", "year", "range"];
const phases = ["work", "pause", "idle"];
const midnight = day => new Date(day + "T00:00:00").getTime();
const last = (a, b) => a > b ? a : b;
const first = (a, b) => a < b ? a : b;
export const sessionKey = row => row.day + "/" + row.id;

export function sessionReference(row) {
  return JSON.stringify([row.id, row.day, row.start, row.end, row.durationMs, row.through, row.updatedAt]);
}

function readRequest(input) {
  const { from, to, operation } = input ?? {};
  if (!isDay(from) || !isDay(to) || from > to) throw new Error("Choose a valid date range.");
  if (!operations.includes(operation)) throw new Error("Choose what to do with the history.");
  if (input.refs !== undefined && (!Array.isArray(input.refs) || !input.refs.length || input.refs.some(ref => typeof ref !== "string"))) {
    throw new Error("Select at least one Timeline entry.");
  }
  const refs = input.refs === undefined ? null : new Set(input.refs);
  const sites = (input.sites ?? "").split(/[\n,]+/).map(site => site.trim()).filter(Boolean).map(hostFromInput);
  if (sites.some(site => !site)) throw new Error("Enter valid websites separated by commas or lines.");
  const category = shortText(input.category).toLowerCase();
  const identity = ["keep", "website", "category", "none"].includes(input.identity) ? input.identity : "keep";
  const group = operation === "reduce" && input.group === true;
  const period = periods.includes(input.period) ? input.period : "day";
  const removeTimes = input.removeTimes === true || group || period !== "day";
  const removeTitles = input.removeTitles === true || identity !== "keep";
  const removeDetails = input.removeDetails === true || identity !== "keep";
  const kind = phases.includes(input.kind) ? input.kind : "work";
  const label = shortText(input.label, 100);
  if (operation === "idle" && kind === "work") throw new Error("Choose Short idle or Long idle.");
  if (operation === "combine" && !label) throw new Error("Name the combined entry.");
  if (operation === "edit-summary" && refs?.size !== 1) throw new Error("Choose one untimed entry.");
  if (operation === "edit-summary" && input.newSite?.trim() && !hostFromInput(input.newSite)) {
    throw new Error("Enter a valid website or leave it blank.");
  }
  if (operation === "reduce" && !removeTimes && !removeTitles && !removeDetails && identity === "keep") {
    throw new Error("Choose at least one detail to remove.");
  }
  return { from, to, operation, refs, sites, category, identity, group, period,
    removeTimes, removeTitles, removeDetails, kind, label, personal: input.personal === true,
    newSite: hostFromInput(input.newSite), newCategory: shortText(input.newCategory),
    note: shortText(input.note, 1000), project: shortText(input.project), tags: input.tags };
}

function bounds(row, spec, weeks, today) {
  const { day } = row;
  let from = day;
  let to = day;
  switch (spec.period) {
    case "week": ({ from, to } = totalsWeek(day, weeks)); break;
    case "month": from = day.slice(0, 7) + "-01"; to = monthEnd(day); break;
    case "year": from = day.slice(0, 4) + "-01-01"; to = day.slice(0, 4) + "-12-31"; break;
    case "range": from = spec.from; to = spec.to; break;
  }
  from = first(day, from);
  to = last(throughDay(row), first(to, last(today, spec.to)));
  return { day: from, ...(from !== to ? { through: to } : {}) };
}

function reduced(row, spec, prefs, today) {
  const result = { id: crypto.randomUUID(), day: row.day, kind: phaseOf(row),
    site: ["keep", "website"].includes(spec.identity) ? row.site ?? "" : "", ...(row.personal ? { personal: true } : {}),
    ...(row.web ? { web: true } : {}) };
  const category = spec.identity === "category"
    ? sessionCategory({ ...row, hideCategory: false }, prefs.categories) || "Uncategorized"
    : spec.identity === "keep" ? row.category : "";
  if (category) result.category = category;
  if (spec.identity === "website" || spec.identity === "keep" && row.hideCategory) result.hideCategory = true;
  if (!spec.removeTitles && row.tabTitle) result.tabTitle = row.tabTitle;
  if (!spec.removeDetails) for (const key of ["label", "note", "app", "project", "tags", "breakType"]) {
    if (row[key]) result[key] = row[key];
  }
  if (spec.removeTimes || !hasTimes(row)) {
    const { day, through } = bounds(row, spec, prefs.totalsWeeks, today);
    const timing = hasDuration(row) ? { durationMs: elapsedOf(row) }
      : { noDuration: true, ...(!spec.removeTimes && row.start !== undefined ? { start: row.start } : {}) };
    return { ...result, day, ...(through && { through }), ...timing };
  }
  return { ...result, start: row.start, end: row.end };
}

function replacements(rows, spec, prefs, today) {
  if (spec.operation === "delete") return [];
  if (spec.operation === "edit-summary") {
    const [row] = rows;
    if (hasTimes(row)) throw new Error("Use the Timeline editor to edit timed entries.");
    return [readSummary({ ...row, id: crypto.randomUUID(), site: spec.newSite, category: spec.newCategory,
      label: spec.label, note: spec.note, kind: spec.kind, personal: spec.personal, project: spec.project, tags: spec.tags,
      hideCategory: row.hideCategory && !spec.newCategory,
      tabTitle: row.site === spec.newSite && spec.kind === "work" ? row.tabTitle : undefined, syncSource: undefined })];
  }
  if (spec.operation === "combine") {
    const day = rows.reduce((day, row) => first(day, row.day), spec.to);
    const through = rows.reduce((day, row) => last(day, throughDay(row)), day);
    const elapsed = rows.reduce((sum, row) => sum + elapsedOf(row), 0);
    return [{ id: crypto.randomUUID(), day, ...(day !== through ? { through } : {}), site: "", kind: spec.kind,
      ...(elapsed ? { durationMs: elapsed } : { noDuration: true }), label: spec.label,
      ...(spec.newCategory ? { category: spec.newCategory } : {}), ...(spec.personal ? { personal: true } : {}) }];
  }
  if (spec.operation === "idle") return rows.map(row => {
    const { start, end, through, durationMs, noDuration } = row;
    return { id: crypto.randomUUID(), day: row.day, site: "", kind: spec.kind, ...(row.personal ? { personal: true } : {}),
      ...(start !== undefined && { start }), ...(end !== undefined && { end }), ...(through && { through }),
      ...(noDuration ? { noDuration } : durationMs !== undefined && { durationMs }) };
  });
  const versions = rows.map(row => reduced(row, spec, prefs, today));
  if (!spec.group) return versions;
  const grouped = new Map();
  for (const row of versions) {
    const { id, durationMs, ...details } = row;
    const key = JSON.stringify(details);
    const group = grouped.get(key);
    if (!group) grouped.set(key, row);
    else if (hasDuration(row)) group.durationMs += durationMs;
  }
  return [...grouped.values()];
}

function mergeRanges(ranges) {
  const result = [];
  for (const { start, end } of ranges.sort((a, b) => a.start - b.start)) {
    const current = result.at(-1);
    if (current && start <= current.end) current.end = Math.max(current.end, end);
    else result.push({ start, end });
  }
  return result;
}

function rangesWithin(ranges, { start, end }) {
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (ranges[mid].end <= start) low = mid + 1;
    else high = mid;
  }
  const result = [];
  for (; low < ranges.length && ranges[low].start < end; low++) result.push(ranges[low]);
  return result;
}

function retainFragments(row, ranges, corrections, at) {
  const covers = (part, origin) => part.start <= origin.start && origin.end <= part.end;
  const rest = removeRanges(row, mergeRanges(ranges));
  // A correction can move time away from this row. Its original interval
  // must stay hidden even if the cleanup splits or replaces the source row.
  const clipped = corrections.filter(entry => !rest.some(part => covers(part, entry.origin)));
  const fragments = clipped.length ? removeRanges(row, mergeRanges(ranges.concat(clipped.map(entry => entry.origin)))) : rest;
  const sessions = fragments.map(({ syncSource, ...part }) => ({ ...part, id: crypto.randomUUID() }));
  const revised = [];
  for (const entry of corrections) {
    const source = sessions.find(part => covers(part, entry.origin));
    if (!source) continue;
    revised.push({ ...entry, origin: { ...entry.origin, id: source.id }, updatedAt: Math.max(at, entry.updatedAt + 1) });
  }
  return { sessions, revised };
}

export function planPrivacy(raw, edits, preferences, input, at) {
  if (input?.all === true && input.refs === undefined) {
    let from, to;
    for (const row of raw) {
      from = from ? first(from, row.day) : row.day;
      to = to ? last(to, throughDay(row)) : throughDay(row);
    }
    for (const entry of edits) {
      if (entry.deleted) continue;
      const day = localDay(entry.start);
      const through = localDay(entry.end - 1);
      from = from ? first(from, day) : day;
      to = to ? last(to, through) : through;
    }
    if (!from) throw new Error("There is no saved history to change.");
    input = { ...input, from, to };
  }
  const spec = readRequest(input);
  const { from, to, refs } = spec;
  const inScope = row => (!spec.sites.length || spec.sites.some(site => matchesHost(row.site, site)))
    && (!spec.category || (sessionCategory(row, preferences.categories) || "Uncategorized").toLowerCase() === spec.category);
  const inRange = row => row.day >= from && throughDay(row) <= to;
  const visible = visibleSessions(raw.filter(inRange), edits, from, to);
  const rows = visible.filter(row => inScope(row) && (!refs || refs.has(sessionReference(row))));
  if (refs && rows.length !== refs.size) throw new Error("Some selected entries changed. Refresh Timeline and select them again.");
  const eraseHidden = !refs && ["reduce", "delete", "combine"].includes(spec.operation);
  const window = { start: midnight(from), end: midnight(offsetDay(to, 1)) };
  const collapsed = mergeRanges(rows.filter(hasTimes));
  const summaryKeys = new Set(rows.filter(row => !hasTimes(row)).map(sessionKey));
  const origins = new Map();
  const remainingCorrections = new Map();
  const editChanges = [];
  const originalEdits = [];
  for (const entry of edits) {
    if (entry.deleted) continue;
    const ranges = rangesWithin(collapsed, entry);
    if (eraseHidden && inScope(entry) && entry.start < window.end && entry.end > window.start) ranges.push(window);
    if (!ranges.length) {
      if (entry.origin) {
        const key = sessionKey(entry.origin);
        const list = remainingCorrections.get(key) ?? [];
        list.push(entry);
        remainingCorrections.set(key, list);
      }
      continue;
    }
    originalEdits.push(entry);
    if (entry.origin) {
      const key = sessionKey(entry.origin);
      const list = origins.get(key) ?? [];
      list.push(entry.origin);
      origins.set(key, list);
    }
    const updatedAt = Math.max(at, entry.updatedAt + 1);
    const rest = removeRanges(entry, mergeRanges(ranges));
    const { origin, ...details } = entry;
    if (!rest.length) editChanges.push({ id: entry.id, updatedAt, deleted: true });
    for (const [index, fragment] of rest.entries()) editChanges.push({
      ...details, start: fragment.start, end: fragment.end, updatedAt,
      id: index === 0 ? entry.id : crypto.randomUUID(),
    });
  }

  const removed = [];
  const added = [];
  for (const row of raw) {
    const key = sessionKey(row);
    const hidden = eraseHidden && inRange(row) && inScope(row);
    if (!hasTimes(row)) {
      if (summaryKeys.has(key) || hidden) removed.push(row);
      continue;
    }
    const ranges = [...rangesWithin(collapsed, row), ...(origins.get(key) ?? [])];
    if (!ranges.length && !hidden) continue;
    removed.push(row);
    if (hidden) continue;
    const corrections = remainingCorrections.get(key) ?? [];
    const { sessions, revised } = retainFragments(row, ranges, corrections, at);
    for (const fragment of sessions) added.push(fragment);
    for (const entry of revised) editChanges.push(entry);
    for (const entry of corrections) originalEdits.push(entry);
  }
  if (!rows.length && !removed.length && !editChanges.length) throw new Error("No saved history matches this selection.");
  if (!rows.length && ["combine", "edit-summary"].includes(spec.operation)) throw new Error("Select visible history to combine or edit.");
  const output = rows.length ? replacements(rows, spec, preferences, localDay(at)) : [];
  return {
    removed, added: [...added, ...output], edits: editChanges,
    preview: { count: rows.length, durationMs: rows.reduce((sum, row) => sum + elapsedOf(row), 0),
      sources: removed.length + originalEdits.length, replacements: output.length, from, to },
    stamp: JSON.stringify([from, to, rows, removed, originalEdits, preferences.categories, preferences.totalsWeeks]),
  };
}
