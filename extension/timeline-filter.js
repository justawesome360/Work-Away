import { categoryKey } from "./analytics.js";
import { sessionCategory } from "./preferences.js";
import { phaseOf } from "./tracking.js";

export function filterSessions(sessions, preferences, filters) {
  const { site, phase, category, project, tag, chart } = filters;
  const query = site ? "" : filters.search.trim().toLowerCase();
  return sessions.filter(row => {
    if (phase !== "all" && phaseOf(row) !== phase) return false;
    if (site && row.site !== site) return false;
    if (project && row.project?.toLowerCase() !== project) return false;
    if (tag && !row.tags?.some(value => value.toLowerCase() === tag)) return false;
    if (chart && !chart.matches(row, preferences.categories)) return false;
    if (!category && !query) return true;
    const name = sessionCategory(row, preferences.categories);
    if (category && categoryKey(name) !== category) return false;
    if (!query) return true;
    const fields = [row.site, row.app, row.label, row.note, row.project, row.breakType, name,
      ...(row.tags ?? [])];
    if (preferences.showTabTitles) fields.push(row.tabTitle);
    return fields.some(value => value?.toLowerCase().includes(query));
  });
}
