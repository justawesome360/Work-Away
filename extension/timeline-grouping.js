import { phaseOf } from "./tracking.js";

const websites = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

export function combineTimelineSessions(rows, byTitle) {
  const entries = [];
  const groups = new Map();
  for (const row of rows) {
    if (phaseOf(row) !== "work" || !row.site || (byTitle && !row.tabTitle)) {
      entries.push(row);
      continue;
    }
    const title = byTitle ? row.tabTitle : "";
    const key = JSON.stringify([row.site, title, Boolean(row.personal)]);
    let group = groups.get(key);
    if (!group) {
      group = {
        personal: Boolean(row.personal),
        site: row.site, title, start: row.start, end: row.end, latestStart: row.start,
        day: row.day, lastDay: row.day, elapsed: 0, members: [],
      };
      groups.set(key, group);
      entries.push(group);
    }
    group.start = Math.min(group.start, row.start);
    group.end = Math.max(group.end, row.end);
    group.latestStart = Math.max(group.latestStart, row.start);
    if (row.day < group.day) group.day = row.day;
    if (row.day > group.lastDay) group.lastDay = row.day;
    group.elapsed += row.end - row.start;
    group.members.push(row);
  }
  return entries.map(entry => entry.members?.length === 1 ? entry.members[0] : entry);
}

export function sortTimeline(entries, sort) {
  const newest = (a, b) => (b.latestStart ?? b.start) - (a.latestStart ?? a.start) || b.end - a.end || b.start - a.start;
  const elapsed = entry => entry.elapsed ?? entry.end - entry.start;
  if (sort === "shortest") return entries.sort((a, b) => elapsed(a) - elapsed(b) || newest(a, b));
  if (sort === "longest") return entries.sort((a, b) => elapsed(b) - elapsed(a) || newest(a, b));
  if (sort === "oldest") return entries.sort((a, b) => a.start - b.start || a.end - b.end);
  if (sort === "site-asc" || sort === "site-desc") {
    const direction = sort === "site-asc" ? 1 : -1;
    return entries.sort((a, b) => {
      const first = phaseOf(a) === "work" && a.site;
      const second = phaseOf(b) === "work" && b.site;
      if (!first || !second) return Number(!first) - Number(!second) || newest(a, b);
      return direction * websites.compare(first, second) || newest(a, b);
    });
  }
  return entries.sort(newest);
}
