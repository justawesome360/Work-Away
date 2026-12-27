import { hourlySlices } from "./analytics.js";
import { minutes } from "./organize.js";
import { elapsedOf, hasTimes, localDay, offsetDay, phaseOf, throughDay } from "./tracking.js";

// Reports supply the effective timeline in chronological order, after edits
// and overlapping device activity have been resolved.
export function productivityPatterns(rows) {
  const hours = Array(24).fill(0);
  let active = 0;
  let web = 0;
  let timed = 0;
  let switches = 0;
  let blocks = 0;
  let longest = 0;
  let stretch = 0;
  let previous;
  for (const row of rows) {
    if (row.personal || phaseOf(row) !== "work") {
      previous = undefined;
      continue;
    }
    const elapsed = elapsedOf(row);
    active += elapsed;
    if (!hasTimes(row)) continue;
    timed += elapsed;
    if (row.site) web += elapsed;
    if (previous?.end !== row.start) {
      blocks += 1;
      stretch = 0;
    } else if (row.site && previous.site && row.site !== previous.site) {
      switches += 1;
    }
    stretch += elapsed;
    longest = Math.max(longest, stretch);
    for (const { hour, elapsed } of hourlySlices(row)) hours[hour] += elapsed;
    previous = row;
  }
  return {
    hours, active, web, switches, blocks, longest,
    average: blocks ? timed / blocks : 0,
    perHour: web ? switches * 60 * minutes / web : 0,
  };
}

function replay(length, { idleGraceMinutes, idleMinutes, idleMaxMinutes }) {
  if (idleMaxMinutes && length > idleMaxMinutes * minutes) return "skipped";
  if (length < idleGraceMinutes * minutes) return "work";
  return length < idleMinutes * minutes ? "pause" : "idle";
}

// Load an extra day at each edge so a break crossing midnight is classified
// once by its full length. Only time inside the selected dates contributes.
export function previewRange(from, to) {
  return {
    from: from === "0001-01-01" ? from : offsetDay(from, -1),
    to: offsetDay(to, 1),
  };
}

export function idlePreview(rows, limits, from, to) {
  const range = previewRange(from, to);
  const start = Date.parse(range.from + "T00:00:00");
  const end = Date.parse(offsetDay(range.to, 1) + "T00:00:00");
  const recorded = { work: 0, pause: 0, idle: 0, skipped: 0 };
  const simulated = { ...recorded };
  const gaps = new Map();
  let reviewed = 0;
  let changed = 0;
  let incomplete = 0;
  for (const row of rows) {
    if (row.personal) continue;
    const phase = phaseOf(row);
    const day = row.day ?? localDay(row.start);
    const counted = day >= from && throughDay(row) <= to ? elapsedOf(row) : 0;
    recorded[phase] += counted;
    if (phase === "work" || !hasTimes(row) || row.entryStart !== undefined) {
      simulated[phase] += counted;
      continue;
    }
    const gap = gaps.get(row.id) ?? { start: row.start, end: row.start, phase, counted: 0 };
    // A correction or sync can split an automatic break into fragments.
    if (gap.end !== row.start) gap.split = true;
    gap.end = row.end;
    gap.counted += counted;
    gaps.set(row.id, gap);
  }
  for (const gap of gaps.values()) {
    if (!gap.counted) continue;
    if (gap.split || gap.start <= start || gap.end >= end) {
      simulated[gap.phase] += gap.counted;
      incomplete += 1;
      continue;
    }
    const phase = replay(gap.end - gap.start, limits);
    simulated[phase] += gap.counted;
    reviewed += 1;
    if (phase !== gap.phase) changed += 1;
  }
  for (const totals of [recorded, simulated]) totals.total = totals.work + totals.pause;
  return { recorded, simulated, reviewed, changed, incomplete };
}
