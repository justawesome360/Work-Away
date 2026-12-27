import { hourlySlices } from "./analytics.js";
import { elapsedOf, hasDuration, hasTimes, phaseOf } from "./tracking.js";

export const weekdayOf = day => new Date(day + "T12:00:00Z").getUTCDay();

export function activeHours(sessions) {
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const row of sessions) {
    const hours = heat[weekdayOf(row.day)];
    for (const { hour, elapsed } of hourlySlices(row)) hours[hour] += elapsed;
  }
  return heat;
}

export function rankTabTitles(sessions) {
  const titles = new Map();
  for (const row of sessions) {
    const { tabTitle, site } = row;
    if (!tabTitle || !hasDuration(row)) continue;
    const key = JSON.stringify([site, tabTitle]);
    const group = titles.get(key) ?? { name: tabTitle, site, elapsed: 0 };
    group.elapsed += elapsedOf(row);
    titles.set(key, group);
  }
  return [...titles.values()].sort((a, b) => b.elapsed - a.elapsed || a.name.localeCompare(b.name));
}

const lengthBins = [
  { label: "< 1m", from: 0, to: 60_000 },
  { label: "1–5m", from: 60_000, to: 300_000 },
  { label: "5–15m", from: 300_000, to: 900_000 },
  { label: "15–30m", from: 900_000, to: 1_800_000 },
  { label: "30–60m", from: 1_800_000, to: 3_600_000 },
  { label: "1h+", from: 3_600_000, to: Infinity },
];

export function matchesLength(row, bin) {
  if (!hasTimes(row)) return false;
  const elapsed = elapsedOf(row);
  return bin.from <= elapsed && elapsed < bin.to;
}

export function sessionLengths(sessions) {
  const bins = lengthBins.map(bin => ({ ...bin, count: 0 }));
  for (const row of sessions.filter(hasTimes)) bins.find(bin => matchesLength(row, bin)).count += 1;
  return bins;
}

export function leadingGroups(groups, limit, other) {
  const leaders = groups.slice(0, limit);
  if (groups.length > limit) {
    leaders.push({ name: other, elapsed: groups.slice(limit).reduce((sum, group) => sum + group.elapsed, 0) });
  }
  return leaders;
}

export function sessionsOnDay(sessions, day) {
  const rows = sessions.filter(row => row.day === day && hasTimes(row));
  const lanes = { work: [], pause: [], idle: [] };
  let end = -Infinity;
  for (const row of rows) {
    lanes[phaseOf(row)].push(row);
    end = Math.max(end, row.end);
  }
  return { lanes, start: rows[0]?.start, end };
}
