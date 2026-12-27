import { categoryKey } from "./analytics.js";
import { sessionCategory } from "./preferences.js";
import { phaseOf, elapsedOf, hasDuration } from "./tracking.js";
import { byId } from "./view.js";

const groupLabels = { sites: "website", categories: "category", titles: "tab title" };
const activeWork = row => phaseOf(row) === "work";

function identifyGroup(row, mode, rules) {
  if (mode === "sites") {
    if (!row.site && row.web) return { key: "unnamed-website", name: "Unnamed website activity" };
    return { key: `site/${row.site || ""}`, name: row.site || "Offline activity" };
  }
  if (mode === "categories") {
    const category = sessionCategory(row, rules);
    return { key: categoryKey(category), name: category || "Uncategorized" };
  }
  if (!activeWork(row) || !row.tabTitle) return null;
  return {
    key: JSON.stringify([row.site, row.tabTitle]),
    name: row.site ? `${row.tabTitle} · ${row.site}` : row.tabTitle,
  };
}

export function createChartGroups(sessions, preferences) {
  const cache = new Map();
  function groups(mode, activeOnly) {
    const cacheKey = `${mode}/${activeOnly}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    const identify = row => identifyGroup(row, mode, preferences.categories);
    const records = new Map();
    for (const row of activeOnly ? active : sessions) {
      if (!hasDuration(row)) continue;
      const identity = identify(row);
      if (!identity) continue;
      const { key, name } = identity;
      const group = records.get(key) ?? {
        key, name, rows: [], elapsed: 0,
        scope: {
          label: name,
          needsTabTitles: mode === "titles",
          matches: (row, rules) => identifyGroup(row, mode, rules)?.key === key,
        },
      };
      group.rows.push(row);
      group.elapsed += elapsedOf(row);
      records.set(key, group);
    }
    const choices = [...records.values()].sort((a, b) => b.elapsed - a.elapsed || a.name.localeCompare(b.name));
    cache.set(cacheKey, choices);
    return choices;
  }
  const active = sessions.filter(row => activeWork(row) && hasDuration(row));
  return { sessions, active, groups, showTabTitles: preferences.showTabTitles };
}

export function bindModes(container, update) {
  const buttons = [...container.querySelectorAll("button")];
  for (const button of buttons) {
    button.addEventListener("click", () => {
      for (const item of buttons) item.setAttribute("aria-pressed", String(item === button));
      update(button.dataset.mode);
    });
  }
}

export function bindChartGrouping(id, draw, select, { activeOnly = false, initialMode = "categories" } = {}) {
  const panel = byId(id);
  const body = panel.querySelector(".graph-body");
  const chartName = panel.querySelector("h2").textContent;
  panel.querySelector(".card-header").after(byId("chart-group-controls").content.cloneNode(true));
  const chooser = panel.querySelector(".graph-group-choice");
  const timeline = panel.querySelector(".graph-group-timeline");
  const message = panel.querySelector(".graph-group-message");
  const modes = panel.querySelector(".graph-group-modes");
  modes.setAttribute("aria-label", `Filter ${chartName} by`);

  const remembered = new Map([["categories", ""], [initialMode, ""]]);
  let data;
  let mode = initialMode;
  let group;
  for (const button of modes.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  }

  function drillDown(details = {}) {
    select({ ...details, scope: group?.scope });
  }

  function render() {
    if (!data || body.hidden || panel.hasAttribute("data-widget-hidden")) return;
    const rows = group?.rows ?? (activeOnly ? data.active : data.sessions);
    draw(rows, drillDown, mode);
  }

  function updateControls() {
    if (!data) {
      chooser.disabled = true;
      timeline.hidden = true;
      message.hidden = true;
      return;
    }
    const titlesHidden = mode === "titles" && !data.showTabTitles;
    const choices = titlesHidden ? [] : data.groups(mode, activeOnly);
    if (!remembered.has(mode) && choices.length) remembered.set(mode, choices[0].key);
    group = choices.find(choice => choice.key === remembered.get(mode));
    const noTitles = mode === "titles" && !choices.length;
    chooser.setAttribute("aria-label", `Choose a ${groupLabels[mode]} for ${chartName}`);
    chooser.replaceChildren(new Option(noTitles ? "Tab titles unavailable" : "All activity", ""));
    const options = document.createDocumentFragment();
    for (const choice of choices) options.append(new Option(choice.name, choice.key));
    chooser.append(options);
    chooser.value = group?.key ?? "";
    chooser.title = group?.name ?? "";
    chooser.disabled = !choices.length;
    timeline.hidden = !group;
    if (group) timeline.setAttribute("aria-label", `Open ${group.name} in Timeline`);
    body.hidden = noTitles;
    message.hidden = !noTitles;
    if (noTitles) {
      message.textContent = titlesHidden
        ? "Turn on Tab titles under Privacy → Default logging to see this report."
        : "No tab titles recorded in this period.";
    }
    render();
  }

  bindModes(modes, next => {
    mode = next;
    updateControls();
  });
  chooser.addEventListener("change", () => {
    remembered.set(mode, chooser.value);
    updateControls();
  });
  timeline.addEventListener("click", () => drillDown({ phase: activeOnly ? "work" : "all" }));

  return {
    update(next) {
      data = next;
      updateControls();
    },
    render,
  };
}
