import { isClockTime } from "./schedule.js";
import { isDay, localDay } from "./tracking.js";

export const MAX_PAUSE_MINUTES = 60;
export const THEMES = ["system", "light", "dark"];

const defaults = { idleMinutes: 5, theme: "system", paused: false, excluded: [] };

export function hostFromInput(value) {
  if (typeof value !== "string") return "";
  const text = value.trim().replace(/^\*\./, "");
  if (!text) return "";
  try {
    const url = new URL(text.includes("://") ? text : `https://${text}`);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
    return url.hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
}

export function categoryName(value) {
  return typeof value === "string" ? value.trim().slice(0, 64) : "";
}

export function readCategoryRules(saved) {
  const rules = new Map();
  if (Array.isArray(saved)) {
    for (const rule of saved) {
      const site = hostFromInput(rule?.site);
      const name = categoryName(rule?.name);
      if (site && name) rules.set(site, { site, name });
    }
  }
  // A subdomain rule takes precedence over a broader domain rule.
  return [...rules.values()].sort((a, b) => b.site.length - a.site.length || a.site.localeCompare(b.site));
}

export function sessionCategory(session, rules = []) {
  return session.category || rules.find(rule =>
    session.site === rule.site || session.site?.endsWith(`.${rule.site}`))?.name || "";
}

function readSchedule(value) {
  if (!value || !Array.isArray(value.days) || !isClockTime(value.start) || !isClockTime(value.end)) return null;
  const days = [...new Set(value.days.filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort();
  return days.length ? { days, start: value.start, end: value.end } : null;
}

function lengthInMinutes(value, max) {
  return Number.isInteger(value) && value >= 0 && value <= max ? value : 0;
}

function readReminder(value) {
  if (!value || !isDay(value.since) || !isClockTime(value.time) || !lengthInMinutes(value.days, 365)) return null;
  return { days: value.days, time: value.time, since: value.since };
}

export function readPreferences(saved = {}) {
  return {
    idleMinutes: Number.isInteger(saved.idleMinutes) && saved.idleMinutes >= 0
      && saved.idleMinutes <= MAX_PAUSE_MINUTES ? saved.idleMinutes : defaults.idleMinutes,
    theme: THEMES.includes(saved.theme) ? saved.theme : defaults.theme,
    paused: saved.paused === true,
    excluded: Array.isArray(saved.excluded)
      ? [...new Set(saved.excluded.map(hostFromInput).filter(Boolean))].sort()
      : [],
    categories: readCategoryRules(saved.categories),
    combinedTotal: saved.combinedTotal === true,
    showTabTitles: saved.showTabTitles !== false,
    schedule: readSchedule(saved.schedule),
    overrideUntil: Number.isSafeInteger(saved.overrideUntil) && saved.overrideUntil > 0 ? saved.overrideUntil : 0,
    backupReminder: readReminder(saved.backupReminder),
    dailyGoal: lengthInMinutes(saved.dailyGoal, 1440),
    weeklyGoal: lengthInMinutes(saved.weeklyGoal, 10080),
  };
}

export function changePreferences(current, patch, at = Date.now()) {
  const next = readPreferences({
    ...current, ...patch, excluded: current.excluded, categories: current.categories,
    overrideUntil: current.overrideUntil,
    backupReminder: current.backupReminder,
  });
  if (patch.addHost !== undefined) {
    const site = hostFromInput(patch.addHost);
    if (!site) throw new Error("Enter a website such as example.com.");
    next.excluded = [...new Set([...next.excluded, site])].sort();
  }
  if (patch.removeHost !== undefined) {
    next.excluded = next.excluded.filter(site => site !== patch.removeHost);
  }
  if (patch.setCategory !== undefined) {
    const site = hostFromInput(patch.setCategory?.site);
    const name = categoryName(patch.setCategory?.name);
    if (!site || !name) throw new Error("Enter a website and a category name.");
    const matching = next.categories.find(rule => rule.name.toLowerCase() === name.toLowerCase());
    next.categories = readCategoryRules([...next.categories, { site, name: matching?.name ?? name }]);
  }
  if (patch.removeCategory !== undefined) {
    next.categories = next.categories.filter(rule => rule.site !== patch.removeCategory);
  }
  if (patch.schedule !== undefined) {
    if (patch.schedule !== null && !next.schedule) throw new Error("Choose at least one day and enter both tracking times.");
    next.overrideUntil = 0;
  }
  if (patch.override === true && next.schedule) next.overrideUntil = at + 3_600_000;
  if (patch.override === false) next.overrideUntil = 0;
  if (patch.backupReminder !== undefined) {
    next.backupReminder = patch.backupReminder === null
      ? null : readReminder({ ...patch.backupReminder, since: localDay(at) });
    if (patch.backupReminder !== null && !next.backupReminder) throw new Error("Choose a backup interval and time.");
    if (next.backupReminder && current.backupReminder?.days === next.backupReminder.days
      && current.backupReminder.time === next.backupReminder.time) {
      next.backupReminder = current.backupReminder;
    }
  }
  return next;
}

export function isExcluded(host, excluded) {
  return excluded.some(site => host === site || host.endsWith(`.${site}`));
}

