import { localDay, offsetDay } from "./tracking.js";
import { readTotalsWeeks, totalsWeek } from "./totals-weeks.js";

export const isClockTime = value => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export function atLocalTime(day, time) {
  return new Date(`${day}T${time}:00`).getTime();
}

export function scheduleSlots(schedule) {
  return schedule?.windows ?? schedule?.days.map(day => ({
    day, start: schedule.start, end: schedule.end,
  })) ?? [];
}

// Include yesterday's overnight shift and the next occurrence of each weekday.
// Clip elapsed time and merge overlaps so the tracker and forecast agree.
export function upcomingWindows(at, schedule, overrideUntil = 0) {
  if (!schedule) return [{ start: at, end: Infinity }];
  const slots = scheduleSlots(schedule);
  const today = localDay(at);
  const intervals = overrideUntil > at ? [{ start: at, end: overrideUntil }] : [];
  for (let offset = -1; offset <= 7; offset += 1) {
    const day = offsetDay(today, offset);
    const weekday = new Date(`${day}T12:00:00`).getDay();
    for (const slot of slots) {
      if (slot.day !== weekday) continue;
      const start = atLocalTime(day, slot.start);
      const endDay = slot.end <= slot.start ? offsetDay(day, 1) : day;
      const end = atLocalTime(endDay, slot.end);
      if (end > at && end > start) intervals.push({ start: Math.max(start, at), end });
    }
  }
  intervals.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const interval of intervals) {
    const last = merged.at(-1);
    if (last && last.end >= interval.start) last.end = Math.max(last.end, interval.end);
    else merged.push(interval);
  }
  return merged;
}

export function trackingWindow(at, schedule, overrideUntil = 0) {
  if (!schedule) return { open: true, until: Infinity };
  const [first, second] = upcomingWindows(at, schedule, overrideUntil);
  if (first?.start !== at) return { open: false, until: 0, nextStart: first?.start };
  let until = first.end;
  const nextStart = second?.start;
  const horizon = new Date(at);
  horizon.setDate(horizon.getDate() + 7);
  if (!nextStart && until >= horizon.getTime()) until = Infinity;
  return { open: until > at, until, nextStart };
}

export function backupDueAt(reminder) {
  return reminder ? atLocalTime(offsetDay(reminder.since, reminder.days), reminder.time) : null;
}

export function weekStart(day, rules) {
  return totalsWeek(day, readTotalsWeeks(rules)).from;
}
