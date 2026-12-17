import { element } from "./view.js";
import { widgetNames } from "./widget-model.js";
import {
  analogClock, aquarium, breathingBubble, diceTray, digitalClock, pocketCalendar, spectrum, weekSummary,
} from "./widget-scenes.js";

const constructors = {
  reef: aquarium, clock: analogClock, lcd: digitalClock, spectrum, week: weekSummary,
  date: pocketCalendar, breathing: breathingBubble, dice: diceTray,
};
const tracking = new Set(["reef", "lcd", "spectrum", "week"]);
const clocked = new Set(["clock", "date", "breathing"]);

export function makeWidgetTile(id, surface) {
  const popup = surface === "popup";
  const key = `${surface}-widget-${id}`;
  const panel = element("section", "card wa-tile wa-tile-" + id);
  panel.id = key;
  panel.dataset.widgetTile = id;
  const title = element("h2", "", widgetNames[id]);
  title.id = key + "-title";
  panel.setAttribute("aria-labelledby", title.id);
  const content = element("div", "wa-scene");
  panel.append(title, content);
  if (surface !== "library") {
    panel.setAttribute("data-widget-hidden", "");
    if (popup) {
      panel.classList.add("wa-popup-tile");
      panel.dataset.popupPanel = id;
      panel.dataset.stylePanel = "popup-" + id;
    } else {
      panel.dataset.widget = id;
      panel.dataset.pageSection = widgetNames[id];
    }
  }
  return { id, panel, content, update: constructors[id](content, popup) };
}

export function bindWidgetUpdates(root, tiles) {
  let latest;
  function paint(clockOnly = false) {
    if (document.hidden || root.closest("[hidden]")) return;
    const now = new Date();
    for (const { id, content, panel, update } of tiles) {
      if (!update || content.hidden || panel.hasAttribute("data-widget-hidden")) continue;
      if ((clockOnly && !clocked.has(id)) || (tracking.has(id) && !latest)) continue;
      update(latest, now);
    }
  }
  setInterval(() => paint(true), 1000);
  document.addEventListener("visibilitychange", () => paint());
  window.addEventListener("hashchange", () => requestAnimationFrame(() => paint()));
  return data => {
    if (data?.live) latest = data;
    paint();
  };
}

export function bindPlacedWidgets(root, surface) {
  const tiles = Object.keys(widgetNames).map(id => makeWidgetTile(id, surface));
  root.append(...tiles.map(({ panel }) => panel));
  const render = bindWidgetUpdates(root, tiles);
  document.addEventListener("widget-layout", () => render());
  return render;
}
