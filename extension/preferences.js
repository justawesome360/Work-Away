import { isClockTime } from "./schedule.js";
import { matchesHost, readBreakTiers, readLabels, shortText } from "./organize.js";
import { isDay, localDay } from "./tracking.js";
import { readTotalsWeeks } from "./totals-weeks.js";
import { readPay } from "./pay.js";
import { readPrivacyConfirmation } from "./privacy-options.js";

export const MAX_PAUSE_MINUTES = 60;
export const THEMES = ["system", "light", "dark"];

const MAX_IDLE_MINUTES = Math.floor(Number.MAX_SAFE_INTEGER / 60_000);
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
  if (session.hideCategory) return "";
  return session.category || rules.find(rule =>
    matchesHost(session.site, rule.site))?.name || "";
}

const privacyModes = ["titles", "domain", "category", "skip"];
export const websiteLoggingFields = ["times", "duration", "site", "category", "project", "tags", "breakNames"];

function readWebsiteLogging(value) {
  return Object.fromEntries(websiteLoggingFields.map(field => [field, value?.[field] !== false]));
}

function readSitePrivacy(value, legacy = []) {
  const rules = new Map();
  for (const rule of Array.isArray(value) ? value : legacy.map(site => ({ site, mode: "titles" }))) {
    const site = hostFromInput(rule?.site);
    if (!site || !privacyModes.includes(rule.mode)) continue;
    const category = rule.mode === "category" ? categoryName(rule.category) : "";
    rules.set(site, { site, mode: rule.mode, ...(category ? { category } : {}) });
  }
  return [...rules.values()].sort((a, b) => b.site.length - a.site.length || a.site.localeCompare(b.site));
}

export function sitePrivacyFor(site, rules) {
  return rules.find(rule => matchesHost(site, rule.site));
}

function readSchedule(value) {
  if (Array.isArray(value?.windows)) {
    const windows = new Map();
    for (const slot of value.windows.slice(0, 70)) {
      const { day, start, end } = slot ?? {};
      if (Number.isInteger(day) && day >= 0 && day <= 6 && isClockTime(start) && isClockTime(end)) {
        windows.set([day, start, end].join("/"), { day, start, end });
      }
    }
    return windows.size ? { windows: [...windows.values()] } : null;
  }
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

function readRules(value) {
  if (!Array.isArray(value)) return [];
  const rules = [];
  for (const rule of value.slice(0, 100)) {
    const site = hostFromInput(rule?.site);
    const path = shortText(rule?.path, 256).toLowerCase();
    const title = shortText(rule?.title, 256).toLowerCase();
    const purpose = ["work", "personal"].includes(rule?.purpose) ? rule.purpose : "";
    const { category, project, tags } = readLabels(rule ?? {});
    if ((site || path || title) && (purpose || category || project || tags?.length)) {
      rules.push({ site, path, title, purpose, category: category ?? "", project: project ?? "", tags: tags ?? [] });
    }
  }
  return rules;
}

function readScopedGoals(value) {
  if (!Array.isArray(value)) return [];
  const goals = new Map();
  for (const goal of value.slice(0, 50)) {
    const scope = goal?.scope;
    const name = scope === "site" ? hostFromInput(goal?.name) : shortText(goal?.name);
    const period = goal?.period === "week" ? "week" : "day";
    const target = lengthInMinutes(goal?.minutes, period === "week" ? 10080 : 1440);
    if ((scope !== "site" && scope !== "category") || !name || !target) continue;
    goals.set([scope, name.toLowerCase(), period].join("/"), {
      scope, name, period, minutes: target, remind: goal.remind === true,
      limit: goal.limit === true,
    });
  }
  return [...goals.values()];
}

export function readPreferences(saved = {}) {
  const idleMinutes = Number.isInteger(saved.idleMinutes) && saved.idleMinutes >= 0
    && saved.idleMinutes <= MAX_PAUSE_MINUTES ? saved.idleMinutes : defaults.idleMinutes;
  const idleGraceMinutes = lengthInMinutes(saved.idleGraceMinutes, MAX_IDLE_MINUTES);
  const idleMaxMinutes = lengthInMinutes(saved.idleMaxMinutes, MAX_IDLE_MINUTES);
  return {
    idleMinutes,
    idleGraceMinutes,
    breakWarningMinutes: lengthInMinutes(saved.breakWarningMinutes, 1439),
    idleMaxMinutes: idleMaxMinutes >= Math.max(idleGraceMinutes, idleMinutes) ? idleMaxMinutes : 0,
    theme: THEMES.includes(saved.theme) ? saved.theme : defaults.theme,
    paused: saved.paused === true,
    pausedUntil: saved.paused === true && Number.isSafeInteger(saved.pausedUntil)
      && saved.pausedUntil > 0 && saved.pausedUntil <= 8.64e15 ? saved.pausedUntil : 0,
    excluded: Array.isArray(saved.excluded)
      ? [...new Set(saved.excluded.map(hostFromInput).filter(Boolean))].sort()
      : [],
    categories: readCategoryRules(saved.categories),
    combinedTotal: saved.combinedTotal === true,
    showTabTitles: saved.showTabTitles !== false,
    websiteLogging: readWebsiteLogging(saved.websiteLogging),
    schedule: readSchedule(saved.schedule),
    overrideUntil: Number.isSafeInteger(saved.overrideUntil) && saved.overrideUntil > 0 ? saved.overrideUntil : 0,
    backupReminder: readReminder(saved.backupReminder),
    totalsWeeks: readTotalsWeeks(saved.totalsWeeks),
    pay: readPay(saved.pay),
    titlePrivacy: Array.isArray(saved.titlePrivacy)
      ? [...new Set(saved.titlePrivacy.map(hostFromInput).filter(Boolean))] : [],
    sitePrivacy: readSitePrivacy(saved.sitePrivacy, Array.isArray(saved.titlePrivacy) ? saved.titlePrivacy : []),
    privacyConfirmation: readPrivacyConfirmation(saved.privacyConfirmation),
    breakTiers: readBreakTiers(saved.breakTiers),
    rules: readRules(saved.rules),
    scopedGoals: readScopedGoals(saved.scopedGoals),
    desktopEnabled: saved.desktopEnabled === true,
    offlineAutoStop: saved.offlineAutoStop === true,
    dailyGoal: lengthInMinutes(saved.dailyGoal, 1440),
    weeklyGoal: lengthInMinutes(saved.weeklyGoal, 10080),
    goalShortIdle: saved.goalShortIdle === true,
  };
}

export function changePreferences(current, patch, at = Date.now()) {
  if (patch.expected) {
    const { key, value } = patch.expected;
    if (!["rules", "breakTiers", "titlePrivacy", "sitePrivacy", "scopedGoals", "pay"].includes(key) ||
        JSON.stringify(current[key]) !== JSON.stringify(value)) {
      throw new Error("These settings changed in another window. Refresh and try again.");
    }
  }
  const next = readPreferences({
    ...current, ...patch, excluded: current.excluded, categories: current.categories,
    websiteLogging: { ...current.websiteLogging, ...patch.websiteLogging },
    privacyConfirmation: current.privacyConfirmation,
    overrideUntil: current.overrideUntil,
    backupReminder: current.backupReminder,
  });
  if (patch.setSitePrivacy !== undefined) {
    const [rule] = readSitePrivacy([patch.setSitePrivacy]);
    if (!rule) throw new Error("Enter a valid website and choose how to track it.");
    next.sitePrivacy = readSitePrivacy([...next.sitePrivacy, rule]);
  }
  if (patch.removeSitePrivacy !== undefined) next.sitePrivacy = next.sitePrivacy.filter(rule => rule.site !== patch.removeSitePrivacy);
  if (patch.setSitePrivacy !== undefined || patch.removeSitePrivacy !== undefined) {
    next.titlePrivacy = next.sitePrivacy.filter(rule => rule.mode === "titles").map(rule => rule.site);
  }
  if (patch.paused === true && patch.pausedUntil === undefined) next.pausedUntil = 0;
  if (patch.pausedUntil && (!next.pausedUntil || next.pausedUntil <= at)) {
    throw new Error("Choose a future time to resume tracking.");
  }
  if (patch.breakWarningMinutes !== undefined && patch.breakWarningMinutes !== next.breakWarningMinutes) {
    throw new Error("Enter a whole number from 0 to 1439 minutes for the break warning.");
  }
  if (patch.idleGraceMinutes !== undefined && patch.idleGraceMinutes !== next.idleGraceMinutes) {
    throw new Error("Enter a nonnegative whole number for the Active idle maximum.");
  }
  if (patch.idleMinutes !== undefined && patch.idleMinutes !== next.idleMinutes) {
    throw new Error("Enter a whole number from 0 to 60 for the Short idle maximum.");
  }
  const changingIdleLimits = ["idleGraceMinutes", "idleMinutes", "idleMaxMinutes"]
    .some(key => patch[key] !== undefined);
  if (changingIdleLimits && next.idleMinutes && next.idleGraceMinutes > next.idleMinutes) {
    throw new Error("The Active idle maximum must be no greater than the Short idle maximum. Set Short idle to 0 to disable it.");
  }
  if (changingIdleLimits && (patch.idleMaxMinutes ?? current.idleMaxMinutes ?? 0) !== next.idleMaxMinutes) {
    throw new Error("Set the Long idle maximum to at least the other limits, or enter 0 for no maximum.");
  }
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
  return excluded.some(site => matchesHost(host, site));
}

