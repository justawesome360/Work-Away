import { activityBuckets, matchesBucket, PHASE_LABELS, summarize } from "./analytics.js";
import { daysInRange, isDay, localDay, offsetDay, phaseOf } from "./tracking.js";
import { readPreferences } from "./preferences.js";
import { byId, dateLabel, download, duration, element, exportCsv, hourLabel, rangeLabel, send, setTheme, siteMark, timeLabel } from "./view.js";
import "./appearance-settings.js";

const PAGE_SIZE = 30;
const headings = { overview: "Overview", timeline: "Timeline", settings: "Settings" };
const presets = { today: 1, week: 7, month: 30 };
const chartPhases = ["work", "pause", "idle"];
const domainSearch = byId("search");
const phaseFilter = byId("phase-filter");
const sort = byId("sort");
const exportButton = byId("export");
const toggle = byId("toggle");
const dateDialog = byId("date-dialog");

let page = "overview";
let preset = "today";
let from = localDay();
let to = from;
let loaded = false;
let loadedRange = "";
let preferences = readPreferences();
let sessions = [];
let filtered = [];
let bucketFilter = null;
let selectedSite = "";
let pageIndex = 0;
let request = 0;

function showPage() {
  const route = location.hash.slice(1);
  if (Object.hasOwn(headings, route)) page = route;
  byId("heading").textContent = headings[page];
  for (const name of Object.keys(headings)) {
    byId(`${name}-panel`).hidden = name !== page;
    const link = document.querySelector(`[data-page="${name}"]`);
    if (page === name) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const isSettings = page === "settings";
  exportButton.hidden = isSettings;
  byId("range-bar").hidden = isSettings;
  byId("period-label").textContent = isSettings ? "Tracking, appearance, and history" : rangeLabel(from, to);
  renderCurrentPage();
}

function renderCurrentPage() {
  exportButton.disabled = !loaded || (page === "timeline" ? filtered.length : sessions.length) === 0;
  if (!loaded) return;
  if (page === "overview") renderOverview();
  if (page === "timeline") renderTimeline();
}

function renderPreferences() {
  setTheme(preferences.theme);
  byId("cutoff").value = String(preferences.idleMinutes);
  byId("theme").value = preferences.theme;
  toggle.querySelector(".icon").textContent = preferences.paused ? "play_arrow" : "pause";
  byId("toggle-label").textContent = preferences.paused ? "Resume tracking" : "Pause tracking";
  toggle.disabled = false;

  const chips = preferences.excluded.map(site => {
    const item = element("li", "excluded-item");
    const remove = element("button", "icon-button subtle");
    remove.type = "button";
    remove.title = `Allow ${site}`;
    remove.setAttribute("aria-label", `Stop excluding ${site}`);
    const cross = element("span", "icon", "close");
    cross.ariaHidden = "true";
    remove.append(cross);
    remove.addEventListener("click", () => applyPreferences({ removeHost: site }, `${site} is eligible for tracking again.`));
    item.append(element("span", "", site), remove);
    return item;
  });
  byId("excluded-domains").replaceChildren(...chips);
}

async function load() {
  const token = ++request;
  const key = `${from}/${to}`;
  try {
    const data = await send("report", { from, to });
    if (token !== request) return;
    sessions = data.sessions;
    preferences = data.preferences;
    loaded = true;
    loadedRange = key;
    byId("report-error").hidden = true;
    renderPreferences();
    renderCurrentPage();
  } catch (error) {
    if (token !== request) return;
    const note = byId("report-error");
    note.textContent = error.message;
    note.hidden = false;
    renderCurrentPage();
  }
}

function setRange(first, last, mode) {
  from = first;
  to = last;
  preset = mode;
  bucketFilter = null;
  pageIndex = 0;
  for (const button of document.querySelectorAll("[data-range]")) {
    button.setAttribute("aria-pressed", String(button.dataset.range === mode));
  }
  byId("custom-range").classList.toggle("selected", mode === "custom");
  if (loadedRange !== `${from}/${to}`) {
    loaded = false;
    byId("work-total").textContent = "—";
    byId("pause-total").textContent = "—";
    for (const id of ["chart", "domains", "recent-rows", "timeline-rows"]) byId(id).replaceChildren();
    byId("results-count").textContent = "Loading sessions…";
  }
  showPage();
  return load();
}

function choosePreset(mode) {
  const today = localDay();
  return setRange(offsetDay(today, 1 - presets[mode]), today, mode);
}

function renderOverview() {
  const { totals, sites } = summarize(sessions);
  const breaks = new Set(sessions.filter(row => phaseOf(row) === "pause").map(row => row.id)).size;
  byId("work-total").textContent = duration(totals.work, true);
  byId("pause-total").textContent = duration(totals.pause, true);
  byId("work-detail").textContent = sites.length === 1 ? "1 website" : `${sites.length} websites`;
  byId("pause-detail").textContent = breaks
    ? `${breaks} short ${breaks === 1 ? "break" : "breaks"}`
    : "Breaks below your idle cutoff";
  byId("domains-count").textContent = sites.length > 6 ? `Showing 6 of ${sites.length}` : "Ranked by active work";
  byId("domains-empty").hidden = sites.length > 0;
  byId("domains").replaceChildren(...sites.slice(0, 6).map(({ site, elapsed }) => {
    const item = element("li");
    const row = element("button", "domain-row");
    row.type = "button";
    row.title = `Show sessions for ${site}`;
    row.setAttribute("aria-label", `Show sessions for ${site}, ${duration(elapsed, true)} active work`);
    row.append(siteMark(site));
    const details = element("span", "domain-details");
    const line = element("span", "domain-line");
    line.append(element("strong", "domain-name", site), element("span", "duration", duration(elapsed, true)));
    const meter = element("progress");
    meter.max = totals.work;
    meter.value = elapsed;
    meter.setAttribute("aria-label", `Share of active work for ${site}`);
    details.append(line, meter);
    row.append(details);
    row.addEventListener("click", () => showTimeline({ site }));
    item.append(row);
    return item;
  }));

  const recent = sessions.slice(-5).reverse();
  byId("recent-rows").replaceChildren(...recent.map(sessionRow));
  byId("recent-empty").hidden = recent.length > 0;
  renderChart();
}

function bucketName(item) {
  if (item.hour !== undefined) return `${hourLabel(item.hour)} – ${hourLabel((item.hour + 1) % 24)}`;
  return item.from === item.to ? dateLabel(item.from) : `${dateLabel(item.from)} – ${dateLabel(item.to)}`;
}

function renderChart() {
  const phases = chartPhases.filter(phase => byId(`show-${phase}`).checked);
  const oneDay = from === to;
  byId("activity-scale").textContent = oneDay
    ? "By hour"
    : daysInRange(from, to) <= 28 ? "By day" : "Grouped by date range";
  if (!phases.length) {
    byId("chart").replaceChildren(element("p", "empty chart-empty", "Select an activity to show it on the chart."));
    return;
  }

  const buckets = activityBuckets(sessions, from, to);
  const height = record => phases.reduce((sum, key) => sum + record[key], 0);
  const peak = Math.max(0, ...buckets.map(height));
  const step = [15_000, 60_000, 300_000, 900_000, 1_800_000, 3_600_000, 7_200_000, 14_400_000, 43_200_000]
    .find(size => size * 3 >= peak) ?? Math.ceil(peak / 10_800_000) * 3_600_000;
  const ceiling = step * 3;

  const axis = element("div", "chart-axis");
  for (const value of [ceiling, step * 2, step, 0]) {
    axis.append(element("span", "", duration(value)));
  }
  axis.ariaHidden = "true";
  const grid = element("div", "chart-grid");
  grid.style.setProperty("--columns", buckets.length);
  const plot = element("div", "plot");
  const labels = element("div", "chart-dates");

  buckets.forEach((item, index) => {
    const name = bucketName(item);
    const details = phases.map(phase => `${PHASE_LABELS[phase]} ${duration(item[phase], true)}`);
    const button = element("button", "chart-column");
    button.type = "button";
    button.title = [name, ...details].join("\n");
    button.setAttribute("aria-label", `Show sessions for ${[name, ...details].join(", ")}`);
    const stack = element("span", "chart-stack");
    stack.style.height = `${height(item) * 100 / ceiling}%`;
    for (const phase of phases) {
      if (!item[phase]) continue;
      const bar = element("span", `chart-segment ${phase}`);
      bar.style.flexGrow = item[phase];
      stack.append(bar);
    }
    button.append(stack);
    button.addEventListener("click", () => showTimeline({ bucket: item, phases }));
    plot.append(button);

    const spacing = Math.ceil(buckets.length / 7);
    const visible = index % spacing === 0 || index === buckets.length - 1;
    const label = oneDay ? hourLabel(item.hour) : dateLabel(item.from);
    labels.append(element("span", "", visible ? label : ""));
  });

  grid.append(plot, labels);
  byId("chart").replaceChildren(axis, grid);
}

function sessionRow(row) {
  const phase = phaseOf(row);
  const tr = document.createElement("tr");
  const identity = element("td", "session-identity");
  const content = element("div", "session-content");
  if (phase === "work") {
    content.append(siteMark(row.site), element("strong", "session-name", row.site));
  } else {
    const badge = element("span", `phase-icon ${phase}`, phase === "pause" ? "pause" : "schedule");
    badge.classList.add("icon");
    badge.ariaHidden = "true";
    content.append(badge, element("strong", "session-name", PHASE_LABELS[phase]));
    identity.title = `After ${row.site}`;
  }
  identity.append(content);
  tr.append(
    identity,
    element("td", "session-date", dateLabel(row.day)),
    element("td", "session-time", `${timeLabel(row.start)} – ${timeLabel(row.end)}`),
    element("td", "right duration", duration(row.end - row.start, true)),
  );
  return tr;
}

function renderTimeline() {
  const search = domainSearch.value.trim().toLowerCase();
  const phase = phaseFilter.value;
  filtered = sessions.filter(row =>
    (selectedSite ? row.site === selectedSite : row.site.toLowerCase().includes(search))
    && (phase === "all" || phaseOf(row) === phase)
    && matchesBucket(row, bucketFilter)
    && (!bucketFilter || bucketFilter.phases.includes(phaseOf(row))));
  if (sort.value === "newest") filtered.reverse();
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  pageIndex = Math.min(pageIndex, pages - 1);
  const rows = filtered.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE);
  byId("timeline-rows").replaceChildren(...rows.map(sessionRow));
  byId("timeline-empty").hidden = filtered.length > 0;
  byId("results-count").textContent = `${filtered.length.toLocaleString()} ${filtered.length === 1 ? "session" : "sessions"}`;
  byId("clear-bucket").hidden = !bucketFilter;
  if (bucketFilter) byId("bucket-label").textContent = bucketName(bucketFilter);
  byId("pages").hidden = pages < 2;
  byId("previous-page").disabled = pageIndex === 0;
  byId("next-page").disabled = pageIndex === pages - 1;
  byId("page-counter").textContent = `Page ${pageIndex + 1} of ${pages}`;
  exportButton.disabled = filtered.length === 0;
}

function showTimeline({ site = "", bucket, phases } = {}) {
  pageIndex = 0;
  selectedSite = site;
  domainSearch.value = site;
  bucketFilter = bucket ? { ...bucket, phases } : null;
  phaseFilter.value = "all";
  if (location.hash === "#timeline") showPage();
  else location.hash = "#timeline";
}

function notice(message, error = false) {
  const box = byId(page === "settings" ? "settings-notice" : "report-error");
  box.classList.toggle("is-error", error);
  box.textContent = message;
  box.hidden = false;
}

async function applyPreferences(patch, success) {
  try {
    const reply = await send("preferences", { patch });
    preferences = reply.preferences;
    renderPreferences();
    if (success) notice(success);
    await load();
    return true;
  } catch (error) {
    notice(error.message, true);
    return false;
  }
}

window.addEventListener("hashchange", showPage);
for (const button of document.querySelectorAll("[data-range]")) {
  button.addEventListener("click", () => choosePreset(button.dataset.range));
}
byId("custom-range").addEventListener("click", () => {
  const today = localDay();
  byId("date-from").max = today;
  byId("date-to").max = today;
  byId("date-from").value = from;
  byId("date-to").value = to;
  byId("date-error").hidden = true;
  dateDialog.showModal();
});
byId("close-date").addEventListener("click", () => dateDialog.close());
byId("date-form").addEventListener("submit", event => {
  event.preventDefault();
  const first = byId("date-from").value;
  const last = byId("date-to").value;
  if (!isDay(first) || !isDay(last) || first > last) {
    byId("date-error").textContent = "The start date must be on or before the end date.";
    byId("date-error").hidden = false;
    return;
  }
  dateDialog.close();
  setRange(first, last, "custom");
});
byId("all-sites").addEventListener("click", () => showTimeline());
byId("view-timeline").addEventListener("click", event => {
  event.preventDefault();
  showTimeline();
});
for (const phase of chartPhases) byId(`show-${phase}`).addEventListener("change", renderChart);
domainSearch.addEventListener("input", () => {
  selectedSite = "";
  pageIndex = 0;
  renderTimeline();
});
for (const input of [phaseFilter, sort]) {
  input.addEventListener("change", () => {
    pageIndex = 0;
    renderTimeline();
  });
}
byId("clear-bucket").addEventListener("click", () => {
  bucketFilter = null;
  pageIndex = 0;
  renderTimeline();
});
byId("previous-page").addEventListener("click", () => { pageIndex -= 1; renderTimeline(); });
byId("next-page").addEventListener("click", () => { pageIndex += 1; renderTimeline(); });
exportButton.addEventListener("click", () => exportCsv(page === "timeline" ? filtered : sessions, from, to));

toggle.addEventListener("click", async () => {
  toggle.disabled = true;
  await applyPreferences({ paused: !preferences.paused });
  toggle.disabled = false;
});
byId("cutoff-form").addEventListener("submit", event => {
  event.preventDefault();
  applyPreferences({ idleMinutes: byId("cutoff").valueAsNumber }, "Idle cutoff saved. It applies to the next break.");
});
byId("theme").addEventListener("change", () => applyPreferences({ theme: byId("theme").value }));
byId("exclude-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (await applyPreferences({ addHost: byId("excluded-host").value }, "Excluded website saved.")) {
    byId("excluded-host").value = "";
  }
});
byId("backup").addEventListener("click", async () => {
  try {
    const { backup } = await send("backup");
    download(JSON.stringify(backup, null, 2), `work-and-away-backup-${localDay()}.json`, "application/json");
    notice("History backup downloaded.");
  } catch (error) {
    notice(error.message, true);
  }
});
byId("restore").addEventListener("click", () => byId("backup-file").click());
byId("backup-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const { added, extended } = await send("restore", { backup: JSON.parse(await file.text()) });
    notice(`Restored ${added} new ${added === 1 ? "session" : "sessions"} and updated ${extended}.`);
    await load();
  } catch (error) {
    notice(error instanceof SyntaxError ? "Choose a valid JSON backup file." : error.message, true);
  } finally {
    event.target.value = "";
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && preset !== "custom" && to !== localDay()) choosePreset(preset);
  else if (!document.hidden) load();
});
if (new URLSearchParams(location.search).get("range") === "week") {
  choosePreset("week");
} else {
  showPage();
  load();
}
