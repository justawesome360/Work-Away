import { imageRecord } from "./image-assets.js";
import { hexColor } from "./palette.js";
import { hostFromInput } from "./preferences.js";

export const widgets = {
  active: "Active",
  "short-idle": "Short Idle",
  "long-idle": "Long Idle",
  total: "Total",
  "offline-clock": "Offline clock",
  activity: "Activity chart",
  websites: "Top websites",
  categories: "Work by category",
  goals: "Work goals",
  focus: "Focus timer",
  mix: "Activity mix",
  trend: "Active time trend",
  recent: "Recent sessions",
};

export const styledPanels = {
  ...widgets,
  timeline: "Timeline",
  calendar: "Calendar",
  comparison: "Period comparison",
  projects: "Projects and tags",
  "graph-trend": "Graphs · Activity trend",
  "graph-mix": "Graphs · Activity mix",
  "graph-map": "Graphs · Session map",
  "graph-heatmap": "Graphs · Activity heatmap",
  "graph-lengths": "Graphs · Session lengths",
  "graph-rankings": "Graphs · Top activity",
  "graph-breakdown": "Graphs · Active time breakdown",
  "popup-header": "Toolbar · Dashboard shortcut",
  "popup-status": "Toolbar · Tracking status",
  "popup-clock": "Toolbar · Offline clock",
  "popup-summary": "Toolbar · Activity",
  "popup-websites": "Toolbar · Top websites",
};

export const typefaces = { geist: "Geist", serif: '"DejaVu Serif"', mono: '"DejaVu Mono"' };
export const densityOptions = { compact: .78, comfortable: 1, spacious: 1.25 };

export function numberBetween(value, min, max, fallback) {
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export function readSiteIcons(value) {
  const icons = new Map();
  if (!Array.isArray(value)) return [];
  for (const entry of value.slice(0, 150)) {
    const site = hostFromInput(entry?.site);
    const emoji = typeof entry?.emoji === "string" ? [...entry.emoji.trim()].slice(0, 12).join("") : "";
    const image = imageRecord(entry?.image);
    if (site && (emoji || image)) icons.set(site, { site, emoji, image });
  }
  return [...icons.values()];
}

function readWidgets(saved) {
  const ids = Object.keys(widgets);
  const supplied = Array.isArray(saved.widgetOrder) ? saved.widgetOrder : [];
  const order = [...new Set([...supplied.filter(id => Object.hasOwn(widgets, id)), ...ids])];
  const hidden = Array.isArray(saved.hiddenWidgets) ? saved.hiddenWidgets : ["mix", "trend"];
  const panelOverrides = {};
  for (const id of Object.keys(styledPanels)) {
    const panel = saved.panelOverrides?.[id];
    if (!panel) continue;
    const color = hexColor(panel.color, null);
    const transparency = numberBetween(panel.transparency, 0, 100, null);
    if (color || transparency !== null) panelOverrides[id] = { color, transparency };
  }
  return { widgetOrder: order, hiddenWidgets: ids.filter(id => hidden.includes(id)), panelOverrides };
}

export function readLayout(saved = {}) {
  return {
    ...readWidgets(saved),
    chartGridlines: saved.chartGridlines !== false,
    chartStroke: numberBetween(saved.chartStroke, 1, 8, 3),
    chartBars: saved.chartBars === "square" ? "square" : "rounded",
    chartLegend: ["auto", "below", "side"].includes(saved.chartLegend) ? saved.chartLegend : "auto",
    siteIcons: readSiteIcons(saved.siteIcons),
  };
}

export function updateDraft(current, saved, edits) {
  const draft = { ...current };
  for (const [key, value] of Object.entries(edits)) {
    if (value === saved[key] || (value && typeof value === "object" && JSON.stringify(value) === JSON.stringify(saved[key]))) delete draft[key];
    else draft[key] = value;
  }
  return draft;
}

export function readSurfaceCustomization(saved) {
  return {
    typeface: Object.hasOwn(typefaces, saved.typeface) ? saved.typeface : "geist",
    textSize: numberBetween(saved.textSize, 80, 140, 100),
    density: Object.hasOwn(densityOptions, saved.density) ? saved.density : "comfortable",
    outlineWidth: numberBetween(saved.outlineWidth, 1, 6, 1),
    glowStrength: numberBetween(saved.glowStrength, 0, 100, 86),
    glowSpread: numberBetween(saved.glowSpread, 0, 40, 16),
    glowPulse: saved.glowPulse === true,
    slides: Array.isArray(saved.slides) ? saved.slides.slice(0, 24).map(imageRecord).filter(Boolean) : [],
    slideSeconds: numberBetween(saved.slideSeconds, 5, 3600, 60),
    fadeMs: numberBetween(saved.fadeMs, 0, 5000, 800),
  };
}

export function paintTypography(root, visible) {
  root.style.setProperty("--typeface", typefaces[visible.typeface] + ", system-ui, sans-serif");
  root.style.setProperty("--text-scale", visible.textSize / 100);
  root.style.setProperty("--layout-density", densityOptions[visible.density]);
}
