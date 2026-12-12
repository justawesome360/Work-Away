import { trackingWindow, weekStart } from "./schedule.js";
import { localDay, offsetDay, phaseOf } from "./tracking.js";

// General work goals can include short breaks. Site and category goals always
// measure active work, even when the two kinds of goals share a report.
export function workProgress(at, rows, settings) {
  const today = localDay(at);
  const monday = weekStart(today);
  let daily = 0;
  let weekly = 0;
  for (const row of rows) {
    if (row.day < monday || row.day > today) continue;
    const phase = phaseOf(row);
    if (phase !== "work" && !(settings.goalShortIdle && phase === "pause")) continue;
    const elapsed = row.end - row.start;
    weekly += elapsed;
    if (row.day === today) daily += elapsed;
  }
  return { daily, weekly };
}

// Only project uninterrupted work inside the current tracking window. An open
// offline clock and a pending break can still change the recorded total.
export function finishEstimate(remaining, { observedAt: at, preferences, offlineClock, status }) {
  if (remaining <= 0 || offlineClock || preferences.paused || status === "break") return null;
  const window = trackingWindow(at, preferences.schedule, preferences.overrideUntil);
  const midnight = Date.parse(offsetDay(localDay(at), 1) + "T00:00:00");
  const finish = at + remaining;
  if (!window.open || finish >= midnight || finish > window.until) return null;
  return finish;
}
