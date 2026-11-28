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

function clearProvisional(changes, quiet, checkedAt) {
  if (checkedAt <= quiet.start) return;
  const lastDay = localDay(checkedAt - 1);
  for (let day = localDay(quiet.start); day <= lastDay; day = offsetDay(day, 1)) {
    changes.push({ ...quiet, day, start: 0, end: 0 });
  }
}

function finishQuiet(changes, quiet, end) {
  const kind = end < quiet.until ? "pause" : "idle";
  updateSegment(changes, { site: quiet.site, start: quiet.start, id: quiet.id, kind }, quiet.start, end);
}

export function advance(previous, sample, browserId) {
  const { at, site, status, quietSince, pauseMinutes } = sample;
  const sameSession = previous?.browserId === browserId && at >= previous.checkedAt;
  const prior = sameSession && (previous.quiet || canContinue(previous, browserId, at))
    ? previous : null;
  const working = prior?.visit;
  const away = status === "unfocused" || status === "idle" || status === "locked";
  let quiet = prior?.quiet ? { ...prior.quiet } : null;
  const changes = [];

  if (!sameSession && previous?.quiet) {
    if (!previous.quiet.pending) clearProvisional(changes, previous.quiet, previous.checkedAt);
    finishQuiet(changes, previous.quiet, previous.checkedAt);
  }

  // Older versions recorded a provisional break. Remove it until the break ends.
  if (quiet && !quiet.pending) {
    clearProvisional(changes, quiet, prior.checkedAt);
    quiet.pending = true;
  }

  if (working && away) {
    const start = Math.max(working.start, Math.min(quietSince ?? at, at));
    quiet = {
      start, until: start + pauseMinutes * 60_000, site: working.site,
      id: crypto.randomUUID(), pending: true,
    };
    updateSegment(changes, working, working.end, start);
  } else if (working) {
    updateSegment(changes, working, working.end, at);
  }

  if (quiet && !away) {
    finishQuiet(changes, quiet, at);
    quiet = null;
  }

  let visit = null;
  if (status === "tracking") {
    visit = working?.site === site
      ? { ...working, end: at }
      : { id: crypto.randomUUID(), site, start: at, end: at, kind: "work" };
  }
  const phase = quiet ? "break" : status;
  return { state: { browserId, checkedAt: at, status: phase, visit, quiet }, changes };
}
