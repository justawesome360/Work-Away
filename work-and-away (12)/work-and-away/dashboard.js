import { activityBuckets, categoryKey, matchesBucket, PHASE_LABELS, summarize, workByCategory } from "./analytics.js";
import { daysInRange, isDay, localDay, offsetDay, phaseOf } from "./tracking.js";
import { readPreferences, sessionCategory } from "./preferences.js";
import { backupIsDue, byId, calendarTime, dateLabel, download, duration, element, exportCsv, hourLabel, overrideAction, rangeLabel, send, setTheme, siteMark, symbol, timeLabel, timerStatus } from "./view.js";
import { bindReportingSettings } from "./dashboard-settings.js";
import { bindEntryEditor } from "./entry-editor.js";
import { afterAppearanceSaves } from "./appearance-settings.js";
import { tabDetails } from "./timeline-tab-details.js";

const PAGE_SIZE = 30;
const headings = { overview: "Overview", timeline: "Timeline", settings: "Settings" };
const presets = { today: 1, week: 7, month: 30 };
const chartPhases = ["work", "pause", "idle"];
const domainSearch = byId("search");
const phaseFilter = byId("phase-filter");
const categoryFilter = byId("category-filter");
const showTabTitles = byId("show-tab-titles");
const sort = byId("sort");
const exportButton = byId("export");
const toggle = byId("toggle");
const dateDialog = byId("date-dialog");
const exportSettings = byId("export-settings");
const importSettings = byId("import-settings");
const settingsFile = byId("settings-file");

byId("about-version").textContent = chrome.runtime?.getManifest?.().version ?? "Version unavailable";

let page = "overview";
let timelineSort = sort.querySelector("option[selected]").value;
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
let progress;
let liveStatus;
let statusLoading = false;
const renderReportingSettings = bindReportingSettings(applyPreferences);
const openEntry = bindEntryEditor(async (entry, type, previousEntry) => {
  if (type === "remove-entry") notice(previousEntry?.origin ? "Correction undone." : "Entry removed.");
  else notice("Entry saved.");
  const day = entry && localDay(entry.start);
  if (day && (day < from || day > to)) await setRange(day, day, "custom");
  else await load();
});

function showPage() {
  const previousPage = page;
  const route = location.hash.slice(1) || "overview";
  const target = byId(route);
  const settingsSection = target?.matches("#settings-panel > .settings-card") ? target : null;
  const nextPage = settingsSection ? "settings" : route;
  if (Object.hasOwn(headings, nextPage)) page = nextPage;
  if (previousPage !== page || route === "settings") window.scrollTo(0, 0);
  if (previousPage !== page) {
    byId("report-notice").hidden = true;
    document.querySelector(".tab-details:popover-open")?.hidePopover();
  }
  byId("heading").textContent = headings[page];
  for (const name of Object.keys(headings)) {
    byId(`${name}-panel`).hidden = name !== page;
    const link = document.querySelector(`[data-page="${name}"]`);
    if (page === name) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const isSettings = page === "settings";
  byId("main").dataset.page = page;
  byId("page-header").classList.toggle("card", isSettings);
  byId("settings-nav").hidden = !isSettings;
  exportButton.hidden = isSettings;
  byId("range-bar").hidden = isSettings;
  byId("period-label").textContent = isSettings ? "Tracking, appearance, and history" : rangeLabel(from, to);
  renderRangeControls();
  renderCurrentPage();
  if (settingsSection) focusSettingsSection(settingsSection);
}

function renderCurrentPage() {
  exportButton.disabled = !loaded || (page === "timeline" ? filtered.length : sessions.length) === 0;
  byId("add-entry").disabled = !loaded;
  if (!loaded) return;
  if (page === "overview") renderOverview();
  if (page === "timeline") renderTimeline();
}

function renderPreferences() {
  setTheme(preferences.theme);
  byId("cutoff").value = String(preferences.idleMinutes);
  byId("theme").value = preferences.theme;
  showTabTitles.checked = preferences.showTabTitles;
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
  renderReportingSettings(preferences);
}

function renderLiveStatus(data) {
  liveStatus = data;
  const { label, detail } = timerStatus(data);
  const action = overrideAction(data);
  byId("live-status").hidden = data.status === "browser-page" && !action;
  byId("live-label").textContent = label;
  byId("live-detail").textContent = detail;
  byId("live-detail").hidden = !detail;
  byId("live-dot").dataset.status = data.status;
  byId("schedule-override").textContent = action;
  byId("schedule-override").hidden = !action;

  const due = backupIsDue(data);
  byId("backup-due").hidden = !due;
  const nextBackup = byId("next-backup");
  nextBackup.hidden = !data.backupNextAt;
  nextBackup.textContent = data.backupNextAt
    ? (due ? "Backup due since " : "Next reminder ") + calendarTime(data.backupNextAt)
      + " · " + dateLabel(localDay(data.backupNextAt))
    : "";
}

async function load() {
  const token = ++request;
  const key = `${from}/${to}`;
  try {
    const data = await send("report", { from, to });
    if (token !== request) return;
    sessions = data.sessions;
    preferences = readPreferences(data.preferences);
    progress = data.goals;
    loaded = true;
    loadedRange = key;
    byId("report-error").hidden = true;
    renderPreferences();
    renderLiveStatus(data);
    refreshCategoryOptions();
    renderCurrentPage();
  } catch (error) {
    if (token !== request) return;
    const note = byId("report-error");
    note.textContent = error.message;
    note.hidden = false;
    renderCurrentPage();
  }
}

async function refreshStatus() {
  if (document.hidden || statusLoading || !loaded) return;
  statusLoading = true;
  const token = request;
  try {
    const data = await send("status");
    if (token === request) {
      const breakEnded = liveStatus?.status === "break" && data.status !== "break";
      renderLiveStatus(data);
      if (breakEnded && page === "overview") await load();
    }
  } catch {
    // Full report reloads surface connection errors in the dashboard.
  } finally {
    statusLoading = false;
  }
}

function renderRangeControls() {
  const today = localDay();
  const day = from === to ? to : today;
  const label = day === today ? "Today"
    : day === offsetDay(today, -1) ? "Yesterday"
    : new Date(`${day}T12:00:00`).toLocaleDateString();
  byId("day-label").textContent = label;
  byId("next-day").disabled = day >= today;
  const selected = preset === "day" ? "today" : preset;
  for (const button of document.querySelectorAll("[data-range]")) {
    button.setAttribute("aria-pressed", String(button.dataset.range === selected));
  }
  byId("custom-range").classList.toggle("selected", preset === "custom");
}

function setRange(first, last, mode) {
  from = first;
  to = last;
  preset = mode;
  bucketFilter = null;
  pageIndex = 0;
  if (loadedRange !== `${from}/${to}`) {
    loaded = false;
    for (const id of ["work-total", "pause-total", "idle-total", "combined-total"]) byId(id).textContent = "—";
    byId("overview-insights").hidden = true;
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

function browseDay(offset) {
  const today = localDay();
  const day = offsetDay(from === to ? to : today, offset);
  if (day <= today) return setRange(day, day, day === today ? "today" : "day");
}

function renderOverview() {
  const { totals, sites } = summarize(sessions);
  const breaks = new Set(sessions.filter(row => phaseOf(row) === "pause").map(row => row.id)).size;
  byId("work-total").textContent = duration(totals.work, true);
  byId("pause-total").textContent = duration(totals.pause, true);
  byId("idle-total").textContent = duration(totals.idle, true);
  byId("combined-total").textContent = duration(totals.work + totals.pause, true);
  const offline = sessions.some(row => phaseOf(row) === "work" && !row.site);
  const websiteCount = sites.length === 1 ? "1 website" : `${sites.length} websites`;
  byId("work-detail").textContent = offline ? (sites.length ? websiteCount + " + offline work" : "Offline work") : websiteCount;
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
  byId("recent-rows").replaceChildren(...recent.map(row => sessionRow(row)));
  byId("recent-empty").hidden = recent.length > 0;
  renderInsights(totals.work);
  renderChart();
}

function renderInsights(workTime) {
  const categories = workByCategory(sessions, preferences.categories);
  const showCategories = categories.some(group => group.key !== "uncategorized");
  byId("categories-card").hidden = !showCategories;
  byId("category-totals").replaceChildren(...(showCategories ? categories.map(({ key, name, elapsed }) => {
    const item = element("li");
    const button = element("button", "domain-row category-total-row");
    button.type = "button";
    button.title = "Show active work in " + name;
    const details = element("span", "domain-details");
    const line = element("span", "domain-line");
    line.append(element("strong", "domain-name", name), element("span", "duration", duration(elapsed, true)));
    const meter = element("progress");
    meter.max = workTime;
    meter.value = elapsed;
    meter.setAttribute("aria-label", "Share of active work in " + name);
    details.append(line, meter);
    button.append(details);
    button.addEventListener("click", () => showTimeline({ category: key, phase: "work" }));
    item.append(button);
    return item;
  }) : []));

  const goals = [
    ["Today", preferences.dailyGoal, progress?.daily ?? 0],
    ["This week", preferences.weeklyGoal, progress?.weekly ?? 0],
  ].filter(([, minutes]) => minutes > 0);
  byId("goal-progress").replaceChildren(...goals.map(([name, minutes, elapsed]) => {
    const item = element("li");
    const line = element("span", "domain-line");
    const target = minutes * 60_000;
    line.append(element("strong", "", name),
      element("span", "duration", duration(elapsed, true) + " / " + duration(target)));
    const meter = element("progress");
    meter.max = target;
    meter.value = Math.min(elapsed, target);
    meter.setAttribute("aria-label", "Goal progress for " + name.toLowerCase());
    item.append(line, meter);
    return item;
  }));
  byId("goals-card").hidden = !goals.length;
  byId("overview-insights").hidden = !showCategories && !goals.length;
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

function sessionRow(row, editable = false) {
  const phase = phaseOf(row);
  const tr = document.createElement("tr");
  const identity = element("td", "session-identity");
  const content = element("div", "session-content");
  let name = row.label || PHASE_LABELS[phase];
  if (phase === "work") {
    name = row.label || row.site || "Offline work";
    if (row.site) content.append(siteMark(row.site));
    else content.append(element("span", "phase-icon work icon", "edit_note"));
  } else {
    const badge = element("span", `phase-icon ${phase}`, phase === "pause" ? "pause" : "schedule");
    badge.classList.add("icon");
    badge.ariaHidden = "true";
    content.append(badge);
    if (row.site) identity.title = `After ${row.site}`;
  }
  if (content.firstElementChild) content.firstElementChild.ariaHidden = "true";
  const details = element("div", "session-text");
  details.append(element("strong", "session-name", name));
  const meta = element("div", "session-meta");
  const category = sessionCategory(row, preferences.categories);
  if (editable && preferences.showTabTitles && row.tabTitle) {
    details.append(tabDetails(row, PHASE_LABELS[phase], category));
  }
  if (row.label && phase !== "work") meta.append(element("span", "", PHASE_LABELS[phase]));
  if (row.label && row.site) meta.append(element("span", "", row.site));
  if (category) meta.append(element("span", "category-tag", category));
  if (meta.childNodes.length) details.append(meta);
  if (row.note) {
    const note = element("p", "session-note", row.note);
    note.title = row.note;
    details.append(note);
  }
  content.append(details);
  identity.append(content);
  tr.append(
    identity,
    element("td", "session-date", dateLabel(row.day)),
    element("td", "session-time", `${timeLabel(row.start)} – ${timeLabel(row.end)}`),
    element("td", "right duration", duration(row.end - row.start, true)),
  );
  if (editable) {
    const cell = element("td", "session-edit");
    const button = element("button", "icon-button subtle");
    button.type = "button";
    button.title = "Edit entry";
    button.setAttribute("aria-label", "Edit " + name + " at " + timeLabel(row.start));
    button.append(symbol("edit"));
    button.addEventListener("click", () => openEntry(row, row.day));
    cell.append(button);
    tr.append(cell);
  }
  return tr;
}

function refreshCategoryOptions() {
  const selected = categoryFilter.value;
  const names = new Map();
  for (const { name } of preferences.categories) names.set(categoryKey(name), name);
  for (const row of sessions) {
    const name = sessionCategory(row, preferences.categories);
    names.set(categoryKey(name), name || "Uncategorized");
  }
  const options = [...names.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  categoryFilter.replaceChildren(new Option("All categories", ""),
    ...options.map(([key, name]) => new Option(name, key)));
  categoryFilter.value = names.has(selected) ? selected : "";
}

function renderTimeline() {
  sort.value = timelineSort;
  const search = domainSearch.value.trim().toLowerCase();
  const phase = phaseFilter.value;
  const category = categoryFilter.value;
  filtered = sessions.filter(row =>
    (selectedSite ? row.site === selectedSite
      : [row.site, row.label, row.note].some(value => (value ?? "").toLowerCase().includes(search)))
    && (phase === "all" || phaseOf(row) === phase)
    && (!category || categoryKey(sessionCategory(row, preferences.categories)) === category)
    && matchesBucket(row, bucketFilter)
    && (!bucketFilter || bucketFilter.phases.includes(phaseOf(row))));
  if (timelineSort === "newest") filtered.reverse();
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  pageIndex = Math.min(pageIndex, pages - 1);
  const rows = filtered.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE);
  byId("timeline-rows").replaceChildren(...rows.map(row => sessionRow(row, true)));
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

function showTimeline({ site = "", bucket, phases, category = "", phase = "all" } = {}) {
  pageIndex = 0;
  selectedSite = site;
  domainSearch.value = site;
  bucketFilter = bucket ? { ...bucket, phases } : null;
  phaseFilter.value = phase;
  categoryFilter.value = category;
  if (location.hash === "#timeline") showPage();
  else location.hash = "#timeline";
}

function notice(message, error = false) {
  const box = byId(page === "settings" ? "settings-notice" : "report-notice");
  box.classList.toggle("is-error", error);
  box.textContent = message;
  box.hidden = false;
}

async function applyPreferences(patch, success, feedback = notice) {
  request += 1;
  try {
    const reply = await send("preferences", { patch });
    preferences = readPreferences(reply.preferences);
    renderPreferences();
    renderLiveStatus(reply);
    await load();
    if (success) feedback(success);
    return true;
  } catch (error) {
    feedback(error.message, true);
    return false;
  }
}

function jumpToSettings(id) {
  const hash = `#${id}`;
  if (location.hash === hash) focusSettingsSection(byId(id));
  else location.hash = hash;
}

function focusSettingsSection(section) {
  section.scrollIntoView({ block: "start" });
  const heading = section.querySelector("h2");
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

function backupFeedback(message, error = false) {
  const text = byId("backup-feedback");
  text.textContent = message;
  text.classList.toggle("is-error", error);
}

window.addEventListener("hashchange", showPage);
for (const button of document.querySelectorAll("[data-range]")) {
  button.addEventListener("click", () => choosePreset(button.dataset.range));
}
byId("previous-day").addEventListener("click", () => browseDay(-1));
byId("next-day").addEventListener("click", () => browseDay(1));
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
for (const input of [phaseFilter, categoryFilter, sort]) {
  input.addEventListener("change", () => {
    if (input === sort) timelineSort = sort.value;
    pageIndex = 0;
    renderTimeline();
  });
}
showTabTitles.addEventListener("change", async () => {
  showTabTitles.disabled = true;
  await applyPreferences({ showTabTitles: showTabTitles.checked });
  showTabTitles.checked = preferences.showTabTitles;
  showTabTitles.disabled = false;
});
byId("clear-bucket").addEventListener("click", () => {
  bucketFilter = null;
  pageIndex = 0;
  renderTimeline();
});
byId("previous-page").addEventListener("click", () => { pageIndex -= 1; renderTimeline(); });
byId("next-page").addEventListener("click", () => { pageIndex += 1; renderTimeline(); });
exportButton.addEventListener("click", () => exportCsv(page === "timeline" ? filtered : sessions, from, to, preferences.categories));
byId("add-entry").addEventListener("click", () => openEntry(null, to));
byId("open-backup").addEventListener("click", () => jumpToSettings("history-settings"));
for (const button of document.querySelectorAll("[data-settings-section]")) {
  button.addEventListener("click", () => jumpToSettings(button.dataset.settingsSection));
}
byId("schedule-override").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  const active = liveStatus.preferences.overrideUntil > (liveStatus.observedAt ?? Date.now());
  await applyPreferences({ override: !active });
  button.disabled = false;
});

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
  const button = byId("backup");
  button.disabled = true;
  let started = false;
  try {
    const { backup } = await send("backup");
    download(JSON.stringify(backup, null, 2), `work-and-away-backup-${localDay()}.json`, "application/json");
    started = true;
    renderLiveStatus(await send("backup-started"));
    backupFeedback("History backup download started.");
  } catch (error) {
    backupFeedback(started ? "Backup download started. The reminder couldn’t be reset." : error.message, true);
  } finally {
    button.disabled = false;
  }
});
byId("restore").addEventListener("click", () => byId("backup-file").click());
byId("backup-file").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const { added, extended, entries = 0, skipped = 0 } = await send("restore", { backup: JSON.parse(await file.text()) });
    const counts = `New sessions ${added} · Updated sessions ${extended} · Timeline changes ${entries}`;
    backupFeedback(skipped ? counts + ` · Overlapping entries skipped ${skipped}` : counts);
    await load();
  } catch (error) {
    backupFeedback(error instanceof SyntaxError ? "Choose a valid JSON backup file." : error.message, true);
  } finally {
    event.target.value = "";
  }
});

async function transferSettings(file) {
  exportSettings.disabled = importSettings.disabled = true;
  const feedback = byId("settings-file-feedback");
  feedback.classList.remove("is-error");
  feedback.textContent = file ? "Importing settings…" : "Preparing settings…";
  try {
    if (file) {
      const settings = JSON.parse(await file.text());
      await afterAppearanceSaves(() => send("import-settings", { settings }), true);
      await load();
      feedback.textContent = "Settings imported.";
    } else {
      const { settings } = await afterAppearanceSaves(() => send("export-settings"));
      download(JSON.stringify(settings, null, 2), `work-and-away-settings-${localDay()}.json`, "application/json");
      feedback.textContent = "Settings download started.";
    }
  } catch (error) {
    feedback.textContent = error instanceof SyntaxError ? "Choose a valid JSON settings file." : error.message;
    feedback.classList.add("is-error");
  } finally {
    exportSettings.disabled = importSettings.disabled = false;
    settingsFile.value = "";
  }
}

exportSettings.addEventListener("click", () => transferSettings());
importSettings.addEventListener("click", () => settingsFile.click());
settingsFile.addEventListener("change", () => {
  const [file] = settingsFile.files;
  if (file) transferSettings(file);
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (Object.hasOwn(presets, preset) && to !== localDay()) choosePreset(preset);
  else {
    renderRangeControls();
    load();
  }
});
const locationParameters = new URLSearchParams(location.search);
if (locationParameters.get("range") === "week") {
  choosePreset("week");
} else {
  showPage();
  load();
  const shortcut = locationParameters.get("settings");
  if (location.hash === "#settings" && ["history", "popup"].includes(shortcut)) {
    requestAnimationFrame(() => focusSettingsSection(byId(`${shortcut}-settings`)));
  }
}
setInterval(refreshStatus, 2000);
setInterval(() => {
  if (!document.hidden && page === "overview" && !dateDialog.open && liveStatus?.status === "tracking") load();
}, 30_000);
