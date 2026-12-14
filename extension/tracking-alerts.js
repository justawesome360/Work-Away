import { localDay, offsetDay } from "./tracking.js";

export const WARNING_ALARM = "short-idle-warning";
export const RESUME_ALARM = "resume-tracking";

export function pauseUntil(choice, now) {
  if (choice === "tomorrow") return Date.parse(offsetDay(localDay(now), 1) + "T00:00:00");
  if (choice === "15" || choice === "60") return now + Number(choice) * 60_000;
  return 0;
}

export function resumeDue(settings, at) {
  return Boolean(settings.paused && settings.pausedUntil && settings.pausedUntil <= at);
}

// Use the gap's own cutoff, even if the user has since changed their limits.
export function warningTime(gap, lead, at) {
  if (!gap || gap.personal || gap.warned || !lead || at >= gap.until ||
      gap.workUntil >= gap.until || gap.skipAt < gap.until) return 0;
  const when = gap.until - lead * 60_000;
  return when > gap.start ? when : 0;
}

const deadlines = new Map();
async function schedule(name, when) {
  if (deadlines.get(name) === when) return;
  if (when) await chrome.alarms.create(name, { when });
  else await chrome.alarms.clear(name);
  deadlines.set(name, when);
}

export async function syncTrackingAlerts(state, preferences, at) {
  const when = warningTime(state.quiet, preferences.breakWarningMinutes, at);
  await Promise.all([
    schedule(WARNING_ALARM, when > at ? when : 0),
    schedule(RESUME_ALARM, preferences.pausedUntil || 0),
  ]);
}
