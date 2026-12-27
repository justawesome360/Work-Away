import { breakTypeAt } from "./organize.js";

const MAX_UNOBSERVED_MS = 6 * 60 * 1000;
export const INPUT_IDLE_SECONDS = 15;

export function readTabTitle(value) {
  return typeof value === "string" ? value.trim().slice(0, 512) || undefined : undefined;
}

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

export function monthEnd(day, offset = 0) {
  const date = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset + 1, 0);
  return date.toISOString().slice(0, 10);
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

export const hasDuration = row => row.noDuration !== true;
export const hasTimes = row => hasDuration(row) && row.durationMs === undefined;
export const elapsedOf = row => hasDuration(row) ? (row.durationMs ?? row.end - row.start) : 0;
export const throughDay = row => row.through ?? row.day;

export function recordedSession(session) {
  if (!session.recording) return session;
  const { recording, start, end, ...row } = session;
  if (recording === "duration") return { ...row, durationMs: end - start };
  return { ...row, noDuration: true, ...(recording === "start" ? { start } : {}) };
}

export function hasPrivateTiming(state) {
  const quiet = state?.quiet;
  return Boolean(state?.visit?.recording || state?.recentVisits?.some(row => row.recording)
    || quiet?.recording || quiet?.graceVisit?.recording || quiet?.workVisits?.some(row => row.recording));
}

function updateSegment(changes, segment, previousEnd, end) {
  if (previousEnd === end) return;
  const lastDay = localDay(Math.max(previousEnd, end) - 1);
  for (let day = localDay(Math.min(previousEnd, end)); day <= lastDay; day = offsetDay(day, 1)) {
    const start = Math.max(segment.start, new Date(`${day}T00:00:00`).getTime());
    const stop = Math.min(end, new Date(`${offsetDay(day, 1)}T00:00:00`).getTime());
    const { labels, omitBreakName, ...row } = segment;
    changes.push({ ...row, day, start, end: stop });
  }
}

function clearProvisional(changes, quiet, checkedAt) {
  if (checkedAt <= quiet.start) return;
  const lastDay = localDay(checkedAt - 1);
  for (let day = localDay(quiet.start); day <= lastDay; day = offsetDay(day, 1)) {
    changes.push({ ...quiet, day, start: 0, end: 0 });
  }
}

function addBreak(changes, quiet, kind, start, end, id = quiet.id) {
  if (end <= start) return;
  const breakType = breakTypeAt(quiet.tiers, end - start);
  updateSegment(changes, { site: quiet.site, start, id, kind, ...(breakType ? { breakType } : {}),
    ...(quiet.recording ? { recording: quiet.recording } : {}),
    ...(quiet.web ? { web: true } : {}),
    ...(quiet.category ? { category: quiet.category } : {}),
    ...(quiet.hideCategory ? { hideCategory: true } : {}),
    ...(quiet.personal ? { personal: true } : {}) }, start, end);
}

function finishQuiet(changes, quiet, end) {
  const limit = quiet.skipAt ?? Infinity;
  if (quiet.wholeGap) {
    if (end > limit) return;
    if (quiet.workUntil !== undefined && end < quiet.workUntil) {
      // Restore the original visit(s), including titles and labels. They were
      // shortened when inactivity was detected and might span midnight.
      for (const [index, visit] of quiet.workVisits.entries()) {
        const previousEnd = Math.min(visit.end, Math.max(visit.start, quiet.start));
        const restoredEnd = index === quiet.workVisits.length - 1 ? end : visit.end;
        updateSegment(changes, visit, previousEnd, restoredEnd);
      }
    } else {
      addBreak(changes, quiet, end < quiet.until ? "pause" : "idle", quiet.start, end);
    }
  } else if (quiet.workUntil !== undefined) {
    // Finish an in-progress gap recorded by an older version using the rules
    // that were in effect when it started.
    const stop = Math.min(end, limit);
    addBreak(changes, quiet, "pause", quiet.workUntil, Math.min(stop, quiet.until));
    addBreak(changes, quiet, "idle", quiet.until, stop, `${quiet.id}-idle`);
  } else if (end < limit) {
    addBreak(changes, quiet, end < quiet.until ? "pause" : "idle", quiet.start, end);
  }
}

export function advance(previous, sample, browserId) {
  const { at, site, tabTitle, status, quietSince, pauseMinutes, idleGraceMinutes, idleMaxMinutes,
    labels, breakTiers, recording, omitBreakName } = sample;
  const sameSession = previous?.browserId === browserId && at >= previous.checkedAt;
  const prior = sameSession && (previous.quiet || canContinue(previous, browserId, at))
    ? previous : null;
  const working = prior?.visit;
  const earlierVisits = prior?.recentVisits ?? [];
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
    const start = Math.max(earlierVisits[0]?.start ?? working.start, Math.min(quietSince ?? at, at));
    const workUntil = start + (idleGraceMinutes ?? 0) * 60_000;
    // A title or site can change during the idle detection delay. Attribute
    // the break to the activity at its start, not a later background update.
    const origin = earlierVisits.find(visit => visit.end > start) ?? working;
    quiet = {
      start, until: start + pauseMinutes * 60_000, site: origin.site, wholeGap: true,
      ...(origin.recording ? { recording: origin.recording } : {}),
      ...(origin.web ? { web: true } : {}),
      ...(origin.category ? { category: origin.category } : {}),
      ...(origin.hideCategory ? { hideCategory: true } : {}),
      ...(origin.personal ? { personal: true } : {}),
      ...(idleGraceMinutes ? { workUntil, workVisits: [...earlierVisits, working] } : {}),
      ...(idleMaxMinutes ? { skipAt: start + idleMaxMinutes * 60_000 } : {}),
      id: crypto.randomUUID(), pending: true, ...(!origin.omitBreakName && breakTiers?.length ? { tiers: breakTiers } : {}),
    };
    for (const visit of earlierVisits) {
      if (visit.end > start) updateSegment(changes, visit, visit.end, Math.max(visit.start, start));
    }
    updateSegment(changes, working, working.end, Math.max(working.start, start));
  } else if (working) {
    updateSegment(changes, working, working.end, at);
  } else if (!quiet?.wholeGap && quiet?.graceVisit && prior.checkedAt < quiet.workUntil) {
    updateSegment(changes, quiet.graceVisit, prior.checkedAt, Math.min(at, quiet.workUntil));
  }

  if (quiet && !away) {
    finishQuiet(changes, quiet, at);
    quiet = null;
  }

  let visit = null;
  let recentVisits = [];
  if (status === "tracking") {
    const sameVisit = working && working.site === site && working.tabTitle === tabTitle
      && working.recording === recording && working.omitBreakName === omitBreakName
      && JSON.stringify(working.labels) === JSON.stringify(labels);
    if (working) {
      // Keep recent title transitions available for the idle timer's backdating.
      const cutoff = at - (INPUT_IDLE_SECONDS + 1) * 1000;
      recentVisits = earlierVisits.filter(row => row.end > cutoff);
      if (!sameVisit && working.start < at) recentVisits.push({ ...working, end: at });
    }
    visit = sameVisit
      ? { ...working, end: at }
      : { id: crypto.randomUUID(), site, start: at, end: at, kind: "work", ...labels,
        ...(labels ? { labels } : {}), ...(tabTitle ? { tabTitle } : {}),
        ...(recording ? { recording } : {}), ...(omitBreakName ? { omitBreakName } : {}) };
  }
  const phase = quiet ? "break" : status;
  const state = { browserId, checkedAt: at, status: phase, visit, quiet };
  if (recentVisits.length) state.recentVisits = recentVisits;
  return { state, changes };
}
