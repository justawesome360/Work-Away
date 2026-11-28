import { daysInRange, offsetDay, phaseOf } from "./tracking.js";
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
    const phase = phaseOf(session);
    const elapsed = session.end - session.start;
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

export function workByCategory(sessions, rules) {
  const groups = new Map();
  for (const row of sessions) {
    if (phaseOf(row) !== "work") continue;
    const name = sessionCategory(row, rules);
    const key = categoryKey(name);
    const group = groups.get(key) ?? { key, name: name || "Uncategorized", elapsed: 0 };
    group.elapsed += row.end - row.start;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.elapsed - a.elapsed || a.name.localeCompare(b.name));
}

const emptyTotals = () => ({ work: 0, pause: 0, idle: 0 });

export function activityBuckets(sessions, from, to) {
  if (from === to) {
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, ...emptyTotals() }));
    for (const row of sessions) {
      for (let at = row.start; at < row.end;) {
        const date = new Date(at);
        const offset = ((date.getMinutes() * 60 + date.getSeconds()) * 1000) + date.getMilliseconds();
        const next = Math.min(row.end, at + 3_600_000 - offset);
        hours[date.getHours()][phaseOf(row)] += next - at;
        at = next;
      }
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
    const index = Math.floor((daysInRange(from, row.day) - 1) / width);
    const bucket = buckets[index];
    if (bucket) bucket[phaseOf(row)] += row.end - row.start;
  }
  return buckets;
}

export function matchesBucket(row, bucket) {
  if (!bucket) return true;
  if (bucket.hour === undefined) return row.day >= bucket.from && row.day <= bucket.to;

  for (let at = row.start; at < row.end;) {
    const date = new Date(at);
    if (date.getHours() === bucket.hour) return true;
    const offset = ((date.getMinutes() * 60 + date.getSeconds()) * 1000) + date.getMilliseconds();
    at += 3_600_000 - offset;
  }
  return false;
}
