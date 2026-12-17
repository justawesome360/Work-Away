import { activityPresets, showActivityPreset } from "./appearance-settings.js";
import { openMiniTimer } from "./mini-timer.js";
import { element } from "./view.js";
import { activityMode, activityNames, widgetNames, widgetPlacements, widgetSettings } from "./widget-model.js";
import { liveSky } from "./widget-scenes.js";
import { bindWidgetUpdates, makeWidgetTile } from "./widget-tiles.js";

const destinations = { overview: "dashboard", popup: "popup" };

function button(label, action) {
  const control = element("button", "button secondary small", label);
  control.type = "button";
  control.addEventListener("click", action);
  return control;
}

function picker(label, group, onChange) {
  const field = element("label", "wa-picker", label);
  const select = element("select");
  select.addEventListener("change", () => onChange(select.value));
  field.append(select);
  group.append(field);
  return select;
}

function options(group, label) {
  const details = element("details", "card wa-options");
  const content = element("div", "wa-option-content");
  details.append(element("summary", "", label), content);
  group.append(details);
  return content;
}

export function bindWidgets({ root, placeWidget, setMotion }) {
  let config = widgetSettings();
  let latest;
  let activeLayout;
  let placing = false;
  const sky = liveSky();
  const toolbar = element("div", "wa-toolbar");
  const error = element("p", "alert");
  error.role = "alert";
  error.hidden = true;
  const intro = element("div", "card wa-library-note");
  const layoutLabel = element("strong", "", "Reading active layout…");
  const directions = element("p");
  const overviewLayout = element("a", "text-link", "Layout → Overview");
  const popupLayout = element("a", "text-link", "Layout → Toolbar popup");
  overviewLayout.href = "#appearance-layout-settings";
  popupLayout.href = "#layout-popup-widgets";
  directions.append("To move added widgets, use ", overviewLayout, " or ", popupLayout, " and save your layout.");
  const feedback = element("p", "save-feedback");
  feedback.role = "status";
  intro.append(layoutLabel, directions, feedback);
  const surface = element("div", "wa-board");
  const arrangement = options(toolbar, "Arrange previews");
  const looks = options(toolbar, "Wallpaper & themes");
  async function launch() {
    try {
      error.hidden = true;
      await openMiniTimer();
    } catch (reason) {
      error.textContent = reason.message;
      error.hidden = false;
      if (document.getElementById("main").dataset.page !== "widgets") location.hash = "#widgets";
    }
  }
  document.getElementById("open-mini-timer")?.addEventListener("click", launch);
  toolbar.append(button("Open mini timer", launch));
  root.append(error, intro, toolbar, surface);

  const panels = {};
  const list = element("div", "wa-order");
  const rows = {};
  const placementButtons = [];

  function paintPlacement() {
    for (const { control, id, destination } of placementButtons) {
      const added = activeLayout?.layout[widgetPlacements[destination]].includes(id);
      control.textContent = (added ? "Remove from " : "Add to ") + destinations[destination];
      control.classList.toggle("wa-added", Boolean(added));
      control.disabled = !activeLayout || placing;
    }
  }

  async function place(id, destination) {
    if (!activeLayout || placing) return;
    const added = !activeLayout.layout[widgetPlacements[destination]].includes(id);
    const focused = document.activeElement;
    placing = true;
    error.hidden = true;
    feedback.textContent = "";
    paintPlacement();
    try {
      await placeWidget(id, destination, added);
      feedback.textContent = widgetNames[id] + (added ? " added to the " : " removed from the ") + destinations[destination] + ".";
    } catch (reason) {
      error.textContent = reason.message || "Couldn’t change this widget.";
      error.hidden = false;
    } finally {
      placing = false;
      paintPlacement();
      if (document.activeElement === document.body && focused instanceof HTMLButtonElement && !focused.closest("[hidden]")) {
        focused.focus();
      }
    }
  }

  for (const [id, name] of Object.entries(widgetNames)) {
    const tile = panels[id] = makeWidgetTile(id, "library");
    const actions = element("div", "wa-placement-actions");
    for (const destination of Object.keys(destinations)) {
      const control = button("", () => place(id, destination));
      placementButtons.push({ control, id, destination });
      actions.append(control);
    }
    tile.panel.append(actions);
    const row = element("div", "wa-board-row");
    const size = picker(name, row, value => save({ sizes: { ...config.sizes, [id]: value } }));
    size.append(new Option("Standard", "standard"), new Option("Wide", "wide"),
      new Option("Full row", "full"), new Option("Hide preview", "hidden"));
    function move(offset) {
      const control = button(offset < 0 ? "↑" : "↓", () => {
        const order = [...config.order];
        const index = order.indexOf(id);
        const next = index + offset;
        order.splice(index, 1);
        order.splice(next, 0, id);
        save({ order });
        const fallback = offset < 0 ? rows[id].down : rows[id].up;
        (control.disabled ? fallback : control).focus();
      });
      control.setAttribute("aria-label", "Move " + name + (offset < 0 ? " earlier" : " later"));
      return control;
    }
    const up = move(-1);
    const down = move(1);
    row.append(up, down);
    rows[id] = { row, size, up, down };
  }
  const motion = element("input");
  motion.type = "checkbox";
  motion.addEventListener("change", () => save({ motion: motion.checked }));
  const motionLabel = element("label", "check-label");
  motionLabel.append(motion, "Animate widgets and live skies");
  arrangement.append(list, motionLabel, button("Reset arrangement", () => {
    const { order, sizes } = widgetSettings();
    save({ order, sizes });
  }));

  const wallpaper = picker("Dashboard wallpaper", looks, value => save({ wallpaper: value }));
  wallpaper.append(new Option("Follow appearance", ""), new Option("Daylight coast", "coast"),
    new Option("Alpine sky", "ridge"));
  looks.append(element("p", "field-help", "Live skies follow local time. Choose a saved preset for each activity, or keep your usual theme."));
  const pickers = {};
  for (const [key, name] of Object.entries(activityNames)) {
    pickers[key] = picker(name, looks, value => save({ presets: { ...config.presets, [key]: value } }));
  }
  const link = element("a", "text-link", "Manage presets");
  link.href = "#appearance";
  looks.append(link);

  function renderPresets() {
    const options = activityPresets();
    for (const [key, select] of Object.entries(pickers)) {
      select.replaceChildren(new Option("Follow appearance", ""),
        ...options.map(({ name, id }) => new Option(name, id)));
      select.value = options.some(preset => preset.id === config.presets[key]) ? config.presets[key] : "";
    }
  }

  const renderTiles = bindWidgetUpdates(root, Object.values(panels));
  function render(data) {
    if (data?.live) latest = data;
    sky(config, new Date());
    if (latest) showActivityPreset(config.presets[activityMode(latest)]);
    renderTiles(latest);
  }

  function apply(saved) {
    config = widgetSettings(saved);
    const { order, sizes } = config;
    order.forEach((id, index) => {
      const { panel, content } = panels[id];
      const { row, size, up, down } = rows[id];
      size.value = panel.dataset.size = sizes[id];
      content.hidden = sizes[id] === "hidden";
      up.disabled = index === 0;
      down.disabled = index === order.length - 1;
      if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
      if (surface.children[index] !== panel) surface.insertBefore(panel, surface.children[index] ?? null);
    });
    motion.checked = config.motion;
    root.classList.toggle("wa-still", !config.motion);
    setMotion(config.motion);
    wallpaper.value = config.wallpaper;
    renderPresets();
    render();
  }

  async function save(patch) {
    const next = { ...config, ...patch };
    error.hidden = true;
    apply(next);
    try {
      await chrome.storage.local.set({ widgetBoard: next });
    } catch {
      error.textContent = "Couldn’t save these choices. Changes will last until you close this page.";
      error.hidden = false;
    }
  }

  apply();
  chrome.storage.local.get("widgetBoard").then(result => apply(result.widgetBoard)).catch(() => {
    error.textContent = "Couldn’t load widget choices. Using the default arrangement.";
    error.hidden = false;
  });
  chrome.storage.local.onChanged.addListener(changes => {
    const change = changes.widgetBoard;
    if (change && JSON.stringify(change.newValue) !== JSON.stringify(config)) apply(change.newValue);
  });
  document.addEventListener("appearance-painted", renderPresets);
  paintPlacement();
  return {
    render,
    showLayout(preset) {
      if (activeLayout?.id !== preset.id) feedback.textContent = "";
      activeLayout = preset;
      layoutLabel.textContent = "Active layout · " + preset.name;
      paintPlacement();
    },
  };
}
