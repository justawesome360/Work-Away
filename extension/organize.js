export const minutes = 60_000;

export function shortText(value, limit = 64) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

export function names(value) {
  const items = typeof value === "string" ? value.split(",") : Array.isArray(value) ? value : [];
  const unique = new Map();
  for (const item of items) {
    const name = shortText(item);
    if (name && !unique.has(name.toLowerCase())) unique.set(name.toLowerCase(), name);
    if (unique.size === 20) break;
  }
  return [...unique.values()];
}

export function readLabels(value = {}) {
  const project = shortText(value.project);
  const tags = names(value.tags);
  const category = shortText(value.category);
  const app = shortText(value.app, 120);
  const breakType = shortText(value.breakType);
  return {
    ...(value.personal === true ? { personal: true } : {}),
    ...(value.web === true ? { web: true } : {}),
    ...(value.hideCategory === true ? { hideCategory: true } : {}),
    ...(project ? { project } : {}),
    ...(tags.length ? { tags } : {}),
    ...(category ? { category } : {}),
    ...(app ? { app } : {}),
    ...(breakType ? { breakType } : {}),
  };
}

export function readBreakTiers(value) {
  if (!Array.isArray(value)) return [];
  const tiers = new Map();
  for (const tier of value) {
    const name = shortText(tier?.name);
    const minimum = tier?.minutes;
    if (name && Number.isInteger(minimum) && minimum >= 0 && minimum <= 1440) {
      tiers.set(minimum, { minutes: minimum, name });
    }
  }
  return [...tiers.values()].sort((a, b) => a.minutes - b.minutes);
}

export function breakTypeAt(tiers, elapsed) {
  return tiers?.findLast(tier => tier.minutes * minutes <= elapsed)?.name;
}

export function matchesHost(site, base) {
  return Boolean(site && base && (site === base || site.endsWith("." + base)));
}

export function labelsFor(front, rules) {
  const path = (front.path ?? "").toLowerCase();
  const title = (front.tabTitle ?? "").toLowerCase();
  const matched = rules.filter(rule =>
    (!rule.site || matchesHost(front.site, rule.site)) &&
    (!rule.path || path.includes(rule.path)) &&
    (!rule.title || title.includes(rule.title)));
  return readLabels({
    app: front.app,
    personal: matched.find(rule => rule.purpose)?.purpose === "personal",
    category: matched.find(rule => rule.category)?.category,
    project: matched.find(rule => rule.project)?.project,
    tags: matched.flatMap(rule => rule.tags ?? []),
  });
}
