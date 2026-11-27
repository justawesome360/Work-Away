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

export function readPreferences(saved = {}) {
  return {
    idleMinutes: Number.isInteger(saved.idleMinutes) && saved.idleMinutes >= 0
      && saved.idleMinutes <= MAX_PAUSE_MINUTES ? saved.idleMinutes : defaults.idleMinutes,
    theme: THEMES.includes(saved.theme) ? saved.theme : defaults.theme,
    paused: saved.paused === true,
    excluded: Array.isArray(saved.excluded)
      ? [...new Set(saved.excluded.map(hostFromInput).filter(Boolean))].sort()
      : [],
  };
}

export function changePreferences(current, patch) {
  const next = readPreferences({ ...current, ...patch, excluded: current.excluded });
  if (patch.addHost !== undefined) {
    const site = hostFromInput(patch.addHost);
    if (!site) throw new Error("Enter a website such as example.com.");
    next.excluded = [...new Set([...next.excluded, site])].sort();
  }
  if (patch.removeHost !== undefined) {
    next.excluded = next.excluded.filter(site => site !== patch.removeHost);
  }
  return next;
}

export function isExcluded(host, excluded) {
  return excluded.some(site => host === site || host.endsWith(`.${site}`));
}
