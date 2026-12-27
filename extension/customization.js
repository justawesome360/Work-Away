import { imageRecord } from "./image-assets.js";
import { hexColor } from "./palette.js";
import { hostFromInput } from "./preferences.js";
import { widgetNames } from "./widget-model.js";

const overviewCards = {
  active: "Active",
  "short-idle": "Short Idle",
  "long-idle": "Long Idle",
  total: "Total",
  activity: "Activity chart",
  websites: "Top websites",
  categories: "Work by category",
  goals: "Work goals",
  focus: "Focus timer",
  recent: "Recent sessions",
};

export const widgets = { ...overviewCards, ...widgetNames };
export const popupPanels = {
  "popup-clock": "Offline clock",
  "popup-backup": "Backup reminder",
  "popup-summary": "Activity",
  "popup-calls": "Recent break",
  "popup-websites": "Top websites",
  ...widgetNames,
};

export const insightViews = { graphs: "Graphs", calendar: "Calendar", totals: "Totals" };
export const accountingViews = { pay: "Pay", patterns: "Patterns", meetings: "Meetings" };

export const sidebarSections = {
  overview: "Overview", timeline: "Timeline", blocking: "Blocking", insights: "Insights",
  accounting: "Accounting", widgets: "Widgets", appearance: "Appearance", layout: "Layout",
  backups: "Backups", about: "About", privacy: "Privacy", settings: "Settings",
};

const prePrivacySidebar = ["overview", "timeline", "blocking", "insights", "accounting",
  "widgets", "appearance", "layout", "backups", "about", "settings"];
const previousSidebarDefaults = [
  prePrivacySidebar,
  [...prePrivacySidebar.slice(0, 2), "privacy", ...prePrivacySidebar.slice(2)],
  [...prePrivacySidebar, "privacy"],
];

export const graphPanels = {
  comparison: "Period comparison",
  projects: "Projects and tags",
  "graph-trend": "Activity over time",
  "graph-mix": "Activity breakdown",
  "graph-map": "Session map",
  "graph-heatmap": "When you’re active",
  "graph-lengths": "Session lengths",
  "graph-rankings": "Top activity",
  "graph-breakdown": "Active time breakdown",
};

export const styledPanels = {
  ...widgets,
  timeline: "Timeline",
  calendar: "Calendar",
  ...Object.fromEntries(Object.entries(graphPanels).map(([id, name]) => [id, `Graphs · ${name}`])),
  "popup-header": "Toolbar · Dashboard shortcut",
  "popup-status": "Toolbar · Tracking status",
  "popup-clock": "Toolbar · Offline clock",
  "popup-summary": "Toolbar · Activity",
  "popup-websites": "Toolbar · Top websites",
  ...Object.fromEntries(Object.entries(widgetNames).map(([id, name]) => [`popup-${id}`, `Toolbar · ${name}`])),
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

function panelOrder(panels, supplied) {
  const order = Array.isArray(supplied) ? supplied.filter(id => Object.hasOwn(panels, id)) : [];
  return [...new Set([...order, ...Object.keys(panels)])];
}

function listedPanels(panels, supplied) {
  return Array.isArray(supplied) ? Object.keys(panels).filter(id => supplied.includes(id)) : [];
}

function readPanelOverrides(saved) {
  const overrides = {};
  for (const id of Object.keys(styledPanels)) {
    const panel = saved.panelOverrides?.[id];
    if (!panel) continue;
    const color = hexColor(panel.color, null);
    const transparency = numberBetween(panel.transparency, 0, 100, null);
    if (color || transparency !== null) overrides[id] = { color, transparency };
  }
  return overrides;
}

export function readLayout(saved = {}) {
  const order = saved.sidebarOrder;
  const oldDefault = saved.sidebarOrderVersion === undefined && Array.isArray(order)
    && previousSidebarDefaults.some(previous => previous.length === order.length && previous.every((id, index) => id === order[index]));
  return {
    sidebarOrder: panelOrder(sidebarSections, oldDefault ? undefined : order),
    sidebarOrderVersion: 1,
    hiddenSidebar: listedPanels(sidebarSections, saved.hiddenSidebar).filter(id => id !== "layout"),
    widgetOrder: panelOrder(widgets, saved.widgetOrder),
    hiddenWidgets: listedPanels(overviewCards, saved.hiddenWidgets),
    overviewWidgets: listedPanels(widgetNames, saved.overviewWidgets),
    popupOrder: panelOrder(popupPanels, saved.popupOrder),
    popupWidgets: listedPanels(widgetNames, saved.popupWidgets),
    insightOrder: panelOrder(insightViews, saved.insightOrder),
    graphOrder: panelOrder(graphPanels, saved.graphOrder),
    hiddenGraphs: listedPanels(graphPanels, saved.hiddenGraphs),
    panelOverrides: readPanelOverrides(saved),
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
