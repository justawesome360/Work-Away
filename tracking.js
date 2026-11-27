const MAX_UNOBSERVED_MS = 6 * 60 * 1000;

export function localDay(timestamp = Date.now()) {
  const date = new Date(timestamp);
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function offsetDay(day, offset) {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + offset);
  return localDay(date);
}

export function isDay(day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function daysInRange(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
}

export function canContinue(previous, browserId, at) {
  return previous?.browserId === browserId
    && at >= previous.checkedAt
    && at - previous.checkedAt <= MAX_UNOBSERVED_MS;
}

export function phaseOf(session) {
  return session.kind ?? "work";
}

function updateSegment(changes, segment, previousEnd, end) {
  if (previousEnd === end) return;
  const lastDay = localDay(Math.max(previousEnd, end) - 1);
  for (let day = localDay(Math.min(previousEnd, end)); day <= lastDay; day = offsetDay(day, 1)) {
    const start = Math.max(segment.start, new Date(`${day}T00:00:00`).getTime());
    const stop = Math.min(end, new Date(`${offsetDay(day, 1)}T00:00:00`).getTime());
    changes.push({ ...segment, day, start, end: stop });
  }
}

function recordQuiet(changes, quiet, previousEnd, end) {
  const { start, until, site, id } = quiet;
  const kind = end < until ? "pause" : "idle";
  // Reclassify any checkpoints already written for this break, across midnight if needed.
  const rewriteFrom = previousEnd < until && kind === "idle" ? start : previousEnd;
  updateSegment(changes, { site, start, id, kind }, rewriteFrom, end);
}

export function advance(previous, sample, browserId) {
  const { at, site, status, quietSince, pauseMinutes } = sample;
  const prior = canContinue(previous, browserId, at) ? previous : null;
  const working = prior?.visit;
  const stillQuiet = status === "idle" || status === "locked";
  let quiet = prior?.quiet ?? null;
  const changes = [];

  if (quiet) recordQuiet(changes, quiet, prior.checkedAt, at);

  if (working && stillQuiet) {
    const start = Math.max(working.start, Math.min(quietSince ?? at, at));
    const allowance = status === "locked" ? 0 : pauseMinutes * 60_000;
    quiet = {
      start, until: start + allowance, site: working.site,
      id: crypto.randomUUID(),
    };
    updateSegment(changes, working, working.end, start);
    recordQuiet(changes, quiet, start, at);
  } else if (working) {
    updateSegment(changes, working, working.end, at);
  }

  if (!stillQuiet) quiet = null;
  let visit = null;
  if (status === "tracking") {
    visit = working?.site === site
      ? { ...working, end: at }
      : { id: crypto.randomUUID(), site, start: at, end: at, kind: "work" };
  }
  const phase = quiet ? (at < quiet.until ? "pause" : "idle") : status;
  return { state: { browserId, checkedAt: at, status: phase, visit, quiet }, changes };
}
