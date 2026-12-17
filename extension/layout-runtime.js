import { layoutUpdates, readLayouts } from "./history.js";
import { contrastInk, rgbChannels } from "./palette.js";
import { applySiteIcons } from "./site-icons.js";
import { byId, deviceTheme } from "./view.js";
import { widgetNames } from "./widget-model.js";

export function watchLayouts(onChange, onError) {
  let token = 0;
  async function refresh() {
    const request = ++token;
    try {
      const library = await readLayouts(deviceTheme());
      if (request === token) onChange(library);
    } catch (error) {
      if (request === token) onError(error);
    }
  }

  layoutUpdates().addEventListener("message", refresh);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  refresh();
  return refresh;
}

function arrangePanels(container, attribute, order, hidden = [], hideAttribute = "data-widget-hidden") {
  const panels = new Map([...container.querySelectorAll(`[${attribute}]`)]
    .map(panel => [panel.getAttribute(attribute), panel]));
  const reordered = [...panels.keys()].join("/") !== order.filter(id => panels.has(id)).join("/");
  let changed = reordered;
  for (const id of order) {
    const panel = panels.get(id);
    if (!panel) continue;
    const hide = hidden.includes(id);
    if (panel.hasAttribute(hideAttribute) !== hide) changed = true;
    panel.toggleAttribute(hideAttribute, hide);
    if (reordered) container.append(panel);
  }
  return changed;
}

export function paintLayout(layout) {
  applySiteIcons(layout.siteIcons);
  for (const panel of document.querySelectorAll("[data-widget], [data-style-panel]")) {
    const override = layout.panelOverrides[panel.dataset.widget ?? panel.dataset.stylePanel];
    panel.toggleAttribute("data-panel-override", Boolean(override));
    panel.style.setProperty("--widget-color", override?.color ?? "");
    panel.style.setProperty("--widget-opacity", override?.transparency == null ? "" : `${100 - override.transparency}%`);
    const ink = override?.color ? contrastInk(rgbChannels(override.color)) : "";
    panel.style.setProperty("--ink", ink);
    panel.style.setProperty("--widget-muted", ink ? `color-mix(in srgb, ${ink} 78%, ${override.color})` : "");
  }

  const absent = selected => Object.keys(widgetNames).filter(id => !selected.includes(id));
  const popup = byId("popup-panels");
  if (popup) {
    if (arrangePanels(popup, "data-popup-panel", layout.popupOrder, absent(layout.popupWidgets))) {
      document.dispatchEvent(new Event("widget-layout"));
    }
  }
  const overview = byId("overview-panel");
  if (!overview) return;
  arrangePanels(byId("sidebar-navigation"), "data-page", layout.sidebarOrder, layout.hiddenSidebar, "hidden");
  const root = document.documentElement;
  root.dataset.chartGridlines = layout.chartGridlines ? "on" : "off";
  root.dataset.chartBars = layout.chartBars;
  root.dataset.chartLegend = layout.chartLegend;
  root.style.setProperty("--chart-half-stroke", `${layout.chartStroke / 2}px`);
  const widgetsChanged = arrangePanels(overview, "data-widget", layout.widgetOrder,
    [...layout.hiddenWidgets, ...absent(layout.overviewWidgets)]);
  const insightsChanged = arrangePanels(byId("insights-tabs"), "data-page", layout.insightOrder);
  const graphsChanged = arrangePanels(byId("graphs-content"), "data-graph-panel", layout.graphOrder, layout.hiddenGraphs);
  byId("graphs-layout-empty").hidden = layout.hiddenGraphs.length !== layout.graphOrder.length;
  if (widgetsChanged) document.dispatchEvent(new Event("widget-layout"));
  if (insightsChanged) document.dispatchEvent(new Event("insights-layout"));
  if (graphsChanged) document.dispatchEvent(new Event("graph-layout"));
}
