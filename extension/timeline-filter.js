import { categoryKey } from "./analytics.js";
import { sessionCategory } from "./preferences.js";
import { phaseOf, elapsedOf } from "./tracking.js";

export function timelineTotals(rows) {
  const totals = { work: 0, pause: 0, idle: 0, personal: 0, personalIdle: 0 };
  for (const row of rows) {
    const phase = phaseOf(row);
    const key = row.personal ? (phase === "work" ? "personal" : "personalIdle") : phase;
    totals[key] += elapsedOf(row);
  }
  return totals;
}

export function filterSessions(sessions, preferences, filters) {
  const { site, phase, purpose, category, project, tag, chart } = filters;
  const query = site ? "" : filters.search.trim().toLowerCase();
  return sessions.filter(row => {
    if (purpose && Boolean(row.personal) !== (purpose === "personal")) return false;
    if (phase !== "all" && phaseOf(row) !== phase) return false;
    if (site && row.site !== site) return false;
    if (project && row.project?.toLowerCase() !== project) return false;
    if (tag && !row.tags?.some(value => value.toLowerCase() === tag)) return false;
    if (chart && (row.personal || !chart.matches(row, preferences.categories))) return false;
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
