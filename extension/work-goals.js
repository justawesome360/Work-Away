import { minutes } from "./organize.js";
import { atLocalTime, trackingWindow, upcomingWindows, weekStart } from "./schedule.js";
import { readTotalsWeeks, totalsWeek } from "./totals-weeks.js";
import { daysInRange, localDay, offsetDay, phaseOf, elapsedOf, throughDay } from "./tracking.js";

// General work goals can include short breaks. Site and category goals always
// measure active work, even when the two kinds of goals share a report.
export function workProgress(at, rows, settings) {
  const today = localDay(at);
  const firstDay = weekStart(today, settings.totalsWeeks);
  let daily = 0;
  let weekly = 0;
  for (const row of rows) {
    if (row.personal || row.day < firstDay || throughDay(row) > today) continue;
    const phase = phaseOf(row);
    if (phase !== "work" && !(settings.goalShortIdle && phase === "pause")) continue;
    const elapsed = elapsedOf(row);
    weekly += elapsed;
    if (row.day === today) daily += elapsed;
  }
  return { daily, weekly };
}

// Only project uninterrupted work inside the current tracking window. An open
// offline clock and a pending break can still change the recorded total.
export function finishEstimate(remaining, { observedAt: at, preferences, offlineClock, status, personal }) {
  if (remaining <= 0 || offlineClock || preferences.paused || personal || status === "break") return null;
  const window = trackingWindow(at, preferences.schedule, preferences.overrideUntil);
  const midnight = Date.parse(offsetDay(localDay(at), 1) + "T00:00:00");
  const finish = at + remaining;
  if (!window.open || finish >= midnight || finish > window.until) return null;
  return finish;
}

const finishClock = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });

function timeLeft(ms) {
  const count = Math.ceil(ms / minutes);
  const hours = Math.floor(count / 60);
  if (!hours) return `${count}m`;
  return count % 60 ? `${hours}h ${count % 60}m` : `${hours}h`;
}

// Consume the remaining work in chronological order. Use real elapsed time,
// including on a daylight saving transition, and never spill into a new week.
export function weeklyForecast({ observedAt: at, preferences, goals, status, offlineClock, personal }) {
  const { weeklyGoal, schedule, overrideUntil, paused, pausedUntil, totalsWeeks } = preferences;
  if (!weeklyGoal || !goals) return "";
  const remaining = weeklyGoal * minutes - goals.weekly;
  if (remaining <= 0) return "Weekly goal reached";
  if (offlineClock) return "Clock out to update the weekly estimate";
  if (personal) return "Weekly estimate updates after personal time";
  if (status === "break") return "Weekly estimate updates after this break";
  if (paused && !pausedUntil) return "Resume tracking for a weekly estimate";

  const { to } = totalsWeek(localDay(at), readTotalsWeeks(totalsWeeks));
  const cutoff = atLocalTime(offsetDay(to, 1), "00:00");
  const resume = paused ? Math.max(pausedUntil, at) : at;
  if (resume >= cutoff) return `${timeLeft(remaining)} left · Paused through week’s end`;
  if (remaining > cutoff - resume) {
    const available = Math.floor((cutoff - resume) / minutes) * minutes;
    return `${timeLeft(remaining)} left · Only ${available ? timeLeft(available) : "seconds"} before reset`;
  }

  // Without tracking hours, a daily pace is more useful than assuming the
  // user will work through the night.
  if (!schedule) {
    const days = daysInRange(localDay(resume), to);
    const deadline = weekday.format(cutoff - 1);
    return days === 1 ? `${timeLeft(remaining)} left by end of ${deadline}`
      : `${timeLeft(remaining / days)}/day on average through ${deadline}`;
  }

  let available = 0;
  let finish;
  const days = new Set();
  for (const window of upcomingWindows(resume, schedule, overrideUntil)) {
    if (window.start >= cutoff) break;
    const end = Math.min(window.end, cutoff);
    const span = end - window.start;
    if (finish === undefined && available + span >= remaining) finish = window.start + remaining - available;
    available += span;
    const last = localDay(end - 1);
    for (let day = localDay(window.start); day <= last; day = offsetDay(day, 1)) days.add(day);
  }
  if (!available) return `${timeLeft(remaining)} left · No more shifts this week`;
  if (finish === undefined) {
    const extra = remaining - available;
    return days.size === 1 ? `Need ${timeLeft(extra)} beyond scheduled hours`
      : `Need ${timeLeft(extra / days.size)} extra per day · ${days.size} workdays left`;
  }
  // Round the finish up and spare time down to avoid suggesting an early exit.
  const estimate = finishClock.format(Math.ceil(finish / minutes) * minutes);
  const spare = Math.floor((available - remaining) / minutes) * minutes;
  return spare ? `Finish ${estimate} · ${timeLeft(spare)} to spare` : `Finish ${estimate}`;
}
