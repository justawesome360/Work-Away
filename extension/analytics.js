import { daysInRange, elapsedOf, hasDuration, offsetDay, phaseOf, throughDay } from "./tracking.js";
import { sessionCategory } from "./preferences.js";

export const PHASE_LABELS = {
  work: "Active work",
  pause: "Short idle",
  idle: "Not working / Idle",
};

export function summarize(sessions) {
  const totals = { work: 0, pause: 0, idle: 0 };
  const sites = new Map();

  for (const session of sessions) {
    if (session.personal || !hasDuration(session)) continue;
    const phase = phaseOf(session);
    const elapsed = elapsedOf(session);
    totals[phase] += elapsed;
    if (phase !== "work" || !session.site) continue;
    const site = sites.get(session.site) ?? { site: session.site, elapsed: 0, sessions: 0 };
    site.elapsed += elapsed;
    site.sessions += 1;
    sites.set(site.site, site);
  }

  return { totals, sites: [...sites.values()].sort((a, b) => b.elapsed - a.elapsed) };
}

export const categoryKey = name => name ? "category/" + name.toLowerCase() : "uncategorized";

export function workByCategory(sessions, rules, { includeSites = false } = {}) {
  const groups = new Map();
  for (const row of sessions) {
    if (row.personal || !hasDuration(row) || phaseOf(row) !== "work") continue;
    const name = sessionCategory(row, rules);
    const key = categoryKey(name);
    const group = groups.get(key) ?? { key, name: name || "Uncategorized", elapsed: 0 };
    const elapsed = elapsedOf(row);
    group.elapsed += elapsed;
    if (includeSites) {
      group.sites ??= new Map();
      group.sites.set(row.site, (group.sites.get(row.site) ?? 0) + elapsed);
    }
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.elapsed - a.elapsed || a.name.localeCompare(b.name));
}

export function* hourlySlices({ start, end }) {
  for (let at = start; at < end;) {
    const date = new Date(at);
    const offset = ((date.getMinutes() * 60 + date.getSeconds()) * 1000) + date.getMilliseconds();
    const next = Math.min(end, at + 3_600_000 - offset);
    yield { hour: date.getHours(), elapsed: next - at };
    at = next;
  }
}

export function activityBuckets(sessions, from, to, keys = ["work", "pause", "idle"], seriesFor = phaseOf) {
  const emptyTotals = () => Object.fromEntries(keys.map(key => [key, 0]));
  if (from === to) {
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, ...emptyTotals() }));
    for (const row of sessions) {
      if (row.personal) continue;
      const series = seriesFor(row);
      for (const { hour, elapsed } of hourlySlices(row)) hours[hour][series] += elapsed;
    }
    return hours;
  }

  const days = daysInRange(from, to);
  const width = Math.ceil(days / 28);
  const buckets = Array.from({ length: Math.ceil(days / width) }, (_, index) => ({
    from: offsetDay(from, index * width),
    to: offsetDay(from, Math.min(days, (index + 1) * width) - 1),
    ...emptyTotals(),
  }));
  for (const row of sessions) {
    if (row.personal) continue;
    const index = Math.floor((daysInRange(from, row.day) - 1) / width);
    const bucket = buckets[index];
    if (bucket && throughDay(row) <= bucket.to) bucket[seriesFor(row)] += elapsedOf(row);
  }
  return buckets;
}

export function matchesBucket(row, bucket) {
  if (!bucket) return true;
  if (bucket.hour === undefined) return row.day >= bucket.from && throughDay(row) <= bucket.to;

  for (const { hour } of hourlySlices(row)) if (hour === bucket.hour) return true;
  return false;
}
