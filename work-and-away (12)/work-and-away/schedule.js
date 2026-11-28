import { localDay, offsetDay } from "./tracking.js";

export const isClockTime = value => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export function atLocalTime(day, time) {
  return new Date(`${day}T${time}:00`).getTime();
}

export function trackingWindow(at, schedule, overrideUntil = 0) {
  if (!schedule) return { open: true, until: Infinity };
  if (schedule.days.length === 7 && schedule.start === schedule.end) return { open: true, until: Infinity };
  const today = localDay(at);
  let until = overrideUntil > at ? overrideUntil : 0;
  let nextStart;
  for (let offset = -1; offset <= 7; offset += 1) {
    const day = offsetDay(today, offset);
    const noon = new Date(`${day}T12:00:00`);
    if (!schedule.days.includes(noon.getDay())) continue;
    const start = atLocalTime(day, schedule.start);
    const endDay = schedule.end <= schedule.start ? offsetDay(day, 1) : day;
    const end = atLocalTime(endDay, schedule.end);
    if (end <= at || end <= start) continue;
    if (start > Math.max(at, until)) {
      nextStart = start;
      break;
    }
    until = Math.max(until, end);
  }
  return { open: until > at, until, nextStart };
}

export function backupDueAt(reminder) {
  return reminder ? atLocalTime(offsetDay(reminder.since, reminder.days), reminder.time) : null;
}

export function weekStart(day) {
  const weekday = new Date(`${day}T12:00:00`).getDay();
  return offsetDay(day, -((weekday + 6) % 7));
}
