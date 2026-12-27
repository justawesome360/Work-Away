import { sessionCategory } from "./preferences.js";
import { matchesHost, minutes } from "./organize.js";
import { weekStart } from "./schedule.js";
import { localDay, phaseOf, elapsedOf, throughDay } from "./tracking.js";

export function scopedGoalProgress(at, rows, settings) {
  const today = localDay(at);
  const firstDay = weekStart(today, settings.totalsWeeks);
  const active = rows.filter(row => !row.personal && phaseOf(row) === "work");
  return settings.scopedGoals.map(goal => {
    const start = goal.period === "week" ? firstDay : today;
    const elapsed = active.reduce((sum, row) => {
      if (row.day < start || throughDay(row) > today) return sum;
      const matches = goal.scope === "site" ? matchesHost(row.site, goal.name)
        : sessionCategory(row, settings.categories).toLowerCase() === goal.name.toLowerCase();
      return matches ? sum + elapsedOf(row) : sum;
    }, 0);
    return { ...goal, elapsed, reached: elapsed >= goal.minutes * minutes,
      key: [start, goal.period, goal.scope, goal.name.toLowerCase(), goal.minutes, goal.limit].join("/") };
  });
}
