import { localDay, offsetDay } from "./tracking.js";

export const isClockTime = value => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

export function atLocalTime(day, time) {
  return new Date(`${day}T${time}:00`).getTime();
}

export function scheduleSlots(schedule) {
  return schedule?.windows ?? schedule?.days.map(day => ({
    day, start: schedule.start, end: schedule.end,
  })) ?? [];
}

export function trackingWindow(at, schedule, overrideUntil = 0) {
  if (!schedule) return { open: true, until: Infinity };
  const slots = scheduleSlots(schedule);
  const today = localDay(at);
  const horizon = new Date(at);
  horizon.setDate(horizon.getDate() + 7);
  let until = overrideUntil > at ? overrideUntil : 0;
  let nextStart;
  const intervals = [];
  for (let offset = -1; offset <= 7; offset += 1) {
    const day = offsetDay(today, offset);
    const weekday = new Date(`${day}T12:00:00`).getDay();
    for (const slot of slots) {
      if (slot.day !== weekday) continue;
      const start = atLocalTime(day, slot.start);
      const endDay = slot.end <= slot.start ? offsetDay(day, 1) : day;
      const end = atLocalTime(endDay, slot.end);
      if (end > at && end > start) intervals.push({ start, end });
    }
  }
  intervals.sort((a, b) => a.start - b.start);
  for (const { start, end } of intervals) {
    if (start > Math.max(at, until)) {
      nextStart = start;
      break;
    }
    until = Math.max(until, end);
  }
  if (!nextStart && until >= horizon.getTime()) until = Infinity;
  return { open: until > at, until, nextStart };
}

export function backupDueAt(reminder) {
  return reminder ? atLocalTime(offsetDay(reminder.since, reminder.days), reminder.time) : null;
}

export function weekStart(day) {
  const weekday = new Date(`${day}T12:00:00`).getDay();
  return offsetDay(day, -((weekday + 6) % 7));
}
