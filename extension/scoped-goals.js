import { sessionCategory } from "./preferences.js";
import { matchesHost, minutes } from "./organize.js";
import { weekStart } from "./schedule.js";
import { localDay, phaseOf } from "./tracking.js";

export function scopedGoalProgress(at, rows, settings) {
  const today = localDay(at);
  const firstDay = weekStart(today, settings.totalsWeeks);
  const active = rows.filter(row => !row.personal && phaseOf(row) === "work");
  return settings.scopedGoals.map(goal => {
    const start = goal.period === "week" ? firstDay : today;
    const elapsed = active.reduce((sum, row) => {
      if (row.day < start || row.day > today) return sum;
      const matches = goal.scope === "site" ? matchesHost(row.site, goal.name)
        : sessionCategory(row, settings.categories).toLowerCase() === goal.name.toLowerCase();
      return matches ? sum + row.end - row.start : sum;
    }, 0);
    return { ...goal, elapsed, reached: elapsed >= goal.minutes * minutes,
      key: [start, goal.period, goal.scope, goal.name.toLowerCase(), goal.minutes, goal.limit].join("/") };
  });
}
