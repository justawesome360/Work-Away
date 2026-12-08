export const FIRST_DAY = "0001-01-01";
const dayMs = 86_400_000;
const midnight = day => Date.parse(`${day}T00:00:00Z`);
const isoDay = date => date.toISOString().slice(0, 10);

export function shiftDate(day, days) {
  return isoDay(new Date(midnight(day) + days * dayMs));
}

export function readTotalsWeeks(value) {
  const { mode, weekday, monthDay } = value ?? {};
  return {
    mode: mode === "month" ? "month" : "weekday",
    weekday: Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 ? weekday : 1,
    monthDay: Number.isInteger(monthDay) && monthDay >= 1 && monthDay <= 31 ? monthDay : 1,
  };
}

function monthAnchor(day, offset, monthDay) {
  const date = new Date(midnight(`${day.slice(0, 7)}-01`));
  date.setUTCMonth(date.getUTCMonth() + offset + 1, 0);
  date.setUTCDate(Math.min(date.getUTCDate(), monthDay));
  return isoDay(date);
}

export function totalsWeek(day, rules) {
  if (rules.mode === "weekday") {
    const weekday = new Date(midnight(day)).getUTCDay();
    const from = shiftDate(day, -((weekday - rules.weekday + 7) % 7));
    return { from: from < FIRST_DAY ? FIRST_DAY : from, to: shiftDate(from, 6) };
  }
  const anchor = monthAnchor(day, 0, rules.monthDay);
  const beforeAnchor = day < anchor;
  const start = beforeAnchor ? monthAnchor(day, -1, rules.monthDay) : anchor;
  const next = beforeAnchor ? anchor : monthAnchor(day, 1, rules.monthDay);
  const elapsedDays = (midnight(day) - midnight(start)) / dayMs;
  const from = shiftDate(start, Math.floor(elapsedDays / 7) * 7);
  const last = shiftDate(from, 6);
  return { from: from < FIRST_DAY ? FIRST_DAY : from, to: last < next ? last : shiftDate(next, -1) };
}
