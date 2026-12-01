import { layoutUpdates, readLayouts } from "./history.js";
import { contrastInk, rgbChannels } from "./palette.js";
import { applySiteIcons } from "./site-icons.js";
import { byId, deviceTheme } from "./view.js";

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

  const overview = byId("overview-panel");
  if (!overview) return;
  const root = document.documentElement;
  root.dataset.chartGridlines = layout.chartGridlines ? "on" : "off";
  root.dataset.chartBars = layout.chartBars;
  root.dataset.chartLegend = layout.chartLegend;
  root.style.setProperty("--chart-half-stroke", `${layout.chartStroke / 2}px`);
  const panels = new Map([...overview.querySelectorAll("[data-widget]")].map(panel => [panel.dataset.widget, panel]));
  const before = [...panels.keys()].join("/");
  const after = layout.widgetOrder.filter(key => panels.has(key)).join("/");
  let changed = before !== after;
  for (const id of layout.widgetOrder) {
    const panel = panels.get(id);
    if (!panel) continue;
    const hidden = layout.hiddenWidgets.includes(id);
    if (panel.hasAttribute("data-widget-hidden") !== hidden) changed = true;
    panel.toggleAttribute("data-widget-hidden", hidden);
    if (before !== after) overview.append(panel);
  }
  if (changed) document.dispatchEvent(new Event("widget-layout"));
}
