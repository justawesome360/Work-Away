import { activityPresets, showActivityPreset } from "./appearance-settings.js";
import { openMiniTimer } from "./mini-timer.js";
import { duration, element } from "./view.js";
import { activityMode, activityNames, widgetNames, widgetSettings } from "./widget-model.js";
import { analogClock, aquarium, digitalClock, liveSky, spectrum } from "./widget-scenes.js";

function weekSummary(panel) {
  const total = element("strong", "wa-week-total");
  const estimate = element("span", "wa-estimate");
  const pay = element("strong", "wa-pay");
  panel.append(total, estimate, pay);
  return ({ live, preferences }) => {
    const goal = preferences.weeklyGoal * 60_000;
    total.textContent = duration(live.weekly) + (goal ? " / " + duration(goal) : " this week");
    estimate.textContent = live.forecast || "Set a weekly goal for your finish estimate.";
    pay.hidden = !live.earnings;
    pay.textContent = live.earnings ? "Est. today · " + live.earnings : "";
  };
}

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

export function bindWidgets({ root }) {
  let config = widgetSettings();
  let latest;
  const sky = liveSky();
  const toolbar = element("div", "wa-toolbar");
  const error = element("p", "alert");
  error.role = "alert";
  error.hidden = true;
  const surface = element("div", "wa-board");
  const empty = element("p", "card settings-card", "Choose Arrange widgets to bring a widget back.");
  const arrangement = options(toolbar, "Arrange widgets");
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
  root.append(error, toolbar, surface, empty);

  const panels = {};
  const list = element("div", "wa-order");
  const rows = {};
  const constructors = { reef: aquarium, clock: analogClock, lcd: digitalClock, spectrum, week: weekSummary };
  for (const [id, name] of Object.entries(widgetNames)) {
    const panel = element("section", "wa-tile card wa-tile-" + id);
    const heading = element("h2", "", name);
    panel.append(heading);
    panels[id] = { panel, update: constructors[id](panel) };
    const row = element("div", "wa-board-row");
    const size = picker(name, row, value => save({ sizes: { ...config.sizes, [id]: value } }));
    size.append(new Option("Standard", "standard"), new Option("Wide", "wide"),
      new Option("Full row", "full"), new Option("Hidden", "hidden"));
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
  motionLabel.append(motion, "Animate fish, visualizer and clouds");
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

  function render(data) {
    if (data?.live) latest = data;
    const now = new Date();
    sky(config, now);
    if (!latest) return;
    showActivityPreset(config.presets[activityMode(latest)]);
    if (document.hidden || document.getElementById("main").dataset.page !== "widgets") return;
    for (const { panel, update } of Object.values(panels)) {
      if (!panel.hidden) update(latest, now);
    }
  }

  function apply(saved) {
    config = widgetSettings(saved);
    const { order, sizes } = config;
    order.forEach((id, index) => {
      const { panel } = panels[id];
      const { row, size, up, down } = rows[id];
      size.value = panel.dataset.size = sizes[id];
      panel.hidden = sizes[id] === "hidden";
      up.disabled = index === 0;
      down.disabled = index === order.length - 1;
      if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
      if (surface.children[index] !== panel) surface.insertBefore(panel, surface.children[index] ?? null);
    });
    empty.hidden = order.some(id => sizes[id] !== "hidden");
    motion.checked = config.motion;
    root.classList.toggle("wa-still", !config.motion);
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
  // Keep the analog second hand in step independently of report polling.
  setInterval(() => {
    if (!document.hidden && !panels.clock.panel.hidden && document.getElementById("main").dataset.page === "widgets") {
      panels.clock.update(latest, new Date());
    }
  }, 1000);
  window.addEventListener("hashchange", () => requestAnimationFrame(() => render()));
  document.addEventListener("visibilitychange", () => render());
  return render;
}
