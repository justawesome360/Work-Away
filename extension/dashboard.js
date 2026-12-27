import { activityBuckets, categoryKey, matchesBucket, PHASE_LABELS, summarize, workByCategory } from "./analytics.js";
import { activityScale, bucketName, renderActivityChart } from "./activity-chart.js";
import { hasDuration, hasTimes, isDay, localDay, offsetDay, phaseOf, throughDay } from "./tracking.js";
import { readPreferences, sessionCategory } from "./preferences.js";
import { backupIsDue, byId, calendarTime, copyHoursField, dateLabel, decimalHours, deviceTheme, download, duration, element, idleCountsAsWork, overrideAction, rangeLabel, send, sessionDuration, sessionTime, siteMark, symbol, timeLabel, timerStatus } from "./view.js";
import { bindReportingSettings } from "./dashboard-settings.js";
import { bindEntryEditor } from "./entry-editor.js";
import { afterAppearanceSaves, showPresetEditor } from "./appearance-settings.js";
import { tabDetails } from "./timeline-tab-details.js";
import { combineTimelineSessions, sortTimeline } from "./timeline-grouping.js";
import { filterSessions, timelineTotals } from "./timeline-filter.js";
import { bindGraphs } from "./report-graphs.js";
import { bindWorkflowSettings, feedback } from "./workflow-settings.js";
import { bindCalendar } from "./calendar-view.js";
import { bindTotals } from "./totals.js";
import { bindBackupControls, blockerExportSummary, showBackupRestore } from "./backup-controls.js";
import { backupParts, blockingFromBackup } from "./backup-files.js";
import { activityCsv } from "./activity-export.js";
import { bindWorkflows, bindExtraReports } from "./workflow-reports.js";
import { bindFocusTimer } from "./focus-ui.js";
import { renderWorkGoals } from "./goal-view.js";
import { bindOfflineClock } from "./offline-clock-ui.js";
import { bindLayoutSettings } from "./layout-settings.js";
import { bindChartGrouping, createChartGroups } from "./chart-grouping.js";
import { accountingViews, insightViews } from "./customization.js";
import { bindTimelineRange } from "./timeline-range.js";
import { bindPause, renderLiveSummary } from "./live-ui.js";
import { bindPay } from "./pay-ui.js";
import { bindPatterns } from "./patterns.js";
import { bindWidgets } from "./widgets.js";
import { bindPlacedWidgets } from "./widget-tiles.js";
import { bindCalls } from "./calls.js";
import { bindBlocking } from "./blocking/dashboard.js";
import { bindPanelDisclosures } from "./panel-disclosures.js";
import { bindSettingsSaveBar } from "./settings-save-bar.js";
import { bindPrivacy } from "./privacy-ui.js";
import { sessionReference } from "./privacy-history.js";

const PAGE_SIZE = 30;
const headings = { overview: "Overview", timeline: "Timeline", ...insightViews, ...accountingViews,
  widgets: "Widgets", blocking: "Blocking", privacy: "Privacy",
  appearance: "Appearance", layout: "Layout", backups: "Backups", settings: "Settings", about: "About" };
const pageDescriptions = {
  pay: "Estimated gross earnings and submitted timesheets",
  patterns: "Work habits and a preview of different idle limits",
  meetings: "Review time away and match calls to your calendar",
  widgets: "Add widgets to the dashboard or toolbar popup",
  blocking: "Website limits, schedules, and editing locks",
  privacy: "Site tracking rules and stored history",
  totals: "Grouped hours for your spreadsheet",
  appearance: "Themes, colors, and glass finishes",
  layout: "Arrange the sidebar and dashboard, style panels, and manage saved layouts",
  settings: "Tracking and reporting",
  about: "",
};
const pagePanels = Object.fromEntries(Object.keys(headings).map(name => [name, byId(`${name}-panel`)]));
const renderOverviewWidgets = bindPlacedWidgets(pagePanels.overview, "overview");
const sectionPages = new Map(Object.entries(pagePanels).flatMap(([name, panel]) =>
  Array.from(panel.querySelectorAll("[data-page-section]"), section => [section.id, name])));
const insightsTabs = byId("insights-tabs");
const accountingTabs = byId("accounting-tabs");
const panelDisclosures = bindPanelDisclosures(pagePanels);
const settingsSave = bindSettingsSaveBar(byId("settings-save-bar"), panelDisclosures.expand);
const idleSave = settingsSave.track(byId("cutoff-form"), byId("idle-limits-feedback"));
const offlineSave = settingsSave.track(byId("offline-clock-settings-form"), byId("offline-settings-feedback"));
const contentsNav = byId("page-contents");
const contentsList = byId("page-contents-list");
const presets = { today: 1, week: 7, month: 30 };
const chartPhases = ["work", "pause", "idle"];
const domainSearch = byId("search");
const matchedDecimal = byId("matched-decimal");
const matchedFeedback = byId("matched-feedback");
const phaseFilter = byId("phase-filter");
const purposeFilter = byId("purpose-filter");
const categoryFilter = byId("category-filter");
const projectFilter = byId("project-filter");
const tagFilter = byId("tag-filter");
const sort = byId("sort");
const combineSessions = byId("combine-sessions");
const timelineMatch = byId("timeline-match");
const exportButton = byId("export");
const csvDetail = byId("csv-detail");
const exportFilters = byId("export-timeline-filters");
const overviewDecimal = byId("overview-decimal");
const overviewCopyFeedback = byId("overview-copy-feedback");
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
let observedDay = from;
let loaded = false;
let loadedRange = "";
let preferences = readPreferences();
let sessions = [];
let timelineSessions = [];
let notes = [];
let filtered = [];
const timelineSelection = new Set();
let chartFilter = null;
let selectedSite = "";
let pageIndex = 0;
let request = 0;
let progress;
let liveStatus;
let statusLoading = false;
let contentsKey;
let currentRoute;
let sectionToFocus;
let paintedIdleLimits;
let paintedOfflineAutoStop;
const renderReportingSettings = bindReportingSettings(applyPreferences, settingsSave);
const renderWorkflowSettings = bindWorkflowSettings(applyPreferences, load, settingsSave);
const privacy = bindPrivacy({ applyPreferences, reload: load, settingsSave, onCleanup() {
  timelineSelection.clear();
  if (page === "timeline") renderTimeline();
  notice("History updated.");
} });
const renderExtraReports = bindExtraReports(showTimeline);
const renderFocus = bindFocusTimer(refreshStatus);
const renderOfflineClock = bindOfflineClock(load);
const renderPay = bindPay({ root: byId("pay-root"), reload: load, settingsSave });
const renderCalls = bindCalls({ root: byId("calls-root"), reload: load, compact: false });
const widgetLibrary = bindWidgets({
  root: byId("widgets-root"),
  placeWidget: (...args) => layoutSettings.placeWidget(...args),
  setMotion: motion => pagePanels.overview.classList.toggle("wa-still", !motion),
});
const refreshPatterns = bindPatterns({ root: byId("patterns-root") });
const blocking = bindBlocking(byId("blocking-panel"), settingsSave);
const renderGraphs = bindGraphs(showTimeline);
const overviewChart = bindChartGrouping("overview-activity", renderChart, showTimeline);
const openEntry = bindEntryEditor(async (entry, type, previousEntry) => {
  if (type === "remove-entry") notice(previousEntry?.origin ? "Correction undone." : "Entry removed.");
  else notice("Entry saved.");
  const day = entry && localDay(entry.start);
  if (page === "calendar") return reloadCalendar();
  if (day && (day < from || day > to)) await setRange(day, day, "custom");
  else await load();
});
document.addEventListener("widget-layout", () => {
  if (page !== "overview") return;
  if (loaded) renderOverview();
  renderPageContents();
});
document.addEventListener("graph-layout", () => {
  if (page === "graphs") renderCurrentPage();
});
document.addEventListener("insights-layout", () => {
  if (location.hash === "#insights") showPage();
});
// Calendar has its own range. Keep the shared report fresh when a note or
// session is edited here and the user returns to an already open day.
function reloadCalendar() {
  return Promise.all([calendar.load(), load()]);
}
const openNote = bindWorkflows({
  reload: () => page === "calendar" ? reloadCalendar() : load(),
  current: () => ({ rows: page === "backups" ? reportRows() : page === "timeline" ? filtered : sessions, notes, from, to, preferences }),
});
function openTimelineRange(first, last = first) {
  showTimeline();
  setRange(first, last, first !== last ? "custom" : first === localDay() ? "today" : "day");
}
const calendar = bindCalendar({ openNote, openEntry, openDay: openTimelineRange });
const layoutSettings = bindLayoutSettings(widgetLibrary.showLayout);
const totals = bindTotals((weeks, feedback) => applyPreferences({ totalsWeeks: weeks }, "", feedback), openTimelineRange);
function withSavedSettings(operation, reload = false) {
  return afterAppearanceSaves(() => layoutSettings.afterSaves(operation, reload), reload);
}
bindBackupControls({ withSettings: withSavedSettings, onStatus: renderLiveStatus, reload: load, notice });
const timelineRange = bindTimelineRange(() => ({ from, to, preset, weeks: preferences.totalsWeeks }), setRange);

function showPage() {
  const previousPage = page;
  const route = location.hash.slice(1) || "overview";
  const sectionPage = sectionPages.get(route);
  const defaultView = route === "insights" ? insightsTabs.firstElementChild.dataset.page
    : route === "accounting" ? accountingTabs.firstElementChild.dataset.page : route;
  const nextPage = sectionPage ?? defaultView;
  if (Object.hasOwn(headings, nextPage)) page = nextPage;
  if (currentRoute !== route) {
    currentRoute = route;
    sectionToFocus = sectionPage ? byId(route) : undefined;
    if (!sectionPage && Object.hasOwn(headings, nextPage)) window.scrollTo(0, 0);
  }
  if (previousPage !== page) {
    byId("report-notice").hidden = true;
    document.querySelector(".tab-details:popover-open")?.hidePopover();
  }
  const insights = Object.hasOwn(insightViews, page);
  const accounting = Object.hasOwn(accountingViews, page);
  insightsTabs.hidden = !insights;
  accountingTabs.hidden = !accounting;
  byId("heading").textContent = insights ? "Insights" : accounting ? "Accounting" : headings[page];
  for (const [name, panel] of Object.entries(pagePanels)) panel.hidden = name !== page;
  for (const link of document.querySelectorAll("a[data-page]")) {
    const target = link.dataset.page;
    if (target === page || (insights && target === "insights") || (accounting && target === "accounting")) {
      link.setAttribute("aria-current", "page");
    }
    else link.removeAttribute("aria-current");
  }
  const hasDescription = Object.hasOwn(pageDescriptions, page);
  const overview = page === "overview";
  const header = byId("page-header");
  const rangeBar = byId("range-bar");
  byId("main").dataset.page = page;
  header.classList.toggle("card", overview || insights || hasDescription);
  if (overview && rangeBar.parentElement !== header) header.append(rangeBar);
  else if (!overview && rangeBar.parentElement === header) byId("main").insertBefore(rangeBar, byId("range-note"));
  rangeBar.classList.toggle("range-panel", !overview);
  const showNote = ["overview", "timeline", "graphs"].includes(page);
  rangeBar.hidden = !showNote && page !== "backups";
  byId("open-day-note").hidden = !showNote;
  byId("open-offline-clock").hidden = !overview;
  byId("open-mini-timer").hidden = !overview;
  renderLiveSummary(liveStatus?.live, overview);
  if (page === "patterns") refreshPatterns();
  if (page === "blocking") blocking.show();
  else if (previousPage === "blocking") blocking.hide();
  if (page === "meetings" && liveStatus?.live) renderCalls(liveStatus);
  if (page === "pay" && liveStatus?.live) renderPay(liveStatus);
  byId("period-label").textContent = pageDescriptions[page] ?? (page === "calendar" ? "" : rangeLabel(from, to));
  calendar.show(page === "calendar");
  totals.show(page === "totals");
  panelDisclosures.show(page);
  settingsSave.show(pagePanels[page]);
  showPresetEditor(page);
  layoutSettings.show(page);
  renderRangeControls();
  renderCurrentPage();
  if (previousPage === "graphs" && page === "timeline" && !sectionPage) {
    const heading = byId("heading");
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

function renderCurrentPage() {
  if (page === "backups") renderExportControls();
  byId("add-entry").disabled = !loaded;
  byId("copy-overview-total").disabled = !loaded;
  const dayNote = byId("range-note");
  const text = loaded && from === to ? notes.find(note => note.day === from)?.text : "";
  dayNote.hidden = !text || !["overview", "timeline"].includes(page);
  dayNote.textContent = text || "";
  if (page === "graphs") {
    renderGraphs(loaded ? { sessions, from, to, preferences } : undefined, !byId("report-error").hidden);
    renderExtraReports(loaded ? { sessions, from, to } : undefined);
  }
  if (loaded && page === "overview") renderOverview();
  if (loaded && page === "timeline") renderTimeline();
  renderPageContents();
}

function renderPreferences() {
  totals.setWeeks(preferences.totalsWeeks);
  calendar.setWeeks(preferences.totalsWeeks);
  const idleLimits = [
    preferences.idleGraceMinutes, preferences.idleMinutes, preferences.idleMaxMinutes, preferences.breakWarningMinutes,
  ].join(",");
  if (paintedIdleLimits !== idleLimits) {
    paintedIdleLimits = idleLimits;
    idleSave.paint(() => {
      byId("idle-grace").value = String(preferences.idleGraceMinutes);
      byId("cutoff").value = String(preferences.idleMinutes);
      byId("idle-max").value = String(preferences.idleMaxMinutes);
      byId("break-warning").value = String(preferences.breakWarningMinutes);
      byId("idle-order-warning").hidden = !preferences.idleMinutes || preferences.idleGraceMinutes <= preferences.idleMinutes;
    });
  }
  if (paintedOfflineAutoStop !== preferences.offlineAutoStop) {
    paintedOfflineAutoStop = preferences.offlineAutoStop;
    offlineSave.paint(() => { byId("offline-auto-stop").checked = preferences.offlineAutoStop; });
  }
  domainSearch.placeholder = preferences.showTabTitles ? "Search sites, titles, notes…" : "Search sites, labels, notes…";
  if (chartFilter?.needsTabTitles && !preferences.showTabTitles) chartFilter = null;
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
    const name = element("span", "", site);
    name.title = site;
    item.append(name, remove);
    return item;
  });
  byId("excluded-domains").replaceChildren(...chips);
  renderReportingSettings(preferences);
  renderWorkflowSettings(preferences);
  privacy.render(preferences);
}

function renderLiveStatus(data) {
  liveStatus = data;
  if (data.live) {
    widgetLibrary.render(data);
    renderOverviewWidgets(data);
    renderLiveSummary(data.live, page === "overview");
    if (page === "pay") renderPay(data);
    if (page === "meetings") renderCalls(data);
  }
  renderFocus(data.focus);
  renderOfflineClock(data);
  if (preferences.desktopEnabled && data.desktop) feedback("desktop-feedback", data.desktop.detail);
  const { label, detail } = timerStatus(data);
  const action = overrideAction(data);
  byId("live-status").hidden = data.status === "browser-page" && !action;
  byId("live-label").textContent = label;
  byId("live-label").title = label;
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
    const data = await send("report", { from, to, live: true });
    if (token !== request) return;
    preferences = readPreferences(data.preferences);
    // A week picked in Timeline also follows later changes in Totals.
    if (preset === "calendar-week" && timelineRange.refresh(observedDay)) return;
    sessions = data.sessions;
    timelineSessions = data.personalSessions?.length ? sessions.concat(data.personalSessions) : sessions;
    notes = data.notes ?? [];
    progress = data.goals;
    loaded = true;
    loadedRange = key;
    byId("report-error").hidden = true;
    renderPreferences();
    renderLiveStatus(data);
    refreshCategoryOptions();
    refreshLabelsOptions();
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
  if (document.hidden || statusLoading) return;
  if (observedDay !== localDay()) return refreshDates();
  if (!loaded) return;
  statusLoading = true;
  const token = request;
  try {
    const data = await send("live");
    if (token === request) {
      const breakStarted = liveStatus?.status !== "break" && data.status === "break";
      const breakEnded = liveStatus?.status === "break" && data.status !== "break";
      const idleWorkEnded = idleCountsAsWork(liveStatus) && !idleCountsAsWork(data);
      const clockChanged = liveStatus?.offlineClock?.id !== data.offlineClock?.id;
      const preferencesChanged = JSON.stringify(preferences) !== JSON.stringify(data.preferences);
      renderLiveStatus(data);
      progress = data.goals;
      if (page === "overview") renderWorkGoals(progress, data);
      if (clockChanged && page === "calendar") await calendar.load();
      if (preferencesChanged || clockChanged || breakStarted || breakEnded || idleWorkEnded) await load();
      if (page === "totals" && (clockChanged || breakStarted || breakEnded || idleWorkEnded)) await totals.load(true);
    }
  } catch {
    // Full report reloads surface connection errors in the dashboard.
  } finally {
    statusLoading = false;
  }
}

function renderRangeControls() {
  const timeline = page === "timeline";
  byId("dashboard-range-shortcuts").hidden = timeline;
  timelineRange.render(timeline);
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
  if (from !== first || to !== last) timelineSelection.clear();
  from = first;
  to = last;
  preset = mode;
  chartFilter = null;
  pageIndex = 0;
  if (loadedRange !== `${from}/${to}`) {
    loaded = false;
    overviewChart.update();
    for (const id of ["work-total", "pause-total", "idle-total", "combined-total"]) byId(id).textContent = "—";
    overviewDecimal.value = "";
    overviewDecimal.hidden = true;
    overviewCopyFeedback.textContent = "";
    byId("categories-card").hidden = byId("goals-card").hidden = true;
    byId("timeline-summary").hidden = true;
    byId("timeline-empty").hidden = true;
    byId("review-idle").disabled = true;
    byId("pages").hidden = true;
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
  byId("work-total").textContent = duration(totals.work, true);
  byId("pause-total").textContent = duration(totals.pause, true);
  byId("idle-total").textContent = duration(totals.idle, true);
  byId("combined-total").textContent = duration(totals.work + totals.pause, true);
  const value = decimalHours(totals.work + totals.pause);
  if (overviewDecimal.value !== value) {
    overviewDecimal.value = value;
    overviewCopyFeedback.textContent = "";
  }
  const workRows = sessions.filter(row => phaseOf(row) === "work");
  const websiteCount = new Set(workRows.map(row => row.site).filter(Boolean)).size;
  const workDetails = [];
  if (websiteCount) workDetails.push(websiteCount === 1 ? "1 website" : `${websiteCount} websites`);
  if (workRows.some(row => row.web && !row.site)) workDetails.push("Unnamed website activity");
  if (workRows.some(row => !row.web && !row.site)) workDetails.push(workDetails.length ? "offline work" : "Offline work");
  byId("work-detail").textContent = workDetails.join(" + ") || "0 websites";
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
    row.addEventListener("click", () => showTimeline({ site, phase: "work" }));
    item.append(row);
    return item;
  }));

  const recent = sessions.slice(-5).reverse();
  byId("recent-rows").replaceChildren(...recent.map(row => sessionRow(row)));
  byId("recent-empty").hidden = recent.length > 0;
  renderInsights(totals.work);
  overviewChart.update(createChartGroups(sessions, preferences));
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

  renderWorkGoals(progress, liveStatus);
}

function renderChart(rows, select) {
  const phases = chartPhases.filter(phase => byId(`show-${phase}`).checked);
  byId("activity-scale").textContent = activityScale(from, to);
  renderActivityChart(byId("chart"), activityBuckets(rows, from, to), {
    phases, onSelect: bucket => select({ bucket, phases }),
  });
}

function sessionRow(row, editable = false) {
  const phase = phaseOf(row);
  const hasStart = row.start !== undefined;
  const tr = document.createElement("tr");
  const identity = element("td", "session-identity");
  const content = element("div", "session-content");
  let name = row.label || row.breakType || PHASE_LABELS[phase];
  if (phase === "work") {
    name = row.label || row.site || row.app || row.category || (row.personal ? "Personal time" : "Active work");
    if (row.site) content.append(siteMark(row.site));
    else {
      const badge = element("span", "phase-icon work");
      badge.append(symbol(row.app ? "desktop" : "edit"));
      content.append(badge);
    }
  } else {
    const badge = element("span", `phase-icon ${phase}`, phase === "pause" ? "pause" : "schedule");
    badge.classList.add("icon");
    badge.ariaHidden = "true";
    content.append(badge);
    if (row.site) identity.title = `After ${row.site}`;
  }
  if (content.firstElementChild) content.firstElementChild.ariaHidden = "true";
  const details = element("div", "session-text");
  const sessionName = element("strong", "session-name", name);
  sessionName.title = name;
  details.append(sessionName);
  const meta = element("div", "session-meta");
  if (row.personal) meta.append(element("span", "category-tag", "Personal"));
  const category = sessionCategory(row, preferences.categories);
  if (editable && preferences.showTabTitles && row.tabTitle) {
    details.append(tabDetails(row, row.personal ? "Personal" : PHASE_LABELS[phase], category));
  }
  if ((row.label || row.breakType) && phase !== "work") meta.append(element("span", "", PHASE_LABELS[phase]));
  if (row.label && row.site) {
    const site = element("span", "", row.site);
    site.title = row.site;
    meta.append(site);
  }
  if (category && category !== name) meta.append(element("span", "category-tag", category));
  if (!hasStart) meta.append(element("span", "category-tag", "No time log present"));
  if (!hasDuration(row)) meta.append(element("span", "category-tag", "No duration recorded"));
  if (row.project) meta.append(element("span", "category-tag", row.project));
  for (const tag of row.tags ?? []) meta.append(element("span", "session-tag", tag));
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
    element("td", "session-date", row.through ? rangeLabel(row.day, row.through) : dateLabel(row.day)),
    element("td", "session-time", sessionTime(row)),
    element("td", "right duration", sessionDuration(row)),
  );
  if (editable) {
    const cell = element("td", "session-edit");
    const button = element("button", "icon-button subtle");
    button.type = "button";
    button.title = "Edit entry";
    button.setAttribute("aria-label", "Edit " + name + (hasStart ? " at " + timeLabel(row.start) : ""));
    button.append(symbol("edit"));
    button.addEventListener("click", () => openEntry(row, row.day));
    const actions = element("div", "timeline-row-actions");
    const ref = sessionReference(row);
    const select = element("input");
    select.type = "checkbox";
    select.checked = timelineSelection.has(ref);
    select.setAttribute("aria-label", `Select ${name} on ${dateLabel(row.day)}`);
    select.addEventListener("change", () => {
      if (select.checked) timelineSelection.add(ref);
      else timelineSelection.delete(ref);
      showTimelineSelection();
    });
    const menu = element("details", "timeline-privacy-menu");
    const trigger = element("summary", "button subtle small", "Actions");
    trigger.setAttribute("aria-label", "Privacy actions for " + name);
    menu.append(trigger);
    for (const [kind, label] of [["pause", "Short idle"], ["idle", "Long idle"], ["delete", "Delete"]]) {
      const item = element("button", "button subtle small", label);
      item.type = "button";
      item.addEventListener("click", async () => {
        menu.open = false;
        try {
          await privacy.review({ refs: [ref], from: row.day, to: throughDay(row),
            operation: kind === "delete" ? "delete" : "idle", kind });
        } catch (error) {
          notice(error.message, true);
        }
      });
      menu.append(item);
    }
    actions.append(select, button, menu);
    cell.append(actions);
    tr.append(cell);
  }
  return tr;
}

function refreshCategoryOptions() {
  const selected = categoryFilter.value;
  const names = new Map();
  for (const { name } of preferences.categories) names.set(categoryKey(name), name);
  for (const row of timelineSessions) {
    const name = sessionCategory(row, preferences.categories);
    names.set(categoryKey(name), name || "Uncategorized");
  }
  const options = [...names.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  categoryFilter.replaceChildren(new Option("All categories", ""),
    ...options.map(([key, name]) => new Option(name, key)));
  categoryFilter.value = names.has(selected) ? selected : "";
}

function refreshLabelsOptions() {
  const projects = new Map();
  const tags = new Map();
  for (const row of [...preferences.rules, ...timelineSessions]) {
    if (row.project) projects.set(row.project.toLowerCase(), row.project);
    for (const tag of row.tags ?? []) tags.set(tag.toLowerCase(), tag);
  }
  for (const [control, options, label] of [[projectFilter, projects, "All projects"], [tagFilter, tags, "All tags"]]) {
    const before = control.value;
    control.replaceChildren(new Option(label, ""), ...[...options]
      .sort((a, b) => a[1].localeCompare(b[1])).map(([key, name]) => new Option(name, key)));
    control.value = options.has(before) ? before : "";
  }
  byId("project-names").replaceChildren(...[...projects.values()].sort().map(name => new Option(name, name)));
}

function combinedRows(group, index) {
  const count = group.members.length.toLocaleString();
  const row = element("tr", "timeline-group-row");
  const activity = element("td", "session-identity");
  const content = element("div", "session-content");
  const text = element("div", "session-text");
  const name = element("strong", "session-name", group.site);
  name.title = group.site;
  text.append(name);
  if (group.personal) text.append(element("span", "category-tag", "Personal"));
  if (group.title) {
    const title = element("span", "timeline-group-title", group.title);
    title.title = group.title;
    text.append(title);
  }
  content.append(siteMark(group.site), text);
  activity.append(content);
  const date = element("td", "session-date", group.day === group.lastDay
    ? dateLabel(group.day) : `${dateLabel(group.day)} – ${dateLabel(group.lastDay)}`);
  date.title = rangeLabel(group.day, group.lastDay);
  const detail = element("tr", "timeline-group-details");
  detail.id = `timeline-combined-${index}`;
  detail.hidden = true;
  const cell = element("td");
  cell.colSpan = 5;
  detail.append(cell);
  const action = element("td", "session-edit");
  const toggle = element("button", "icon-button subtle timeline-group-toggle");
  toggle.type = "button";
  toggle.setAttribute("aria-controls", detail.id);
  toggle.append(symbol("chevron_right"));
  function setExpanded(expanded) {
    detail.hidden = !expanded;
    toggle.title = expanded ? "Collapse sessions" : "Expand sessions";
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute("aria-label", `${toggle.title} for ${group.title || group.site}`);
  }
  setExpanded(false);
  toggle.addEventListener("click", () => {
    if (detail.hidden && !cell.firstElementChild) {
      const table = element("table", "timeline-group-table");
      table.setAttribute("aria-label", `Sessions for ${group.title || group.site}`);
      const head = element("thead", "sr-only");
      const headings = element("tr");
      for (const label of ["Activity", "Date", "Time", "Duration", "Edit"]) {
        const heading = element("th", "", label);
        heading.scope = "col";
        headings.append(heading);
      }
      head.append(headings);
      const body = element("tbody");
      const more = element("button", "button subtle small", "Show more sessions");
      more.type = "button";
      let shown = 0;
      function nextEntries() {
        const entries = group.members.slice(shown, shown + PAGE_SIZE);
        body.append(...entries.map(member => sessionRow(member, true)));
        shown += entries.length;
        more.hidden = shown === group.members.length;
      }
      nextEntries();
      more.addEventListener("click", nextEntries);
      table.append(head, body);
      cell.append(table, more);
    }
    setExpanded(detail.hidden);
  });
  action.append(toggle);
  row.append(activity, date, element("td", "session-time", `${count} sessions`),
    element("td", "right duration", duration(group.elapsed, true)), action);
  return [row, detail];
}

function matchingTimelineRows(rows = timelineSessions) {
  return filterSessions(rows, preferences, {
    purpose: purposeFilter.value,
    search: domainSearch.value, site: selectedSite, phase: phaseFilter.value, category: categoryFilter.value,
    project: projectFilter.value, tag: tagFilter.value, chart: chartFilter,
  });
}

function renderTimelineSummary() {
  byId("clear-filters").hidden = !(domainSearch.value || selectedSite || chartFilter || phaseFilter.value !== "all"
    || purposeFilter.value || categoryFilter.value || projectFilter.value || tagFilter.value);
  byId("timeline-summary").hidden = !filtered.length;
  matchedFeedback.textContent = "";
  matchedDecimal.hidden = true;
  const totals = timelineTotals(filtered);
  const hasWork = totals.work + totals.pause + totals.idle > 0;
  for (const [phase, time] of Object.entries(totals)) {
    const amount = byId("matched-" + phase);
    amount.textContent = duration(time, true);
    amount.parentElement.hidden = chartPhases.includes(phase) ? !hasWork : !time;
  }
  byId("matched-total").parentElement.hidden = !hasWork;
  byId("copy-matched").closest(".timeline-copy").hidden = !hasWork;
  const total = totals.work + totals.pause;
  byId("matched-total").textContent = duration(total, true);
  matchedDecimal.value = decimalHours(total);
  byId("copy-matched").textContent = `Copy ${matchedDecimal.value} h`;
  byId("copy-matched").title = "Copy active + short idle as decimal hours for all matching sessions";
}

function reportRows() {
  return exportFilters.checked ? matchingTimelineRows(sessions) : sessions;
}

function renderExportControls() {
  exportButton.disabled = !loaded || (csvDetail.value !== "simple" && !reportRows().length);
  byId("open-timesheet").disabled = !loaded;
}

function renderTimeline() {
  if (!loaded) return;
  sort.value = timelineSort;
  byId("timeline-match-field").hidden = !combineSessions.checked;
  timelineMatch.querySelector('option[value="title"]').disabled = !preferences.showTabTitles;
  if (!preferences.showTabTitles && timelineMatch.value === "title") timelineMatch.value = "site";
  filtered = matchingTimelineRows();
  if (timelineSelection.size) {
    const available = new Set(timelineSessions.map(sessionReference));
    for (const ref of timelineSelection) if (!available.has(ref)) timelineSelection.delete(ref);
  }
  showTimelineSelection();
  renderTimelineSummary();
  sortTimeline(filtered, timelineSort);
  const entries = combineSessions.checked
    ? sortTimeline(combineTimelineSessions(filtered, timelineMatch.value === "title"), timelineSort)
    : filtered;
  const pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  pageIndex = Math.min(pageIndex, pages - 1);
  const rows = entries.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE);
  byId("timeline-rows").replaceChildren(...rows.flatMap((row, index) =>
    row.members ? combinedRows(row, index) : [sessionRow(row, true)]));
  byId("timeline-empty").hidden = filtered.length > 0;
  const count = `${filtered.length.toLocaleString()} ${filtered.length === 1 ? "session" : "sessions"}`;
  const groups = entries.filter(entry => entry.members).length;
  byId("results-count").textContent = groups ? `${count} · ${groups.toLocaleString()} combined ${groups === 1 ? "group" : "groups"}` : count;
  const clearChart = byId("clear-bucket");
  clearChart.hidden = !chartFilter;
  if (chartFilter) {
    byId("bucket-label").textContent = chartFilter.label;
    clearChart.title = chartFilter.label;
    clearChart.setAttribute("aria-label", `Clear chart filter for ${chartFilter.label}`);
  }
  byId("pages").hidden = pages < 2;
  byId("previous-page").disabled = pageIndex === 0;
  byId("next-page").disabled = pageIndex === pages - 1;
  byId("page-counter").textContent = `Page ${pageIndex + 1} of ${pages}`;
  byId("review-idle").disabled = !filtered.some(row => hasTimes(row) && phaseOf(row) !== "work");
}

function showTimelineSelection() {
  const count = timelineSelection.size;
  const button = byId("timeline-privacy-selected");
  button.hidden = byId("timeline-clear-selection").hidden = !count;
  button.textContent = `Privacy actions for ${count} selected`;
}

byId("timeline-privacy-selected").addEventListener("click", () => {
  privacy.select({ from, to, refs: [...timelineSelection] });
  location.hash = "#privacy-history";
});
byId("timeline-clear-selection").addEventListener("click", () => {
  timelineSelection.clear();
  renderTimeline();
});

function showTimeline({ site = "", bucket, phases = chartPhases, category = "", phase = "all", selection, scope } = {}) {
  pageIndex = 0;
  selectedSite = site;
  domainSearch.value = site;
  const interval = bucket && {
    label: bucketName(bucket),
    matches: row => phases.includes(phaseOf(row)) && matchesBucket(row, bucket),
  };
  const filters = [scope, selection, interval].filter(Boolean);
  chartFilter = filters.length ? {
    label: filters.map(filter => filter.label).join(" · "),
    needsTabTitles: filters.some(filter => filter.needsTabTitles),
    matches: (row, rules) => filters.every(filter => filter.matches(row, rules)),
  } : null;
  phaseFilter.value = phase;
  purposeFilter.value = site || chartFilter || category || phase !== "all" ? "work" : "";
  projectFilter.value = tagFilter.value = "";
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

function jumpToSection(id) {
  const hash = `#${id}`;
  if (location.hash === hash) focusPageSection(byId(id));
  else location.hash = hash;
}

function renderPageContents() {
  const sections = Array.from(pagePanels[page].querySelectorAll("[data-page-section]"))
    .filter(section => !section.closest("[hidden]") && !section.closest("[data-widget-hidden]"));
  const key = sections.map(section => section.id).join(" ");
  if (contentsKey !== key) {
    contentsKey = key;
    contentsList.replaceChildren(...sections.map(section => {
      const item = element("li");
      const link = element("a", "", section.dataset.pageSection);
      const hash = `#${section.id}`;
      link.setAttribute("href", hash);
      link.addEventListener("click", event => {
        if (location.hash !== hash || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        focusPageSection(section);
      });
      item.append(link);
      return item;
    }));
  }
  contentsNav.hidden = !sections.length;
  for (const link of contentsList.querySelectorAll("a")) {
    if (link.getAttribute("href") === location.hash) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
  if (sections.includes(sectionToFocus)) {
    focusPageSection(sectionToFocus);
    sectionToFocus = undefined;
  }
}

function focusPageSection(section) {
  const toggle = panelDisclosures.expand(section);
  const bar = byId(page === "layout" ? "layout-save-bar" : "preset-save-bar");
  if (!bar.hidden) {
    section.style.setProperty("--section-scroll-margin", `${bar.offsetHeight + 22}px`);
  }
  section.scrollIntoView({ block: "start" });
  const heading = toggle ?? section.querySelector("h2") ?? section;
  if (!toggle) heading.tabIndex = -1;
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
for (const phase of chartPhases) byId(`show-${phase}`).addEventListener("change", overviewChart.render);
domainSearch.addEventListener("input", () => {
  selectedSite = "";
  pageIndex = 0;
  renderTimeline();
});
for (const input of [phaseFilter, purposeFilter, categoryFilter, projectFilter, tagFilter, sort, combineSessions, timelineMatch]) {
  input.addEventListener("change", () => {
    if (input === sort) timelineSort = sort.value;
    if (input === purposeFilter && purposeFilter.value === "personal") chartFilter = null;
    pageIndex = 0;
    renderTimeline();
  });
}
byId("clear-bucket").addEventListener("click", () => {
  chartFilter = null;
  pageIndex = 0;
  renderTimeline();
});
byId("clear-filters").addEventListener("click", () => {
  selectedSite = domainSearch.value = categoryFilter.value = projectFilter.value = tagFilter.value = "";
  phaseFilter.value = "all";
  purposeFilter.value = "";
  chartFilter = null;
  pageIndex = 0;
  renderTimeline();
  domainSearch.focus();
});
byId("copy-matched").addEventListener("click", () => {
  const selection = filtered;
  copyHoursField(matchedDecimal, matchedFeedback, {
    current: () => page === "timeline" && loaded && filtered === selection, hide: true,
  });
});
byId("previous-page").addEventListener("click", () => { pageIndex -= 1; renderTimeline(); });
byId("next-page").addEventListener("click", () => { pageIndex += 1; renderTimeline(); });
for (const control of [csvDetail, exportFilters]) control.addEventListener("change", renderExportControls);
exportButton.addEventListener("click", () => {
  const detail = csvDetail.value;
  const csv = activityCsv(reportRows(), { from, to, detail, categories: preferences.categories });
  const range = from === to ? from : `${from}_to_${to}`;
  download(csv, `work-and-away-${detail}-${range}.csv`, "text/csv;charset=utf-8");
});
byId("copy-overview-total").addEventListener("click", () => {
  const range = loadedRange;
  copyHoursField(overviewDecimal, overviewCopyFeedback, {
    current: () => page === "overview" && loaded && loadedRange === range,
    hide: true,
  });
});
byId("add-entry").addEventListener("click", () => openEntry(null, to));
byId("open-backup").addEventListener("click", () => jumpToSection("history-settings"));
byId("schedule-override").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  const active = liveStatus.preferences.overrideUntil > (liveStatus.observedAt ?? Date.now());
  await applyPreferences({ override: !active });
  button.disabled = false;
});

bindPause(toggle, () => preferences, async patch => {
  toggle.disabled = true;
  await applyPreferences(patch);
  toggle.disabled = false;
});
idleSave.onSubmit(() => {
  const warning = byId("break-warning").valueAsNumber;
  const cutoff = byId("cutoff").valueAsNumber;
  if (warning && (warning >= cutoff || cutoff <= byId("idle-grace").valueAsNumber)) {
    feedback("idle-limits-feedback", "Choose a warning shorter than the Short idle maximum and enable a Short idle interval.", true);
    return false;
  }
  return applyPreferences({
    breakWarningMinutes: warning,
    idleGraceMinutes: byId("idle-grace").valueAsNumber,
    idleMinutes: byId("cutoff").valueAsNumber,
    idleMaxMinutes: byId("idle-max").valueAsNumber,
  }, "Idle limits saved for the next gap.", (message, error) => feedback("idle-limits-feedback", message, error));
});
offlineSave.onSubmit(() =>
  applyPreferences({ offlineAutoStop: byId("offline-auto-stop").checked }, "Offline clock settings saved.",
    (note, error) => feedback("offline-settings-feedback", note, error)));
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
    download(JSON.stringify(backup, null, 2), `work-and-away-history-${localDay()}.json`, "application/json");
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
    const parts = backupParts(JSON.parse(await file.text()));
    if (!parts.history) throw new Error("Choose a file containing history. Use Quick restore for settings or blockers.");
    const { added, extended, entries = 0, skipped = 0 } = await send("restore", { backup: parts.history });
    const counts = `New sessions ${added} · Updated sessions ${extended} · Timeline changes ${entries}`;
    const scope = blockingFromBackup(parts) ? " Use Restore blockers for the rules in this file." : "";
    backupFeedback((skipped ? counts + ` · Overlapping entries skipped ${skipped}` : counts) + scope);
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
      const { settings } = backupParts(JSON.parse(await file.text()));
      if (!settings) throw new Error("Choose a file containing settings. Use Quick restore for history or blockers.");
      const { blockingRestore } = await withSavedSettings(() => send("import-settings", { settings, scheme: deviceTheme() }), true);
      await load();
      showBackupRestore(feedback, ["Settings imported."], blockingRestore);
    } else {
      const { settings } = await withSavedSettings(() => send("export-settings", { scheme: deviceTheme() }));
      const summary = blockerExportSummary(settings.blocking);
      download(JSON.stringify(settings, null, 2), `work-and-away-settings-${localDay()}.json`, "application/json");
      feedback.textContent = "Settings download started. " + summary;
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

function refreshDates() {
  if (document.hidden) return;
  const previousDay = observedDay;
  observedDay = localDay();
  if (page === "calendar") calendar.load();
  if (page === "totals") totals.load();
  if (timelineRange.refresh(previousDay)) return;
  if (Object.hasOwn(presets, preset) && to !== localDay()) choosePreset(preset);
  else {
    renderRangeControls();
    load();
  }
}
document.addEventListener("visibilitychange", refreshDates);
const locationParameters = new URLSearchParams(location.search);
const shortcut = locationParameters.get("settings");
if (location.hash === "#settings" && ["history", "popup"].includes(shortcut)) {
  const url = new URL(location.href);
  url.searchParams.delete("settings");
  url.hash = `${shortcut}-settings`;
  history.replaceState(null, "", url);
}
if (locationParameters.get("range") === "week") {
  choosePreset("week");
} else {
  showPage();
  load();
}
setInterval(refreshStatus, 2000);
setInterval(() => {
  if (document.hidden || (liveStatus?.status !== "tracking" && !idleCountsAsWork(liveStatus))) return;
  if (["overview", "backups"].includes(page) && !dateDialog.open) load();
  if (page === "totals") totals.load(true);
}, 30_000);
